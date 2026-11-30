package hu.boros.inventory;

import static hu.boros.inventory.CalendarEvent.Status.PLANNED;
import static hu.boros.inventory.CalendarEvent.Type.MOVE;

import hu.boros.inventory.move.MoveRecorder;
import jakarta.persistence.EntityManager;
import java.time.Clock;
import java.util.List;
import java.util.UUID;
import org.springframework.stereotype.Service;

@Service
class CalendarMoveRecorder implements MoveRecorder {
  private final EntityManager entities;
  private final CalendarEventRepository events;
  private final Clock clock;

  CalendarMoveRecorder(EntityManager entities, CalendarEventRepository events, Clock clock) {
    this.entities = entities;
    this.events = events;
    this.clock = clock;
  }

  @Override
  public void record(CompletedMove move) {
    var fact = new CalendarFact(UUID.randomUUID().toString(), MOVE, move.itemId());
    fact.movedOn = CalendarTime.today(clock);
    fact.originLocationId = move.origin();
    fact.destinationLocationId = move.destination();
    fact.eventId = move.planId() == null ? onlyMatchingPlan(move) : move.planId();
    entities.persist(fact);
  }

  private String onlyMatchingPlan(CompletedMove move) {
    var matches =
        events.openPlansForItems(MOVE, PLANNED, "", List.of(move.itemId())).stream()
            .filter(
                plan ->
                    plan.moveOriginId == null
                        || (plan.moveStarted
                            && plan.moveOriginId.equals(move.origin())
                            && move.destination().equals(plan.moveDestinationId)))
            .toList();
    return matches.size() == 1 ? matches.getFirst().id : null;
  }
}
