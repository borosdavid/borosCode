package hu.boros.inventory;

import jakarta.persistence.LockModeType;
import java.time.LocalDate;
import java.util.Collection;
import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;

interface CalendarEventRepository extends JpaRepository<CalendarEvent, String> {
  @Lock(LockModeType.PESSIMISTIC_WRITE)
  @Query("select event from CalendarEvent event where event.id = :id")
  Optional<CalendarEvent> lockPlan(String id);

  List<CalendarEvent> findByTypeAndStatusNotOrderByPlannedStartAscIdAsc(
      CalendarEvent.Type type, CalendarEvent.Status status);

  @Query(
      "select distinct key(link) from CalendarEvent event join event.items link where event.type = :type and event.status = :status")
  List<String> plannedItemIds(CalendarEvent.Type type, CalendarEvent.Status status);

  @Query(
      """
      select e from CalendarEvent e
      where coalesce(e.actualStart, e.plannedStart) < :until
        and coalesce(e.actualEnd, e.plannedEnd) >= :from
        and (:type is null or e.type = :type)
        and (:status is null or e.status = :status)
        and (:itemId is null or :itemId in (select key(link) from CalendarEvent ev
              join ev.items link where ev.id = e.id))
        and (:locationId is null or e.locationId = :locationId or exists (
              select 1 from CalendarEvent ev join ev.items link
              where ev.id = e.id and link.originLocationId = :locationId))
      order by coalesce(e.actualStart, e.plannedStart), e.id
      """)
  List<CalendarEvent> inPeriod(
      LocalDate from,
      LocalDate until,
      CalendarEvent.Type type,
      CalendarEvent.Status status,
      String locationId,
      String itemId);

  @Query(
      """
      select distinct e.id from CalendarEvent e join e.items link
      where e.type = :otherType and e.status = :status
        and e.plannedStart <= :end and e.plannedEnd >= :start
        and key(link) in :itemIds
      order by e.id
      """)
  List<String> overlapping(
      CalendarEvent.Type otherType,
      CalendarEvent.Status status,
      LocalDate start,
      LocalDate end,
      Collection<String> itemIds);

  @Query(
      """
      select distinct e from CalendarEvent e join e.items link
      where e.type = :type and e.status = :status and e.id <> :excludedId
        and key(link) in :itemIds
      order by e.plannedStart, e.id
      """)
  List<CalendarEvent> openPlansForItems(
      CalendarEvent.Type type,
      CalendarEvent.Status status,
      String excludedId,
      Collection<String> itemIds);

  default String onlyOpenPlanForItem(CalendarEvent.Type type, String itemId) {
    var matches = openPlansForItems(type, CalendarEvent.Status.PLANNED, "", List.of(itemId));
    return matches.size() == 1 ? matches.getFirst().id : null;
  }

  @Query(
      """
      select e from CalendarEvent e join e.items link
      where e.status = :status and key(link) = :itemId
      order by e.plannedStart, e.id
      """)
  List<CalendarEvent> openForItem(CalendarEvent.Status status, String itemId);

  @Query(
      """
      select e from CalendarEvent e join e.items link
      where e.type = :type and e.status <> :cancelled and key(link) = :itemId
      order by e.plannedStart, e.id
      """)
  List<CalendarEvent> linkable(
      CalendarEvent.Type type, CalendarEvent.Status cancelled, String itemId);
}
