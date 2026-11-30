package hu.boros.inventory.move;

/** Records the outcome of a successful item move within the inventory transaction. */
public interface MoveRecorder {
  record CompletedMove(String itemId, String origin, String destination) {}

  void record(CompletedMove move);
}
