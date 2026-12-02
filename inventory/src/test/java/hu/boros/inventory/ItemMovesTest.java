package hu.boros.inventory;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

import hu.boros.inventory.move.MoveRecorder;
import hu.boros.inventory.move.MoveRecorder.CompletedMove;
import org.junit.jupiter.api.Test;
import org.springframework.web.server.ResponseStatusException;

class ItemMovesTest {
  private final ItemRepository items = mock(ItemRepository.class);
  private final MoveRecorder recorder = mock(MoveRecorder.class);
  private final InventoryChanges offline = mock(InventoryChanges.class);
  private final ItemMoves moves = new ItemMoves(items, recorder, offline);
  private final CompletedMove move = new CompletedMove("item", "origin", "destination");

  @Test
  void recordsTheMoveThroughThePortAfterTheVersionedUpdate() {
    when(items.completeMove("item", 4)).thenReturn(1);

    moves.complete(move, 4);

    var order = inOrder(items, recorder, offline);
    order.verify(items).completeMove("item", 4);
    order.verify(recorder).record(move);
    order.verify(offline).item("item");
    order.verifyNoMoreInteractions();
  }

  @Test
  void rejectsAnUnchangedItemWithoutRecordingAMove() {
    var conflict = assertThrows(ResponseStatusException.class, () -> moves.complete(move, 4));

    assertEquals(409, conflict.getStatusCode().value());
    verifyNoInteractions(recorder, offline);
  }
}
