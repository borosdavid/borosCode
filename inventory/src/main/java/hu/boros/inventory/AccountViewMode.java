package hu.boros.inventory;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.web.bind.annotation.ControllerAdvice;
import org.springframework.web.bind.annotation.ModelAttribute;

@ControllerAdvice
class AccountViewMode {
  private final boolean central;

  AccountViewMode(@Value("${app.security.central-auth:false}") boolean central) {
    this.central = central;
  }

  @ModelAttribute("centralAuth")
  boolean centralAuth() {
    return central;
  }
}
