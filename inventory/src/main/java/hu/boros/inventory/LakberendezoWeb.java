package hu.boros.inventory;

import jakarta.servlet.http.HttpServletResponse;
import org.springframework.http.HttpHeaders;
import org.springframework.stereotype.Controller;
import org.springframework.ui.Model;
import org.springframework.web.bind.annotation.GetMapping;

@Controller
class LakberendezoWeb {
  @GetMapping("/lakberendezo")
  String canonical() {
    return "redirect:/lakberendezo/";
  }

  @GetMapping("/lakberendezo/")
  String editor(Model model, HttpServletResponse response) {
    response.setHeader(HttpHeaders.CACHE_CONTROL, "no-store");
    model.addAttribute("lakberendezoActive", true);
    return "lakberendezo/index";
  }
}
