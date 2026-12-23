package hu.boros.inventory;

import hu.boroscode.auth.AuthIdentity;
import hu.boroscode.auth.offline.OfflineKeyIssuer;
import hu.boroscode.auth.offline.OfflineKeyStore;
import java.io.IOException;
import java.nio.file.Path;
import java.time.Clock;
import java.util.Map;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Profile;
import org.springframework.core.io.ClassPathResource;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.security.oauth2.client.authentication.OAuth2AuthenticationToken;
import org.springframework.security.web.csrf.CsrfToken;
import org.springframework.web.bind.annotation.*;

@RestController
@Profile("oth-oidc")
@RequestMapping("/api/offline/v1")
class CentralOfflineWeb {
  private final OfflineKeyIssuer issuer;
  private final Clock clock = Clock.systemUTC();
  private long minute = -1;
  private int issues;

  CentralOfflineWeb(
      @Value("${OTH_OFFLINE_KEY_DIRECTORY}") Path directory,
      @Value("${OTH_OFFLINE_MASTER_KEY_FILE}") Path master)
      throws IOException {
    for (String file : new String[] {"index.js", "crypto.js", "store.js"}) {
      if (!new ClassPathResource("static/leltar/assets/central-vault/" + file).exists())
        throw new IllegalStateException("Pinned offline browser library is missing.");
    }
    issuer =
        new OfflineKeyIssuer(
            "otthontar",
            CentralAccountSecurity.SETTINGS,
            new OfflineKeyStore(directory, master),
            clock);
  }

  @GetMapping("/access")
  ResponseEntity<Map<String, Object>> access(
      OAuth2AuthenticationToken authentication,
      @RequestHeader("X-Otthontar-User") String account,
      CsrfToken csrf) {
    var user = matching(authentication, account);
    if (user == null)
      return ResponseEntity.status(403).cacheControl(CacheControl.noStore()).build();
    return ResponseEntity.ok()
        .cacheControl(CacheControl.noStore())
        .body(
            Map.of(
                "account",
                AuthIdentity.account(CentralIdentityLinks.ISSUER, user.getIdToken().getSubject()),
                "authTime",
                user.getIdToken().getAuthenticatedAt().getEpochSecond(),
                "csrfHeader",
                csrf.getHeaderName(),
                "csrfToken",
                csrf.getToken()));
  }

  record Device(String device) {}

  @PostMapping(value = "/key", consumes = "application/json")
  ResponseEntity<Map<String, String>> key(
      OAuth2AuthenticationToken authentication,
      @RequestHeader("X-Otthontar-User") String account,
      @RequestBody Device request) {
    if (matching(authentication, account) == null)
      return ResponseEntity.status(403).cacheControl(CacheControl.noStore()).build();
    if (!allowIssue())
      return ResponseEntity.status(429).cacheControl(CacheControl.noStore()).build();
    return issuer.issue(authentication, request.device());
  }

  private static CentralLoginUser matching(OAuth2AuthenticationToken auth, String account) {
    return auth != null
            && auth.getPrincipal() instanceof CentralLoginUser user
            && user.id.equals(account)
        ? user
        : null;
  }

  // Bound key creation at the dedicated, single-process Otthontár service.
  private synchronized boolean allowIssue() {
    long now = clock.instant().getEpochSecond() / 60;
    if (now != minute) {
      minute = now;
      issues = 0;
    }
    if (issues >= 12) return false;
    issues++;
    return true;
  }
}
