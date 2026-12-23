package hu.boros.inventory;

import jakarta.servlet.http.HttpServletRequest;
import java.util.Map;
import org.springframework.security.core.Authentication;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.security.web.csrf.CsrfToken;
import org.springframework.stereotype.Controller;
import org.springframework.ui.Model;
import org.springframework.web.bind.annotation.*;

@Controller
public class AccountPages {
  @Value("${app.security.central-auth:false}")
  boolean central;

  @GetMapping({"/login", "/auth/login"})
  String login(HttpServletRequest request, Model model) {
    model.addAttribute("lakberendezoNext", AccountSecurity.lakberendezoNext(request));
    model.addAttribute("centralAuth", central);
    if (central) {
      var session = request.getSession();
      session.setAttribute("oth.central.next", AccountSecurity.lakberendezoNext(request));
    }
    return "login";
  }

  @GetMapping("/auth/csrf")
  @ResponseBody
  Map<String, String> csrf(CsrfToken token) {
    return Map.of("headerName", token.getHeaderName(), "token", token.getToken());
  }

  @GetMapping("/api/session")
  @ResponseBody
  Map<String, String> session(Authentication auth, CsrfToken token) {
    var user = (AccountSecurity.LoginUser) auth.getPrincipal();
    return Map.of(
        "id",
        user.id,
        "username",
        user.username,
        "headerName",
        token.getHeaderName(),
        "token",
        token.getToken(),
        "authMode",
        central ? "central" : "legacy");
  }
}
