package hu.boros.inventory;

import jakarta.persistence.EntityManager;
import java.util.*;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

interface InventoryChanges {
  void item(String id);

  void catalog();
}

@Service
class OfflineChanges implements InventoryChanges {
  static final long RETAINED_REVISIONS = 50_000;
  private static final Logger log = LoggerFactory.getLogger(OfflineChanges.class);

  private final JdbcTemplate db;
  private final EntityManager entities;

  OfflineChanges(JdbcTemplate db, EntityManager entities) {
    this.db = db;
    this.entities = entities;
  }

  @Override
  public void item(String id) {
    pending().items.add(id);
  }

  @Override
  public void catalog() {
    pending().catalog = true;
  }

  private Pending pending() {
    if (!TransactionSynchronizationManager.isActualTransactionActive()
        || TransactionSynchronizationManager.isCurrentTransactionReadOnly()) {
      throw new IllegalStateException("Offline changes require the inventory write transaction");
    }
    for (var synchronization : TransactionSynchronizationManager.getSynchronizations()) {
      if (synchronization instanceof Pending batch) return batch;
    }
    var batch = new Pending();
    TransactionSynchronizationManager.registerSynchronization(batch);
    return batch;
  }

  private class Pending implements TransactionSynchronization {
    final Set<String> items = new LinkedHashSet<>();
    boolean catalog;

    @Override
    public void beforeCommit(boolean readOnly) {
      // Flush business writes before taking the sole journal lock. Only journal writes follow it.
      entities.flush();
      long started = System.nanoTime();
      long previous =
          db.queryForObject(
              "select revision from offline_revision where singleton = 1 for update", Long.class);
      log.debug("Offline journal lock acquired in {} µs", (System.nanoTime() - started) / 1000);
      long revision = previous;
      String token = null;
      if (catalog) token = append(++revision, null);
      for (String id : items) token = append(++revision, id);
      db.update(
          "update offline_revision set revision = ?, token = ? where singleton = 1",
          revision,
          token);
      if (revision > RETAINED_REVISIONS) {
        db.update("delete from offline_change where revision < ?", revision - RETAINED_REVISIONS);
      }
    }
  }

  private String append(long revision, String item) {
    String token = UUID.randomUUID().toString();
    db.update(
        "insert into offline_change (revision, token, item_id) values (?, ?, ?)",
        revision,
        token,
        item);
    return token;
  }
}
