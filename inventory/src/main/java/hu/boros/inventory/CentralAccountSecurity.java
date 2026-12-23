package hu.boros.inventory;

import hu.boroscode.auth.AuthIdentity;
import hu.boroscode.auth.AuthSecurity;
import hu.boroscode.auth.AuthSettings;
import hu.boroscode.auth.OidcSupport;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.*;
import java.io.IOException;
import java.time.Instant;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.*;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configurers.oauth2.client.OidcBackChannelLogoutHandler;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.oauth2.client.oidc.session.InMemoryOidcSessionRegistry;
import org.springframework.security.oauth2.client.oidc.session.OidcSessionRegistry;
import org.springframework.security.oauth2.client.oidc.userinfo.OidcUserService;
import org.springframework.security.oauth2.client.registration.ClientRegistrationRepository;
import org.springframework.security.oauth2.core.OAuth2AuthenticationException;
import org.springframework.security.oauth2.core.oidc.user.OidcUser;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.context.SecurityContextHolderFilter;
import org.springframework.security.web.savedrequest.NullRequestCache;
import org.springframework.web.filter.OncePerRequestFilter;

@Configuration
@Profile("oth-oidc")
class CentralAccountSecurity {
  static final AuthSettings SETTINGS =
      new AuthSettings(
          CentralIdentityLinks.ISSUER,
          "otthontar",
          "https://boroscode.com/otthontar",
          "OTHSESSION",
          "owner");

  @Bean
  ClientRegistrationRepository centralRegistration(
      @Value("${OTH_OIDC_CLIENT_SECRET}") String secret) {
    return OidcSupport.registration(SETTINGS, secret);
  }

  @Bean
  OidcSessionRegistry othSessionRegistry() {
    return new InMemoryOidcSessionRegistry();
  }

  @Bean
  OidcBackChannelLogoutHandler othBackChannel(OidcSessionRegistry registry) {
    return AuthSecurity.backChannel(SETTINGS, registry);
  }

  static CentralLoginUser mapped(OidcUser user, CentralIdentityLinks links, Instant now) {
    var token = user.getIdToken();
    if (token.getIssuer() == null
        || !SETTINGS.issuer().equals(token.getIssuer().toString())
        || token.getAudience() == null
        || !token.getAudience().contains(SETTINGS.clientId())
        || !AuthIdentity.hasRole(token.getClaims(), SETTINGS.clientId(), SETTINGS.role())
        || token.getClaimAsInstant("auth_time") == null
        || token.getClaimAsInstant("auth_time").isAfter(now.plusSeconds(30))
        || !AuthIdentity.fresh(token.getIssuedAt(), token.getExpiresAt(), now))
      throw new OAuth2AuthenticationException("access_denied");
    var account =
        links
            .resolve(SETTINGS.issuer(), token.getSubject())
            .orElseThrow(() -> new OAuth2AuthenticationException("access_denied"));
    return new CentralLoginUser(account, user);
  }

  @Bean
  SecurityFilterChain centralFilterChain(
      HttpSecurity http,
      AccountRepository accounts,
      CentralIdentityLinks links,
      ClientRegistrationRepository registrations,
      @Value("${server.servlet.context-path}") String context,
      @Value("${app.security.public-origin}") String origin,
      @Value("${server.servlet.session.cookie.name}") String cookie,
      @Value("${app.security.central-test-opt-in:false}") boolean testOptIn)
      throws Exception {
    if (!testOptIn
        || !"/otthontar".equals(context)
        || !"https://boroscode.com".equals(origin)
        || !SETTINGS.cookieName().equals(cookie))
      throw new IllegalStateException("Development opt-in and exact OTH configuration required.");
    var users = new OidcUserService();
    return http.authorizeHttpRequests(
            auth ->
                auth.requestMatchers(
                        "/login",
                        "/auth/login",
                        "/oauth2/authorization/boroscode",
                        "/login/oauth2/code/boroscode",
                        "/logout/connect/back-channel/boroscode",
                        "/error",
                        "/offline.html",
                        "/leltar/assets/offline-store.js",
                        "/leltar/assets/offline-inventory.js",
                        "/leltar/assets/central-offline.js",
                        "/leltar/assets/central-offline-db.js",
                        "/leltar/assets/central-vault/index.js",
                        "/leltar/assets/central-vault/store.js",
                        "/leltar/assets/central-vault/crypto.js",
                        "/inventory.css",
                        "/inventory.js",
                        "/auth.js",
                        "/photo-input.js",
                        "/pwa.js",
                        "/sw.js",
                        "/manifest.webmanifest",
                        "/icons/**",
                        "/actuator/health",
                        OperatorStatus.PATH)
                    .permitAll()
                    .requestMatchers(AccountSecurity::publicVersionedAsset)
                    .permitAll()
                    .anyRequest()
                    .hasRole("USER"))
        .requestCache(cache -> cache.requestCache(new NullRequestCache()))
        .oauth2Login(
            login ->
                login
                    .loginPage("/login")
                    .authorizationEndpoint(
                        endpoint ->
                            endpoint.authorizationRequestResolver(
                                OidcSupport.resolver(registrations)))
                    .userInfoEndpoint(
                        endpoint ->
                            endpoint.oidcUserService(
                                request -> mapped(users.loadUser(request), links, Instant.now())))
                    .successHandler(
                        (request, response, authentication) -> {
                          var session = request.getSession(false);
                          boolean planner =
                              session != null
                                  && Boolean.TRUE.equals(session.getAttribute("oth.central.next"));
                          if (session != null) session.removeAttribute("oth.central.next");
                          response.sendRedirect(
                              SETTINGS.baseUrl() + (planner ? "/lakberendezo/" : "/leltar"));
                        })
                    .failureUrl("/login?error"))
        .oidcLogout(
            logout ->
                logout.backChannel(org.springframework.security.config.Customizer.withDefaults()))
        .logout(
            logout ->
                logout
                    .logoutSuccessHandler(OidcSupport.logout(SETTINGS, registrations))
                    .deleteCookies(SETTINGS.cookieName()))
        .sessionManagement(
            session -> session.sessionFixation(fixation -> fixation.changeSessionId()))
        .exceptionHandling(
            errors ->
                errors
                    .authenticationEntryPoint(
                        (request, response, exception) -> {
                          if (AccountSecurity.api(request)) AccountSecurity.unauthorized(response);
                          else
                            response.sendRedirect(
                                request.getContextPath()
                                    + "/login"
                                    + (AccountSecurity.lakberendezoPage(request)
                                        ? "?next=lakberendezo"
                                        : ""));
                        })
                    .accessDeniedHandler(
                        (request, response, exception) -> AuthSecurity.json(response, 403)))
        .addFilterAfter(new CentralSessionFilter(links), SecurityContextHolderFilter.class)
        .addFilterAfter(
            new AccountSecurity.AccountSessionFilter(accounts), CentralSessionFilter.class)
        .build();
  }

  static final class CentralSessionFilter extends OncePerRequestFilter {
    final CentralIdentityLinks links;

    CentralSessionFilter(CentralIdentityLinks links) {
      this.links = links;
    }

    @Override
    protected void doFilterInternal(
        HttpServletRequest request, HttpServletResponse response, FilterChain chain)
        throws ServletException, IOException {
      var auth = SecurityContextHolder.getContext().getAuthentication();
      if (auth != null && auth.getPrincipal() instanceof CentralLoginUser current) {
        try {
          var checked = mapped(current, links, Instant.now());
          if (!checked.id.equals(current.id) || checked.version != current.version)
            throw new OAuth2AuthenticationException("access_denied");
        } catch (OAuth2AuthenticationException denied) {
          HttpSession session = request.getSession(false);
          if (session != null) session.invalidate();
          SecurityContextHolder.clearContext();
          if (AccountSecurity.api(request)) {
            AccountSecurity.unauthorized(response);
            return;
          }
        }
      } else if (auth != null && auth.isAuthenticated()) {
        SecurityContextHolder.clearContext();
      }
      chain.doFilter(request, response);
    }
  }
}
