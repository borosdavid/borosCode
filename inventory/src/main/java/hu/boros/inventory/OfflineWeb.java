package hu.boros.inventory;

import java.util.UUID;
import org.springframework.http.*;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/offline/v1")
class OfflineWeb {
  private final OfflineInventory inventory;

  OfflineWeb(OfflineInventory inventory) {
    this.inventory = inventory;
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
