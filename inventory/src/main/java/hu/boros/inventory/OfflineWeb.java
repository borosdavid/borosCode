package hu.boros.inventory;

import java.util.UUID;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.dao.OptimisticLockingFailureException;
import org.springframework.http.*;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/offline/v1")
class OfflineWeb {
  private final OfflineInventory inventory;

  private final OfflineMutations mutations;

  OfflineWeb(OfflineInventory inventory, OfflineMutations mutations) {
    this.inventory = inventory;
    this.mutations = mutations;
  }

  @GetMapping("/snapshot")
  ResponseEntity<OfflineInventory.Page> snapshot(
      @AuthenticationPrincipal AccountSecurity.LoginUser user,
      @RequestHeader("X-Otthontar-User") String account,
      @RequestParam(required = false) String at,
      @RequestParam(required = false) UUID after,
      @RequestParam(defaultValue = "50") int limit) {
    verify(user, account);
    return noStore(inventory.snapshot(at, after, limit));
  }

  @GetMapping("/changes")
  ResponseEntity<OfflineInventory.Page> changes(
      @AuthenticationPrincipal AccountSecurity.LoginUser user,
      @RequestHeader("X-Otthontar-User") String account,
      @RequestParam String after,
      @RequestParam(required = false) String at,
      @RequestParam(defaultValue = "50") int limit) {
    verify(user, account);
    return noStore(inventory.changes(after, at, limit));
  }

  @PostMapping("/mutations/{operation}")
  ResponseEntity<OfflineMutations.Receipt> apply(
      @AuthenticationPrincipal AccountSecurity.LoginUser user,
      @RequestHeader("X-Otthontar-User") String account,
      @PathVariable UUID operation,
      @RequestBody OfflineMutations.Mutation mutation) {
    verify(user, account);
    return ResponseEntity.ok()
        .cacheControl(CacheControl.noStore())
        .body(mutations.apply(account, operation, mutation));
  }

  @ExceptionHandler({
    DataIntegrityViolationException.class,
    OptimisticLockingFailureException.class
  })
  ProblemDetail conflictingWrite() {
    return ProblemDetail.forStatusAndDetail(
        HttpStatus.CONFLICT,
        "A név vagy azonosító már foglalt, vagy a hivatkozott adat időközben megváltozott.");
  }

  private static void verify(AccountSecurity.LoginUser user, String account) {
    if (user == null || !user.id.equals(account)) {
      throw new ResponseStatusException(
          HttpStatus.FORBIDDEN, "A bejelentkezett fiók megváltozott.");
    }
  }

  private static ResponseEntity<OfflineInventory.Page> noStore(OfflineInventory.Page page) {
    return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(page);
  }
}
