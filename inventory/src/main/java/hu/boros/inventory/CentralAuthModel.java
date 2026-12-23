package hu.boros.inventory;

import org.springframework.context.annotation.Profile;
import org.springframework.web.bind.annotation.ControllerAdvice;
import org.springframework.web.bind.annotation.ModelAttribute;

@ControllerAdvice
@Profile("oth-oidc")
class CentralAuthModel {
  @ModelAttribute("centralAuth")
  boolean centralAuth() {
    return true;
  }
}
