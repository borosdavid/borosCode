package hu.boros.inventory;

import static org.springframework.http.HttpStatus.*;

import java.util.*;
import java.util.stream.Collectors;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
class OfflineInventory {
  record Page(
      int format,
      String cursor,
      String next,
      Long total,
      List<InventoryViews.ItemView> items,
      List<String> deleted,
      List<InventoryViews.PlaceView> places,
      List<Actions.Choice> actions) {}

  private record Revision(long number, String token) {
    String cursor() {
      return number + ":" + token;
    }
  }

  private record Change(Revision revision, String item) {}

  private record Catalog(List<InventoryViews.PlaceView> places, List<Actions.Choice> actions) {
    Page page(
        Revision revision,
        String next,
        Long total,
        List<InventoryViews.ItemView> rows,
        List<String> deleted) {
      return new Page(1, revision.cursor(), next, total, rows, deleted, places, actions);
    }
  }

  private final JdbcTemplate db;
  private final ItemRepository items;
  private final PhotoRepository photos;
  private final Ledger ledger;
  private final Actions actions;

  OfflineInventory(
      JdbcTemplate db,
      ItemRepository items,
      PhotoRepository photos,
      Ledger ledger,
      Actions actions) {
    this.db = db;
    this.items = items;
    this.photos = photos;
    this.ledger = ledger;
    this.actions = actions;
  }

  @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
  public Page snapshot(String at, UUID after, int limit) {
    checkLimit(limit);
    if (after != null && at == null) throw new ResponseStatusException(BAD_REQUEST);
    var current = current(at);
    var ids =
        db.queryForList(
            "select id from item where id > ? order by id limit ?",
            String.class,
            after == null ? "" : after.toString(),
            limit + 1);
    var selection = ids.subList(0, Math.min(ids.size(), limit));
    var catalog = catalog();
    var items = load(selection);
    long total = db.queryForObject("select count(*) from item", Long.class);
    return catalog.page(
        current, ids.size() > limit ? selection.getLast() : null, total, items, List.of());
  }

  @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
  public Page changes(String after, String at, int limit) {
    checkLimit(limit);
    var current = current(at);
    var start = known(after, current);
    var changes =
        db.query(
            "select revision, token, item_id from offline_change where revision > ? and revision <= ?"
                + " order by revision limit ?",
            (rs, row) -> new Change(new Revision(rs.getLong(1), rs.getString(2)), rs.getString(3)),
            start.number(),
            current.number(),
            limit + 1);
    var selection = changes.subList(0, Math.min(changes.size(), limit));
    var ids = selection.stream().map(Change::item).filter(Objects::nonNull).distinct().toList();
    var catalog = catalog();
    var items = load(ids);
    var present = items.stream().map(InventoryViews.ItemView::id).collect(Collectors.toSet());
    return catalog.page(
        current,
        changes.size() > limit ? selection.getLast().revision().cursor() : null,
        null,
        items,
        ids.stream().filter(id -> !present.contains(id)).toList());
  }

  private Revision current(String at) {
    // This consistent read establishes the same view as the ensuing rows and associations.
    var current =
        db.queryForObject(
            "select revision, token from offline_revision where singleton = 1",
            (rs, row) -> new Revision(rs.getLong(1), rs.getString(2)));
    if (at != null && !current.equals(parse(at))) {
      throw new ResponseStatusException(
          CONFLICT, "A leltár közben megváltozott. Ismételd meg a frissítést.");
    }
    return current;
  }

  private Revision known(String cursor, Revision current) {
    var start = parse(cursor);
    if (start.equals(current)) return start;
    var match =
        db.queryForList(
            "select token from offline_change where revision = ?", String.class, start.number());
    if (start.number() >= current.number() || !match.equals(List.of(start.token()))) {
      throw new ResponseStatusException(GONE, "A helyi leltár teljes újraletöltése szükséges.");
    }
    return start;
  }

  private static Revision parse(String cursor) {
    if (cursor != null && cursor.matches("[0-9]{1,19}:[0-9a-f-]{36}")) {
      int separator = cursor.indexOf(':');
      try {
        return new Revision(
            Long.parseLong(cursor.substring(0, separator)),
            UUID.fromString(cursor.substring(separator + 1)).toString());
      } catch (IllegalArgumentException ignored) {
        // Invalid cursors cannot select an inventory view.
      }
    }
    throw new ResponseStatusException(BAD_REQUEST, "Érvénytelen leltárpozíció.");
  }

  private Catalog catalog() {
    // Read referenced entities before the rows that point to them. The existing views
    // map entity fields directly, which must be read from initialized entities.
    return new Catalog(ledger.places(), actions.all());
  }

  private List<InventoryViews.ItemView> load(List<String> ids) {
    if (ids.isEmpty()) return List.of();
    var entries = items.findAllById(ids);
    var byItem =
        photos.findByItemIdInOrderByPositionAscIdAsc(ids).stream()
            .collect(
                Collectors.groupingBy(
                    photo -> photo.itemId,
                    Collectors.mapping(
                        photo -> new InventoryViews.PhotoView(photo.id, photo.filename),
                        Collectors.toList())));
    return entries.stream()
        .map(item -> InventoryViews.item(item, null, byItem.getOrDefault(item.id, List.of())))
        .sorted(Comparator.comparing(InventoryViews.ItemView::id))
        .toList();
  }

  private static void checkLimit(int limit) {
    if (limit < 1 || limit > 100) throw new ResponseStatusException(BAD_REQUEST);
  }
}
