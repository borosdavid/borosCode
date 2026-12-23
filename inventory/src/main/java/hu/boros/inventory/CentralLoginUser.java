package hu.boros.inventory;

import java.util.Map;
import org.springframework.security.oauth2.core.oidc.OidcIdToken;
import org.springframework.security.oauth2.core.oidc.OidcUserInfo;
import org.springframework.security.oauth2.core.oidc.user.OidcUser;

/** The existing local principal contract is retained even for central identity. */
final class CentralLoginUser extends AccountSecurity.LoginUser implements OidcUser {
  private final OidcUser oidc;

  CentralLoginUser(AccountEntity account, OidcUser oidc) {
    super(account);
    eraseCredentials();
    this.oidc = oidc;
  }

  @Override
  public String getName() {
    return oidc.getName();
  }

  @Override
  public Map<String, Object> getClaims() {
    return oidc.getClaims();
  }

  @Override
  public Map<String, Object> getAttributes() {
    return oidc.getAttributes();
  }

  @Override
  public OidcUserInfo getUserInfo() {
    return oidc.getUserInfo();
  }

  @Override
  public OidcIdToken getIdToken() {
    return oidc.getIdToken();
  }
}
