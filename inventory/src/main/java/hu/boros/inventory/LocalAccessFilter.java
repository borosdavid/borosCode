package hu.boros.inventory;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletRequestWrapper;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.net.URI;
import java.util.Collections;
import java.util.Set;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

/**
 * Explicit host boundary: local by default; optional HTTPS origin through a loopback proxy only.
 */
@Component
@Order(Ordered.HIGHEST_PRECEDENCE)
public class LocalAccessFilter extends OncePerRequestFilter {
  private final URI publicOrigin;
  private final String proxyForwardedHost;
  private final boolean centralAuth;

  public LocalAccessFilter() {
    this("", true, "127.0.0.1");
  }

  public LocalAccessFilter(String origin, boolean secureCookie, String bind) {
    this(origin, secureCookie, bind, "");
  }

  public LocalAccessFilter(
      String origin, boolean secureCookie, String bind, String proxyForwardedHost) {
    this(origin, secureCookie, bind, proxyForwardedHost, false);
  }

  @Autowired
  public LocalAccessFilter(
      @Value("${app.security.public-origin:}") String origin,
      @Value("${server.servlet.session.cookie.secure:true}") boolean secureCookie,
      @Value("${server.address:127.0.0.1}") String bind,
      @Value("${app.security.proxy-forwarded-host:}") String proxyForwardedHost,
      @Value("${app.security.central-auth:false}") boolean centralAuth) {
    this.centralAuth = centralAuth;
    publicOrigin = origin.isBlank() ? null : URI.create(origin);
    this.proxyForwardedHost = proxyForwardedHost;
    if (publicOrigin != null
        && (!"https".equals(publicOrigin.getScheme())
            || publicOrigin.getHost() == null
            || publicOrigin.getUserInfo() != null
            || publicOrigin.getRawQuery() != null
            || publicOrigin.getRawFragment() != null
            || !Set.of("", "/").contains(publicOrigin.getRawPath())
            || (publicOrigin.getPort() != -1 && publicOrigin.getPort() != 443)
            || !secureCookie
            || !Set.of("localhost", "127.0.0.1", "::1").contains(bind)))
      throw new IllegalArgumentException(
          "Public origin requires HTTPS, secure cookies and loopback binding.");
    if (!proxyForwardedHost.isEmpty()
        && (publicOrigin == null
            || !proxyForwardedHost.equalsIgnoreCase(
                URI.create("https://" + proxyForwardedHost).getHost())))
      throw new IllegalArgumentException(
          "Proxy forwarded host requires a hostname and a configured public origin.");
  }

  static String applicationPath(HttpServletRequest request) {
    return request.getRequestURI().substring(request.getContextPath().length());
  }

  static boolean localOperator(HttpServletRequest request) {
    return loopbackAddress(request.getRemoteAddr())
        && Set.of("localhost", "127.0.0.1", "[::1]", "::1").contains(request.getServerName())
        && !hasForwardingHeaders(request);
  }

  private static boolean loopbackAddress(String address) {
    return Set.of("127.0.0.1", "::1", "0:0:0:0:0:0:0:1").contains(address);
  }

  private static boolean hasForwardingHeaders(HttpServletRequest request) {
    return Collections.list(request.getHeaderNames()).stream()
        .anyMatch(
            name ->
                name.equalsIgnoreCase("Forwarded")
                    || name.toLowerCase(java.util.Locale.ROOT).startsWith("x-forwarded-"));
  }

  @Override
  protected void doFilterInternal(
      HttpServletRequest request, HttpServletResponse response, FilterChain chain)
      throws ServletException, IOException {
    response.setHeader("X-Content-Type-Options", "nosniff");
    response.setHeader("Referrer-Policy", "same-origin");
    response.setHeader("X-Frame-Options", "DENY");
    response.setHeader("Content-Security-Policy", "frame-ancestors 'none'");
    String path = applicationPath(request);
    if (path.equals("/api")
        || path.startsWith("/api/")
        || path.startsWith("/leltar")
        || AccountSecurity.lakberendezoPage(request)
        || path.startsWith("/auth/")
        || path.startsWith("/login/oauth2/")
        || path.startsWith("/oauth2/")
        || path.startsWith("/logout/connect/")
        || path.equals("/login")
        || path.equals("/logout")
        || path.equals("/sw.js")) {
      response.setHeader("Cache-Control", "no-store");
    }
    boolean forwarded = hasForwardingHeaders(request);
    String host = request.getServerName();
    boolean local = Set.of("localhost", "127.0.0.1", "[::1]", "::1").contains(host);
    boolean loopback = loopbackAddress(request.getRemoteAddr());
    String forwardedHost = request.getHeader("X-Forwarded-Host");
    boolean trustedProxy =
        publicOrigin != null
            && publicOrigin.getHost().equalsIgnoreCase(host)
            && loopback
            && request.getHeader("Forwarded") == null
            && (request.getHeader("X-Forwarded-Proto") == null
                || "https".equals(request.getHeader("X-Forwarded-Proto")))
            && (forwardedHost == null
                || publicOrigin.getHost().equalsIgnoreCase(forwardedHost)
                || (!proxyForwardedHost.isEmpty()
                    && proxyForwardedHost.equalsIgnoreCase(forwardedHost)))
            && (request.getHeader("Host").equalsIgnoreCase(publicOrigin.getHost())
                || request.getHeader("Host").equalsIgnoreCase(publicOrigin.getHost() + ":443"));
    boolean oidcCallback =
        centralAuth
            && trustedProxy
            && "GET".equals(request.getMethod())
            && "/login/oauth2/code/boroscode".equals(path);
    if ((!trustedProxy && (forwarded || !local))
        || ("cross-site".equals(request.getHeader("Sec-Fetch-Site")) && !oidcCallback)) {
      response.sendError(403, "Remote access is not configured. Use the local application.");
      return;
    }
    if (path.equals(OperatorStatus.PATH) && !localOperator(request)) {
      response.sendError(403);
      return;
    }
    if (trustedProxy && path.startsWith("/actuator")) {
      response.sendError(403, "Health is only available on the local interface.");
      return;
    }
    if (path.startsWith("/api/")
        && !Set.of("GET", "HEAD", "OPTIONS").contains(request.getMethod())) {
      String origin = request.getHeader("Origin");
      String expected =
          trustedProxy
              ? "https://" + request.getHeader("Host")
              : request.getScheme() + "://" + request.getHeader("Host");
      if (!"1".equals(request.getHeader("X-Otthontar-Request"))
          || (origin != null && !origin.equals(expected))) {
        response.sendError(403, "Same-origin application request required.");
        return;
      }
    }
    if (trustedProxy) {
      // The configured origin and verified socket peer establish HTTPS, not client-supplied
      // headers.
      chain.doFilter(
          new HttpServletRequestWrapper(request) {
            @Override
            public String getScheme() {
              return "https";
            }

            @Override
            public boolean isSecure() {
              return true;
            }

            @Override
            public int getServerPort() {
              return 443;
            }

            @Override
            public StringBuffer getRequestURL() {
              return new StringBuffer("https://").append(getServerName()).append(getRequestURI());
            }
          },
          response);
    } else chain.doFilter(request, response);
  }
}
