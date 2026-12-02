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
  private final InventoryChanges offline;

  ItemMoves(ItemRepository items, MoveRecorder recorder, InventoryChanges offline) {
    this.items = items;
    this.recorder = recorder;
    this.offline = offline;
  }

  @Transactional(propagation = Propagation.MANDATORY)
  public void complete(CompletedMove move, long version) {
    int changed =
        move.planId() == null
            ? items.completeMove(move.itemId(), version)
            : items.completePlannedMove(move.itemId(), version, move.origin(), move.destination());
    Ledger.changed(changed);
    recorder.record(move);
    offline.item(move.itemId());
  }
}
