package hu.boros.inventory;

import jakarta.servlet.http.HttpServletRequest;
import java.sql.SQLException;
import java.util.Arrays;
import java.util.List;
import java.util.regex.Pattern;
import javax.sql.DataSource;
import org.flywaydb.core.Flyway;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.core.env.Environment;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

@RestController
class OperatorStatus {
  static final String PATH = "/actuator/otthontar-status";
  private static final Pattern DATABASE_VERSION = Pattern.compile("^[0-9]+(?:\\.[0-9]+){1,4}");

  record Status(
      long pid,
      List<String> profiles,
      String databaseVersion,
      String flywayVersion,
      long pendingMigrations,
      boolean migrationFailed) {}

  private final DataSource dataSource;
  private final ObjectProvider<Flyway> flyway;
  private final Environment environment;

  OperatorStatus(DataSource dataSource, ObjectProvider<Flyway> flyway, Environment environment) {
    this.dataSource = dataSource;
    this.flyway = flyway;
    this.environment = environment;
  }

  @GetMapping(PATH)
  ResponseEntity<Status> status(HttpServletRequest request) throws SQLException {
    if (!LocalAccessFilter.localOperator(request)) {
      throw new ResponseStatusException(org.springframework.http.HttpStatus.FORBIDDEN);
    }
    String databaseVersion;
    try (var connection = dataSource.getConnection()) {
      var version = DATABASE_VERSION.matcher(connection.getMetaData().getDatabaseProductVersion());
      databaseVersion = version.find() ? version.group() : "unknown";
    }
    var profiles = environment.getActiveProfiles();
    if (profiles.length == 0) profiles = environment.getDefaultProfiles();
    var enabledFlyway = flyway.getIfAvailable();
    var migration = enabledFlyway == null ? null : enabledFlyway.info();
    var current = migration == null ? null : migration.current();
    String schema =
        migration == null
            ? "disabled"
            : current == null || current.getVersion() == null
                ? "empty"
                : current.getVersion().getVersion();
    return ResponseEntity.ok()
        .cacheControl(CacheControl.noStore())
        .body(
            new Status(
                ProcessHandle.current().pid(),
                Arrays.stream(profiles)
                    .map(profile -> profile.matches("[a-zA-Z0-9_-]{1,48}") ? profile : "filtered")
                    .toList(),
                databaseVersion,
                schema,
                migration == null ? 0 : migration.pending().length,
                migration != null
                    && Arrays.stream(migration.all())
                        .anyMatch(info -> info.getState().isFailed())));
  }
}
