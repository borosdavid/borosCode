package hu.boros.inventory;

import static hu.boros.inventory.Ledger.require;
import static org.springframework.http.HttpStatus.*;

import jakarta.persistence.EntityManager;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.ObjectMapper;

@Service
class OfflineMutations {
  record PlaceChange(String name, String previousName) {}

  record Mutation(
      int format,
      UUID device,
      UUID id,
      long version,
      Ledger.Draft draft,
      Boolean trashed,
      PlaceChange place,
      List<UUID> uploads,
      List<UUID> photoOrder,
      Set<UUID> removedPhotos,
      CalendarLocationChanges.Approval calendarApproval) {}

  record Receipt(
      int format,
      UUID operation,
      InventoryViews.ItemView item,
      InventoryViews.PlaceView place,
      Map<String, String> photos) {}

  private final JdbcTemplate db;
  private final EntityManager entities;
  private final ObjectMapper json;
  private final Ledger ledger;
  private final ItemRepository items;
  private final PhotoRepository photos;
  private final PhotoUploads uploads;
  private final InventoryChanges changes;

  OfflineMutations(
      JdbcTemplate db,
      EntityManager entities,
      ObjectMapper json,
      Ledger ledger,
      ItemRepository items,
      PhotoRepository photos,
      PhotoUploads uploads,
      InventoryChanges changes) {
    this.db = db;
    this.entities = entities;
    this.json = json;
    this.ledger = ledger;
    this.items = items;
    this.photos = photos;
    this.uploads = uploads;
    this.changes = changes;
  }

  @Transactional(isolation = Isolation.READ_COMMITTED)
  public Receipt apply(String account, UUID operation, Mutation mutation) {
    require(
        mutation.format() == 1 && mutation.id() != null && mutation.device() != null,
        "Ismeretlen offline mentési formátum.");
    String fingerprint;
    try {
      var canonical = json.valueToTree(mutation);
      fingerprint =
          HexFormat.of()
              .formatHex(
                  MessageDigest.getInstance("SHA-256").digest(json.writeValueAsBytes(canonical)));
    } catch (NoSuchAlgorithmException ex) {
      throw new IllegalStateException(ex);
    }
    db.update(
        """
        insert into offline_mutation(account_id, operation_id, fingerprint) values (?,?,?)
        on duplicate key update operation_id=operation_id
        """,
        account,
        operation.toString(),
        fingerprint);
    String receipt =
        db.queryForObject(
            """
        select fingerprint, receipt from offline_mutation
        where account_id=? and operation_id=? for update
        """,
            (row, index) -> {
              if (!fingerprint.equals(row.getString("fingerprint"))) {
                throw new ResponseStatusException(
                    CONFLICT, "A mentési azonosítóhoz másik tartalom tartozik.");
              }
              return row.getString("receipt");
            },
            account,
            operation.toString());
    if (receipt != null) return json.readValue(receipt, Receipt.class);
    var result =
        mutation.place() == null ? item(account, operation, mutation) : place(operation, mutation);
    db.update(
        "update offline_mutation set receipt=? where account_id=? and operation_id=?",
        json.writeValueAsString(result),
        account,
        operation.toString());
    return result;
  }

  private Receipt place(UUID operation, Mutation mutation) {
    var place = mutation.place();
    require(
        mutation.draft() == null
            && mutation.trashed() == null
            && mutation.photoOrder() == null
            && mutation.calendarApproval() == null
            && mutation.uploads() == null
            && mutation.removedPhotos() == null
            && place.name() != null
            && !place.name().isBlank()
            && place.name().strip().length() <= 180,
        "Érvénytelen helyszínnév vagy művelet.");
    String id = mutation.id().toString();
    String name = place.name().strip();
    var current =
        db.queryForList("select name from location where id=? for update", String.class, id);
    if (place.previousName() == null) {
      Ledger.changed(current.isEmpty() ? 1 : 0);
      entities.persist(new LocationEntity(id, name));
    } else {
      Ledger.changed(current.equals(List.of(place.previousName())) ? 1 : 0);
      ledger.place(new Ledger.Place(mutation.id(), name));
    }
    changes.catalog();
    return new Receipt(1, operation, null, new InventoryViews.PlaceView(id, name), Map.of());
  }

  private Receipt item(String account, UUID operation, Mutation mutation) {
    var id = mutation.id();
    var draft = mutation.draft();
    long version = mutation.version();
    var uploaded = mutation.uploads() == null ? List.<UUID>of() : mutation.uploads();
    require(
        version >= 0
            && (draft != null || mutation.trashed() != null)
            && (draft != null
                || (uploaded.isEmpty()
                    && mutation.photoOrder() == null
                    && mutation.removedPhotos() == null
                    && mutation.calendarApproval() == null))
            && uploaded.stream().noneMatch(Objects::isNull)
            && new HashSet<>(uploaded).size() == uploaded.size(),
        "Érvénytelen offline tárgyművelet.");
    var mapping = new LinkedHashMap<String, String>();
    if (draft != null) {
      require(id.equals(draft.id()) && version == draft.version(), "Érvénytelen tárgyverzió.");
      if (Boolean.FALSE.equals(mutation.trashed())) {
        ledger.transition(id, version, "restore");
        entities.clear();
        version++;
      }
      ledger.save(
          draft.withVersion(version),
          mutation.calendarApproval(),
          () -> {
            var prepared =
                uploaded.isEmpty()
                    ? List.<PhotoUploads.Prepared>of()
                    : uploads.take(account, uploaded);
            for (int i = 0; i < prepared.size(); i++) {
              String photo = prepared.get(i).id();
              mapping.put(uploaded.get(i).toString(), photo);
            }
            return prepared;
          });
      version += Boolean.TRUE.equals(draft.executeMove()) ? 2 : 1;
      if (mutation.photoOrder() != null) reorder(id, mutation, mapping);
    }
    if (mutation.trashed() != null && (draft == null || mutation.trashed())) {
      ledger.transition(id, version, mutation.trashed() ? "trash" : "restore");
    }
    // Read the acknowledged view from flushed data. Photo associations can introduce
    // an item proxy into the persistence context, which must not populate the receipt.
    entities.flush();
    entities.clear();
    return new Receipt(1, operation, ledger.item(id), null, mapping);
  }

  private void reorder(UUID id, Mutation mutation, Map<String, String> mapping) {
    var order =
        mutation.photoOrder().stream()
            .map(
                key -> {
                  require(key != null, "Érvénytelen fotósorrend.");
                  return mapping.getOrDefault(key.toString(), key.toString());
                })
            .toList();
    var removed = mutation.removedPhotos() == null ? Set.<UUID>of() : mutation.removedPhotos();
    String cover = ledger.item(id).cover();
    var pictures = photos.findByItemIdOrderByPositionAscIdAsc(id.toString());
    var expected = new HashSet<String>();
    for (var photo : pictures) expected.add(photo.id);
    var excluded = new HashSet<String>();
    for (UUID key : removed) {
      require(
          key != null && !mapping.containsValue(key.toString()), "Érvénytelen fotóeltávolítás.");
      excluded.add(key.toString());
    }
    var specified = new HashSet<>(order);
    require(
        specified.size() == order.size() && Collections.disjoint(specified, excluded),
        "Érvénytelen fotósorrend.");
    specified.addAll(excluded);
    require(expected.equals(specified), "A fotólista időközben megváltozott.");
    for (var photo : pictures) {
      if (excluded.contains(photo.id)) {
        db.update("insert into file_cleanup(id) values (?)", photo.id);
        entities.remove(photo);
      } else photo.position = order.indexOf(photo.id);
    }
    if (excluded.contains(cover)) {
      items.updateCover(id.toString(), order.isEmpty() ? null : order.getFirst());
    }
  }
}
