package hu.boros.inventory;

import static hu.boros.inventory.CalendarEvent.Status.*;
import static hu.boros.inventory.CalendarEvent.Type.*;
import static hu.boros.inventory.Ledger.require;
import static org.springframework.http.HttpStatus.*;

import hu.boros.inventory.move.MoveRecorder.CompletedMove;
import jakarta.persistence.EntityManager;
import java.time.LocalDate;
import java.util.*;
import java.util.function.Function;
import java.util.stream.Collectors;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
class MovePlans {
  private static final int MAX_ITEMS = Calendars.MAX_ITEMS;

  record Selected(UUID id, long version) {}

  record Create(
      UUID id,
      UUID origin,
      UUID destination,
      String title,
      LocalDate start,
      LocalDate end,
      List<Selected> items) {}

  record Add(long version, UUID origin, UUID destination, List<Selected> items) {}

  record Schedule(long version, LocalDate start, LocalDate end) {}

  record Revision(long version) {}

  record Execute(long version, long itemVersion) {}

  record Summary(
      String id,
      long version,
      String title,
      String origin,
      String destination,
      CalendarEvent.Status status,
      LocalDate start,
      LocalDate end,
      boolean started,
      boolean managed) {}

  record Entry(
      String id,
      String name,
      long version,
      String location,
      boolean afterClose,
      boolean salePlan,
      boolean blocked,
      CalendarFacts.Fact fact) {}

  record Plan(Summary plan, List<Entry> items) {}

  private final CalendarEventRepository events;
  private final ItemRepository inventory;
  private final LocationRepository locations;
  private final CalendarFacts facts;
  private final ItemMoves moves;
  private final EntityManager entities;

  MovePlans(
      CalendarEventRepository events,
      ItemRepository inventory,
      LocationRepository locations,
      CalendarFacts facts,
      ItemMoves moves,
      EntityManager entities) {
    this.events = events;
    this.inventory = inventory;
    this.locations = locations;
    this.facts = facts;
    this.moves = moves;
    this.entities = entities;
  }

  @Transactional(readOnly = true)
  public List<Summary> list() {
    var plans = events.findByTypeAndStatusNotOrderByPlannedStartAscIdAsc(MOVE, CANCELLED);
    var legacy = plans.stream().filter(event -> event.moveOriginId == null).toList();
    var legacyItems =
        legacy.stream().flatMap(event -> event.items.keySet().stream()).collect(Collectors.toSet());
    var legacyFacts = facts.attached(legacy.stream().map(event -> event.id).toList());
    var rows = indexed(inventory.findAllById(legacyItems));
    return plans.stream()
        .map(
            event ->
                summary(
                    event,
                    origin(event, rows, actuals(legacyFacts.getOrDefault(event.id, List.of())))))
        .toList();
  }

  @Transactional(readOnly = true)
  public List<String> saleItems() {
    return events.plannedItemIds(SALE, PLANNED);
  }

  @Transactional(readOnly = true)
  public Plan get(UUID id) {
    return detail(requirePlan(events.findById(id.toString())));
  }

  @Transactional(isolation = Isolation.READ_COMMITTED)
  public Plan create(Create input) {
    require(input.id() != null, "A költözés azonosítója kötelező.");
    String id = input.id().toString();
    String title = Objects.toString(input.title(), "").strip();
    require(!title.isEmpty() && title.length() <= 200, "A cím 1–200 karakter lehet.");
    var selected = selection(input.items());
    var rows = lockItems(selected);
    var previous = events.lockPlan(id);
    if (previous.isPresent()) {
      var existing = requirePlan(previous);
      check(
          Objects.equals(key(input.origin()), existing.moveOriginId)
              && Objects.equals(key(input.destination()), existing.moveDestinationId)
              && existing.items.keySet().containsAll(selected.keySet()),
          "A tervazonosító már foglalt.");
      return detail(existing);
    }
    var event = new CalendarEvent(id);
    event.type = MOVE;
    event.status = PLANNED;
    event.title = title;
    defineRoute(event, input.origin(), input.destination());
    event.locationId = event.moveDestinationId;
    setSchedule(event, input.start(), input.end());
    append(event, selected, rows);
    entities.persist(event);
    return saved(event);
  }

  @Transactional(isolation = Isolation.READ_COMMITTED)
  public Plan add(UUID id, Add input) {
    var selected = selection(input.items());
    var rows = lockItems(selected);
    var event = lock(id);
    var oldOrigin = event.moveOriginId;
    if (oldOrigin == null) {
      oldOrigin =
          origin(
              event,
              indexed(inventory.findAllById(event.items.keySet())),
              actuals(facts.attached(List.of(event.id)).getOrDefault(event.id, List.of())));
      check(
          event.items.isEmpty() || oldOrigin != null,
          "A korábbi költözés több vagy ismeretlen kiindulási című. Készíts külön tervet.");
    }
    check(
        oldOrigin == null || oldOrigin.equals(key(input.origin())),
        "A kiindulási cím nem egyezik.");
    selected.keySet().removeAll(event.items.keySet());
    if (selected.isEmpty()) return detail(event);
    revision(event, input.version());
    if (event.moveOriginId == null) {
      defineRoute(event, input.origin(), input.destination());
      event.moveStarted = event.status == DONE;
    }
    append(event, selected, rows);
    return saved(event);
  }

  @Transactional(isolation = Isolation.READ_COMMITTED)
  public Plan schedule(UUID id, Schedule input) {
    var event = managed(lock(id));
    var end = Calendars.endOfRange(input.start(), input.end());
    check(event.status == PLANNED, "Lezárt költözés már nem ütemezhető át.");
    require(input.start() != null || !event.moveStarted, "Elindított költözéshez adj meg dátumot.");
    if (Objects.equals(event.plannedStart, input.start()) && Objects.equals(event.plannedEnd, end))
      return detail(event);
    revision(event, input.version());
    setSchedule(event, input.start(), input.end());
    return saved(event);
  }

  @Transactional(isolation = Isolation.READ_COMMITTED)
  public Plan start(UUID id, Revision input) {
    var event = managed(lock(id));
    check(event.status == PLANNED, "Csak nyitott terv indítható.");
    require(
        event.plannedStart != null && !event.items.isEmpty(),
        "Az indításhoz dátum és tárgy szükséges.");
    if (event.moveStarted) return detail(event);
    revision(event, input.version());
    event.moveStarted = true;
    return saved(event);
  }

  @Transactional(isolation = Isolation.READ_COMMITTED)
  public Plan execute(UUID id, UUID itemId, Execute input) {
    var item =
        inventory
            .lockCurrent(itemId.toString())
            .orElseThrow(() -> new ResponseStatusException(NOT_FOUND, "A tárgy nem található."));
    var event = managed(lock(id));
    var link = event.items.get(item.id);
    check(link != null, "A tárgy nem része ennek a költözésnek.");
    var completed = actuals(facts.attached(List.of(event.id)).getOrDefault(event.id, List.of()));
    if (completed.containsKey(item.id)) return detail(event);
    revision(event, input.version());
    check(
        event.moveStarted && (event.status == PLANNED || link.addedAfterClose()),
        "A tárgy még nincs a végrehajtandó listán.");
    check(event.moveOriginId.equals(item.locationId), "A tárgy már másik helyszínen van.");
    moves.complete(
        new CompletedMove(item.id, event.moveOriginId, event.moveDestinationId, event.id),
        input.itemVersion());
    entities.flush();
    entities.refresh(item);
    return detail(event);
  }

  @Transactional(isolation = Isolation.READ_COMMITTED)
  public Plan finish(UUID id, Revision input) {
    var event = managed(lock(id));
    if (event.status == DONE) return detail(event);
    revision(event, input.version());
    check(event.moveStarted, "Előbb indítsd el a költözést.");
    var completed = actuals(facts.attached(List.of(event.id)).getOrDefault(event.id, List.of()));
    check(
        !event.items.isEmpty() && completed.keySet().containsAll(event.items.keySet()),
        "A lezáráshoz hajtsd végre a hátralévő költöztetéseket.");
    var days =
        event.items.keySet().stream().map(item -> completed.get(item).date()).sorted().toList();
    event.actualStart = days.getFirst();
    event.actualEnd = days.getLast();
    event.status = DONE;
    return saved(event);
  }

  private void defineRoute(CalendarEvent event, UUID origin, UUID destination) {
    require(
        origin != null && destination != null && !origin.equals(destination),
        "Válassz külön kiindulási címet és célhelyszínt.");
    require(
        locations.findAllById(List.of(origin.toString(), destination.toString())).size() == 2,
        "Ismeretlen helyszín.");
    event.moveOriginId = origin.toString();
    event.moveDestinationId = destination.toString();
  }

  private static void setSchedule(CalendarEvent event, LocalDate start, LocalDate end) {
    event.plannedEnd = Calendars.endOfRange(start, end);
    event.plannedStart = start;
  }

  private CalendarEvent lock(UUID id) {
    return requirePlan(events.lockPlan(id.toString()));
  }

  private static CalendarEvent requirePlan(Optional<CalendarEvent> found) {
    return found
        .filter(event -> event.type == MOVE && event.status != CANCELLED)
        .orElseThrow(
            () -> new ResponseStatusException(NOT_FOUND, "A költözési terv nem található."));
  }

  private static CalendarEvent managed(CalendarEvent event) {
    check(event.moveOriginId != null, "A terv hagyományos naptáreseményként szerkeszthető.");
    return event;
  }

  private static void revision(CalendarEvent event, long version) {
    check(event.version == version, "A költözési terv időközben megváltozott.");
  }

  private static Map<String, Selected> selection(List<Selected> items) {
    require(
        items != null && !items.isEmpty() && items.size() <= MAX_ITEMS,
        "Egy költözéshez 1–100 tárgy adható meg.");
    var selected = new LinkedHashMap<String, Selected>();
    for (var item : items) {
      require(item != null && item.id() != null && item.version() >= 1, "Érvénytelen tárgyverzió.");
      require(selected.put(item.id().toString(), item) == null, "Egy tárgy egyszer jelölhető ki.");
    }
    return selected;
  }

  private Map<String, ItemEntity> lockItems(Map<String, Selected> selected) {
    return indexed(inventory.lockForCalendar(new TreeSet<>(selected.keySet())));
  }

  private static Map<String, ItemEntity> indexed(List<ItemEntity> rows) {
    return rows.stream().collect(Collectors.toMap(row -> row.id, Function.identity()));
  }

  private static void append(
      CalendarEvent event, Map<String, Selected> selected, Map<String, ItemEntity> rows) {
    require(
        event.items.size() + selected.size() <= MAX_ITEMS,
        "Egy költözéshez legfeljebb 100 tárgy kapcsolható.");
    for (var entry : selected.entrySet()) {
      var item = rows.get(entry.getKey());
      check(
          item != null && !item.trashed && item.version == entry.getValue().version(),
          "A tárgy időközben megváltozott. Ellenőrizd újra a kijelölést.");
      check(event.moveOriginId.equals(item.locationId), "A tárgy kiindulási címe nem egyezik.");
      event.items.put(
          item.id, new CalendarEvent.EventItem(item.locationId, false, event.status == DONE));
    }
  }

  private Plan saved(CalendarEvent event) {
    events.flush();
    return detail(event);
  }

  private Plan detail(CalendarEvent event) {
    var rows = indexed(inventory.findAllById(event.items.keySet()));
    var completed = actuals(facts.attached(List.of(event.id)).getOrDefault(event.id, List.of()));
    var origin = origin(event, rows, completed);
    var sales = new HashSet<>(saleItems());
    var items =
        event.items.entrySet().stream()
            .filter(link -> rows.containsKey(link.getKey()))
            .map(
                link -> {
                  var item = rows.get(link.getKey());
                  return new Entry(
                      item.id,
                      item.name,
                      item.version,
                      item.locationId,
                      link.getValue().addedAfterClose(),
                      sales.contains(item.id),
                      item.trashed || !Objects.equals(origin, item.locationId),
                      completed.get(item.id));
                })
            .sorted(Comparator.comparing(Entry::name).thenComparing(Entry::id))
            .toList();
    return new Plan(summary(event, origin), items);
  }

  private static Map<String, CalendarFacts.Fact> actuals(List<CalendarFacts.Fact> facts) {
    var completed = new HashMap<String, CalendarFacts.Fact>();
    for (var fact : facts) {
      if (fact.type() == MOVE && !fact.withdrawn())
        completed.putIfAbsent(fact.itemId().toString(), fact);
    }
    return completed;
  }

  private static String origin(
      CalendarEvent event,
      Map<String, ItemEntity> rows,
      Map<String, CalendarFacts.Fact> completed) {
    if (event.moveOriginId != null) return event.moveOriginId;
    var origins = new HashSet<String>();
    for (var link : event.items.entrySet()) {
      var old = link.getValue().originLocationId();
      if (old == null && completed.containsKey(link.getKey()))
        old = key(completed.get(link.getKey()).originLocationId());
      if (old == null && rows.containsKey(link.getKey())) old = rows.get(link.getKey()).locationId;
      origins.add(old);
    }
    return origins.size() == 1 ? origins.iterator().next() : null;
  }

  private static Summary summary(CalendarEvent event, String origin) {
    return new Summary(
        event.id,
        event.version,
        event.title,
        origin,
        event.moveDestinationId,
        event.status,
        event.plannedStart,
        event.plannedEnd,
        event.moveStarted,
        event.moveOriginId != null);
  }

  private static String key(UUID id) {
    return Objects.toString(id, null);
  }

  private static void check(boolean valid, String message) {
    if (!valid) throw new ResponseStatusException(CONFLICT, message);
  }
}
