package hu.boros.inventory;

import hu.boros.inventory.move.MoveRecorder;
import hu.boros.inventory.move.MoveRecorder.CompletedMove;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

@Service
class ItemMoves {
  private final ItemRepository items;
  private final MoveRecorder recorder;

  ItemMoves(ItemRepository items, MoveRecorder recorder) {
    this.items = items;
    this.recorder = recorder;
  }

  @Transactional(propagation = Propagation.MANDATORY)
  public void complete(CompletedMove move, long version) {
    Ledger.changed(items.completeMove(move.itemId(), version));
    recorder.record(move);
  }
}
