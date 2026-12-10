package hu.boros.inventory;

import static org.springframework.http.HttpStatus.*;

import jakarta.servlet.http.HttpServletRequest;
import java.io.IOException;
import java.util.List;
import java.util.regex.Pattern;
import org.springframework.http.MediaType;
import org.springframework.http.ProblemDetail;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.DeserializationFeature;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

@RestController
@RequestMapping("/api/lakberendezo/projects")
class LakbProjectWeb {
  private static final Pattern UUID =
      Pattern.compile("[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}");
  private final LakbProjects projects;
  private final ObjectMapper json;

  LakbProjectWeb(LakbProjects projects, ObjectMapper json) {
    this.projects = projects;
    this.json = json;
  }

  @GetMapping
  List<LakbProjects.Summary> list(
      @AuthenticationPrincipal AccountSecurity.LoginUser user, HttpServletRequest request) {
    return projects.list(owner(user, request));
  }

  @GetMapping("/{id}")
  LakbProjects.Project get(
      @AuthenticationPrincipal AccountSecurity.LoginUser user,
      @PathVariable String id,
      HttpServletRequest request) {
    return projects.get(owner(user, request), projectId(id));
  }

  @ResponseStatus(CREATED)
  @PostMapping(consumes = MediaType.APPLICATION_JSON_VALUE)
  LakbProjects.Project create(
      @AuthenticationPrincipal AccountSecurity.LoginUser user, HttpServletRequest request)
      throws IOException {
    var owner = owner(user, request);
    var body = read(request);
    LakbPlan.object(body, "JSON", "creationId", "name", "plan", "requestId");
    return projects.create(owner, uuid(body.path("creationId"), "creationId"), save(body, 0));
  }

  @PutMapping(path = "/{id}", consumes = MediaType.APPLICATION_JSON_VALUE)
  LakbProjects.Project update(
      @AuthenticationPrincipal AccountSecurity.LoginUser user,
      @PathVariable String id,
      HttpServletRequest request)
      throws IOException {
    var owner = owner(user, request);
    var key = projectId(id);
    var body = read(request);
    LakbPlan.object(body, "JSON", "name", "plan", "requestId", "expectedRevision");
    long revision =
        LakbPlan.integer(
            body.path("expectedRevision"), 1, 9_007_199_254_740_990L, "expectedRevision");
    return projects.update(owner, key, save(body, revision));
  }

  @GetMapping("/templates")
  List<LakbProjects.Template> templates(
      @AuthenticationPrincipal AccountSecurity.LoginUser user, HttpServletRequest request) {
    return projects.templates(owner(user, request));
  }

  @PutMapping(path = "/templates/{id}", consumes = MediaType.APPLICATION_JSON_VALUE)
  LakbProjects.Template saveTemplate(
      @AuthenticationPrincipal AccountSecurity.LoginUser user,
      @PathVariable String id,
      HttpServletRequest request)
      throws IOException {
    var owner = owner(user, request);
    var shape = read(request);
    LakbPlanDetails.template(shape);
    return projects.saveTemplate(owner, projectId(id), shape);
  }

  @DeleteMapping("/templates/{id}")
  @ResponseStatus(NO_CONTENT)
  void deleteTemplate(
      @AuthenticationPrincipal AccountSecurity.LoginUser user,
      @PathVariable String id,
      HttpServletRequest request) {
    projects.deleteTemplate(owner(user, request), projectId(id));
  }

  private JsonNode read(HttpServletRequest request) throws IOException {
    var bytes = request.getInputStream().readNBytes(LakbPlan.MAX_BYTES + 1);
    if (bytes.length > LakbPlan.MAX_BYTES)
      throw new ResponseStatusException(CONTENT_TOO_LARGE, "A mentés legfeljebb 1 MiB lehet.");
    try {
      return json.reader()
          .with(
              DeserializationFeature.FAIL_ON_TRAILING_TOKENS,
              DeserializationFeature.FAIL_ON_READING_DUP_TREE_KEY)
          .readTree(bytes);
    } catch (JacksonException invalid) {
      throw new ResponseStatusException(BAD_REQUEST, "Érvénytelen JSON-dokumentum.");
    }
  }

  private static LakbProjects.Save save(JsonNode body, long revision) {
    var name = LakbPlan.name(body.path("name"), "name");
    var requestId = uuid(body.path("requestId"), "requestId");
    var plan = body.path("plan");
    LakbPlan.check(plan);
    return new LakbProjects.Save(name, requestId, revision, plan);
  }

  private static String owner(AccountSecurity.LoginUser user, HttpServletRequest request) {
    if (user == null) throw new ResponseStatusException(UNAUTHORIZED, "Bejelentkezés szükséges.");
    String expected = request.getHeader("X-Otthontar-User");
    if (expected != null && !expected.equals(user.id))
      throw new ResponseStatusException(FORBIDDEN, "A fiók megváltozott.");
    return user.id;
  }

  private static String uuid(JsonNode node, String field) {
    LakbPlan.require(
        node.isString() && UUID.matcher(node.asText()).matches(),
        field,
        "Érvényes UUID szükséges.");
    return node.asText();
  }

  private static String projectId(String id) {
    if (!UUID.matcher(id).matches())
      throw new ResponseStatusException(NOT_FOUND, "A projekt nem található.");
    return id;
  }

  @ExceptionHandler(IllegalArgumentException.class)
  ProblemDetail invalid(IllegalArgumentException error) {
    return ProblemDetail.forStatusAndDetail(UNPROCESSABLE_CONTENT, error.getMessage());
  }

  @ExceptionHandler(ResponseStatusException.class)
  ProblemDetail problem(ResponseStatusException error) {
    return error.getBody();
  }
}
