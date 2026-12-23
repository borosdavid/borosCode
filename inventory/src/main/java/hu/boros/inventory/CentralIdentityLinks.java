package hu.boros.inventory;

import java.util.Optional;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/** Explicit existing-account mapping. No username lookup, auto-provisioning or reassignment. */
@Component
class CentralIdentityLinks {
  static final String ISSUER = "https://auth.boroscode.com/realms/boroscode";
  private final JdbcTemplate jdbc;
  private final AccountRepository accounts;

  CentralIdentityLinks(JdbcTemplate jdbc, AccountRepository accounts) {
    this.jdbc = jdbc;
    this.accounts = accounts;
  }

  static boolean validSubject(String subject) {
    return subject != null && subject.matches("[A-Za-z0-9._~:-]{1,255}");
  }

  static boolean validAccount(String account) {
    return account != null && account.matches("[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}");
  }

  @Transactional(readOnly = true)
  public Optional<AccountEntity> resolve(String issuer, String subject) {
    if (!ISSUER.equals(issuer) || !validSubject(subject)) return Optional.empty();
    var ids =
        jdbc.queryForList(
            "SELECT account_id FROM app_central_identity WHERE issuer=? AND subject=?",
            String.class,
            issuer,
            subject);
    if (ids.size() != 1) return Optional.empty();
    return accounts.findById(ids.getFirst()).filter(account -> account.enabled);
  }

  /**
   * Local operator only: insert, never replace an existing link. Unique constraints cover races.
   */
  @Transactional
  public void link(String accountId, String subject) {
    if (!validAccount(accountId)
        || !validSubject(subject)
        || accounts.findById(accountId).filter(account -> account.enabled).isEmpty())
      throw new IllegalArgumentException("Invalid or disabled existing account");
    jdbc.update(
        "INSERT INTO app_central_identity(account_id, issuer, subject) VALUES (?, ?, ?)",
        accountId,
        ISSUER,
        subject);
  }
}
