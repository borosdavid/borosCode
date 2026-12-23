package hu.boros.inventory;

import static org.junit.jupiter.api.Assertions.*;

import java.time.Instant;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.oauth2.core.OAuth2AuthenticationException;
import org.springframework.security.oauth2.core.oidc.OidcIdToken;
import org.springframework.security.oauth2.core.oidc.user.DefaultOidcUser;

class CentralAccountSecurityTest {
  private static final Instant NOW = Instant.parse("2026-12-23T09:00:00Z");
  private static final String ISSUER = CentralIdentityLinks.ISSUER;

  private static DefaultOidcUser user(String issuer, String audience, String role, Instant issued) {
    var claims =
        Map.<String, Object>of(
            "iss", issuer,
            "sub", "fixture-subject",
            "aud", List.of(audience),
            "auth_time", NOW.minusSeconds(10),
            "resource_access", Map.of("otthontar", Map.of("roles", List.of(role))));
    var id = new OidcIdToken("fixture", issued, NOW.plusSeconds(60), claims);
    return new DefaultOidcUser(List.of(new SimpleGrantedAuthority("ROLE_USER")), id);
  }

  private static CentralIdentityLinks links(AccountEntity account) {
    return new CentralIdentityLinks(null, null) {
      @Override
      public Optional<AccountEntity> resolve(String issuer, String subject) {
        assertEquals(ISSUER, issuer);
        assertEquals("fixture-subject", subject);
        return Optional.ofNullable(account);
      }
    };
  }

  @Test
  void preservesExistingUuidAndRejectsUnmappedOrWrongClient() {
    var account = new AccountEntity("fixture", "fixture");
    var links = links(account);
    var principal =
        CentralAccountSecurity.mapped(
            user(ISSUER, "otthontar", "owner", NOW.minusSeconds(5)), links, NOW);
    assertEquals(account.id, principal.id);
    assertEquals(account.username, principal.username);
    assertNull(principal.getPassword());
    assertThrows(
        OAuth2AuthenticationException.class,
        () ->
            CentralAccountSecurity.mapped(
                user(ISSUER, "otthontar", "other", NOW.minusSeconds(5)), links, NOW));
    assertThrows(
        OAuth2AuthenticationException.class,
        () ->
            CentralAccountSecurity.mapped(
                user(ISSUER, "mav-tracker", "owner", NOW.minusSeconds(5)), links, NOW));
    assertThrows(
        OAuth2AuthenticationException.class,
        () ->
            CentralAccountSecurity.mapped(
                user("https://other.invalid/realms/boroscode", "otthontar", "owner", NOW),
                links,
                NOW));
    assertThrows(
        OAuth2AuthenticationException.class,
        () ->
            CentralAccountSecurity.mapped(
                user(ISSUER, "otthontar", "owner", NOW.minusSeconds(240)), links, NOW));
    assertThrows(
        OAuth2AuthenticationException.class,
        () ->
            CentralAccountSecurity.mapped(
                user(ISSUER, "otthontar", "owner", NOW.minusSeconds(5)), links(null), NOW));
  }
}
