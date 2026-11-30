package hu.boros.inventory;

import java.util.List;
import java.util.UUID;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.dao.OptimisticLockingFailureException;
import org.springframework.http.HttpStatus;
import org.springframework.http.ProblemDetail;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/move-plans")
class MovePlanWeb {
  private final MovePlans plans;

  MovePlanWeb(MovePlans plans) {
    this.plans = plans;
  }

  @GetMapping
  List<MovePlans.Summary> list() {
    return plans.list();
  }

  @GetMapping("/sale-items")
  List<String> saleItems() {
    return plans.saleItems();
  }

  @GetMapping("/{id}")
  MovePlans.Plan get(@PathVariable UUID id) {
    return plans.get(id);
  }

  @PostMapping
  MovePlans.Plan create(@RequestBody MovePlans.Create input) {
    return plans.create(input);
  }

  @PostMapping("/{id}/items")
  MovePlans.Plan add(@PathVariable UUID id, @RequestBody MovePlans.Add input) {
    return plans.add(id, input);
  }

  @PutMapping("/{id}/schedule")
  MovePlans.Plan schedule(@PathVariable UUID id, @RequestBody MovePlans.Schedule input) {
    return plans.schedule(id, input);
  }

  @PostMapping("/{id}/start")
  MovePlans.Plan start(@PathVariable UUID id, @RequestBody MovePlans.Revision input) {
    return plans.start(id, input);
  }

  @PostMapping("/{id}/items/{item}/execute")
  MovePlans.Plan execute(
      @PathVariable UUID id, @PathVariable UUID item, @RequestBody MovePlans.Execute input) {
    return plans.execute(id, item, input);
  }

  @PostMapping("/{id}/finish")
  MovePlans.Plan finish(@PathVariable UUID id, @RequestBody MovePlans.Revision input) {
    return plans.finish(id, input);
  }

  @ExceptionHandler({
    OptimisticLockingFailureException.class,
    DataIntegrityViolationException.class
  })
  ProblemDetail conflict() {
    return ProblemDetail.forStatusAndDetail(
        HttpStatus.CONFLICT, "A költözési terv vagy egy hivatkozott adat időközben megváltozott.");
  }
}
