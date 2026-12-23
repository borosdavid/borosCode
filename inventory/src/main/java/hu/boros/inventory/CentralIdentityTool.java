package hu.boros.inventory;

import org.springframework.boot.WebApplicationType;
import org.springframework.boot.builder.SpringApplicationBuilder;
import org.springframework.context.annotation.Import;

final class CentralIdentityTool {
  @Import({AccountTool.DatabaseOnly.class, CentralIdentityLinks.class})
  static class DatabaseOnly {}

  private CentralIdentityTool() {}

  static void run(String[] args) {
    if (args.length != 1 || !args[0].equals("link"))
      throw new IllegalArgumentException("Használat: central-identity link");
    var console = System.console();
    if (console == null)
      throw new IllegalStateException("Interaktív, helyi terminál szükséges.");
    String account = console.readLine("Ellenőrzött meglévő Otthontár UUID: ");
    String subject = console.readLine("Ellenőrzött Keycloak subject: ");
    if (!"LINK".equals(console.readLine("Az ellenőrzött párosítás mentéséhez írd be: LINK: ")))
      throw new IllegalArgumentException("Párosítás megszakítva.");
    try (var context =
        new SpringApplicationBuilder(DatabaseOnly.class)
            .web(WebApplicationType.NONE)
            .logStartupInfo(false)
            .run()) {
      context.getBean(CentralIdentityLinks.class).link(account, subject);
    } catch (org.springframework.dao.DataAccessException e) {
      throw new IllegalStateException(
          "A párosítás nem menthető. Ellenőrizd a meglévő hozzárendelést.");
    }
    System.out.println("A meglévő fiók központi hozzárendelése rögzítve.");
  }
}
