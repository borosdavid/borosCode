package hu.boros.inventory;

import static org.springframework.http.HttpStatus.*;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.LocalDateTime;
import java.util.HexFormat;
import java.util.List;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

@Service
class LakbProjects {
  record Summary(String id, String name, long revision, LocalDateTime updatedAt) {}

  record Project(String id, String name, long revision, JsonNode plan) {}

  record Save(String name, String requestId, long expectedRevision, JsonNode plan) {}

  private record Row(String id, String name, long revision, String requestId, String requestHash) {}

  private final JdbcTemplate db;
  private final ObjectMapper json;

  LakbProjects(JdbcTemplate db, ObjectMapper json) {
    this.db = db;
    this.json = json;
  }

  List<Summary> list(String owner) {
    return db.query(
        """
        SELECT id, name, revision, updated_at FROM lakb_project
        WHERE owner_id = ? ORDER BY updated_at DESC, id
        """,
        (rs, row) ->
            new Summary(
                rs.getString(1),
                rs.getString(2),
                rs.getLong(3),
                rs.getObject(4, LocalDateTime.class)),
        owner);
  }

  Project get(String owner, String id) {
    return db
        .query(
            """
        SELECT p.name, p.revision, d.document
        FROM lakb_project p JOIN lakb_plan d ON d.project_id = p.id
        WHERE p.id = ? AND p.owner_id = ?
        """,
            (rs, row) ->
                new Project(id, rs.getString(1), rs.getLong(2), json.readTree(rs.getString(3))),
            id,
            owner)
        .stream()
        .findFirst()
        .orElseThrow(LakbProjects::missing);
  }

  @Transactional
  public Project create(String owner, String creationKey, Save save) {
    String data = json.writeValueAsString(save.plan());
    String hash = fingerprint(save.name(), data);
    // The creation key deduplicates retries within the account. The project UUID is server-owned.
    db.update(
        """
        INSERT INTO lakb_project (id, owner_id, creation_key, name, last_request_id, last_request_hash)
        VALUES (?, ?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE id = lakb_project.id
        """,
        UUID.randomUUID().toString(),
        owner,
        creationKey,
        save.name(),
        save.requestId(),
        hash);
    var row =
        db
            .query(
                """
        SELECT id, name, revision, last_request_id, last_request_hash FROM lakb_project
        WHERE owner_id = ? AND creation_key = ? FOR UPDATE
        """,
                (rs, index) ->
                    new Row(
                        rs.getString(1),
                        rs.getString(2),
                        rs.getLong(3),
                        rs.getString(4),
                        rs.getString(5)),
                owner,
                creationKey)
            .stream()
            .findFirst()
            .orElseThrow(LakbProjects::missing);
    if (!matches(row, save, hash)) throw collision();
    db.update(
        """
        INSERT INTO lakb_plan (project_id, schema_version, document) VALUES (?, ?, ?)
        ON DUPLICATE KEY UPDATE project_id = lakb_plan.project_id
        """,
        row.id(),
        save.plan().path("version").asInt(),
        data);
    return new Project(row.id(), row.name(), row.revision(), save.plan());
  }

  @Transactional
  public Project update(String owner, String id, Save save) {
    var row = lock(owner, id);
    String data = json.writeValueAsString(save.plan());
    String hash = fingerprint(save.name(), data);
    if (matches(row, save, hash)) return new Project(id, row.name(), row.revision(), save.plan());
    if (row.revision() != save.expectedRevision() || row.requestId().equals(save.requestId()))
      throw collision();
    db.update(
        """
        UPDATE lakb_project SET name = ?, revision = revision + 1, updated_at = CURRENT_TIMESTAMP(6),
            last_request_id = ?, last_request_hash = ? WHERE id = ? AND owner_id = ?
        """,
        save.name(),
        save.requestId(),
        hash,
        id,
        owner);
    db.update(
        "UPDATE lakb_plan SET schema_version = ?, document = ? WHERE project_id = ?",
        save.plan().path("version").asInt(),
        data,
        id);
    return new Project(id, save.name(), row.revision() + 1, save.plan());
  }

  record Template(String id, JsonNode shape) {}

  List<Template> templates(String owner) {
    return db.query(
        "SELECT id, document FROM lakb_template WHERE owner_id = ? ORDER BY id",
        (rs, row) -> new Template(rs.getString(1), json.readTree(rs.getString(2))),
        owner);
  }

  Template saveTemplate(String owner, String id, JsonNode shape) {
    String data = json.writeValueAsString(shape);
    db.update(
        """
        INSERT INTO lakb_template (id, owner_id, document) VALUES (?, ?, ?)
        ON DUPLICATE KEY UPDATE document = ?
        """,
        id,
        owner,
        data,
        data);
    return new Template(id, shape);
  }

  void deleteTemplate(String owner, String id) {
    db.update("DELETE FROM lakb_template WHERE id = ? AND owner_id = ?", id, owner);
  }

  private Row lock(String owner, String id) {
    return db
        .query(
            """
        SELECT name, revision, last_request_id, last_request_hash FROM lakb_project
        WHERE id = ? AND owner_id = ? FOR UPDATE
        """,
            (rs, index) ->
                new Row(id, rs.getString(1), rs.getLong(2), rs.getString(3), rs.getString(4)),
            id,
            owner)
        .stream()
        .findFirst()
        .orElseThrow(LakbProjects::missing);
  }

  private static boolean matches(Row row, Save save, String hash) {
    return row.revision() == save.expectedRevision() + 1
        && row.requestId().equals(save.requestId())
        && row.requestHash().equals(hash);
  }

  private static String fingerprint(String name, String data) {
    try {
      var digest = MessageDigest.getInstance("SHA-256");
      digest.update(name.getBytes(StandardCharsets.UTF_8));
      digest.update((byte) 0);
      return HexFormat.of().formatHex(digest.digest(data.getBytes(StandardCharsets.UTF_8)));
    } catch (NoSuchAlgorithmException unavailable) {
      throw new IllegalStateException(unavailable);
    }
  }

  private static ResponseStatusException missing() {
    return new ResponseStatusException(NOT_FOUND, "A projekt nem található.");
  }

  private static ResponseStatusException collision() {
    return new ResponseStatusException(
        CONFLICT, "A projektet időközben egy másik szerkesztő mentette.");
  }
}
