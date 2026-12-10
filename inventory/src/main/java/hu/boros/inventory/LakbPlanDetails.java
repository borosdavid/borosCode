package hu.boros.inventory;

import static hu.boros.inventory.LakbPlan.*;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import tools.jackson.databind.JsonNode;

final class LakbPlanDetails {
  private static final long LIMIT = 1_000_000;

  private LakbPlanDetails() {}

  private static Iterable<JsonNode> entries(JsonNode node, String key, int max) {
    return node.has(key) ? list(node, key, 0, max) : List.of();
  }

  private static void choice(JsonNode node, String key, String... values) {
    require(
        node.path(key).isString() && Set.of(values).contains(node.path(key).asText()),
        key,
        "Ismeretlen érték.");
  }

  private static void sign(JsonNode node, String key) {
    require(integer(node.path(key), -1, 1, key) != 0, key, "Az irány -1 vagy 1.");
  }

  private static void number(JsonNode node, String key, double min, double max) {
    var value = node.path(key);
    require(
        value.isNumber() && value.asDouble() >= min && value.asDouble() <= max,
        key,
        "Érvénytelen szám.");
  }

  private static void flag(JsonNode node, String key) {
    require(node.path(key).isBoolean(), key, "Logikai érték szükséges.");
  }

  private static void box(JsonNode node, String field) {
    point(node, -LIMIT, field);
    integer(node.path("width"), 1, LIMIT, field + ".width");
    integer(node.path("depth"), 1, LIMIT, field + ".depth");
  }

  static void floor(JsonNode plan, Set<String> wallIds) {
    var ids = new HashSet<String>();
    for (var item : entries(plan, "fixed", 200)) {
      object(item, "fixed", "id", "type", "name", "x", "y", "width", "depth", "base", "shape");
      unique(item, ids, "fixed");
      choice(item, "type", "radiator", "column", "builtIn");
      name(item.path("name"), "fixed.name");
      box(item, "fixed");
      if (item.has("shape")) choice(item, "shape", "rectangle", "ellipse");
      if (item.has("base")) integer(item.path("base"), 0, LIMIT, "fixed.base");
    }
    ids.clear();
    for (var fixture : entries(plan, "fixtures", 400)) {
      object(fixture, "fixtures", "id", "type", "wallId", "offset", "side", "height");
      unique(fixture, ids, "fixtures");
      choice(fixture, "type", "outlet", "switch");
      require(
          wallIds.contains(id(fixture.path("wallId"), "fixtures.wallId")),
          "fixtures.wallId",
          "A hivatkozott fal nem létezik.");
      integer(fixture.path("offset"), 0, 3 * LIMIT, "fixtures.offset");
      sign(fixture, "side");
      if (fixture.has("height")) integer(fixture.path("height"), 0, LIMIT, "fixtures.height");
    }
    ids.clear();
    for (var room : entries(plan, "roomNames", 150)) {
      object(room, "roomNames", "id", "name", "x", "y");
      unique(room, ids, "roomNames");
      name(room.path("name"), "roomNames.name");
      point(room, -LIMIT, "roomNames");
    }
    if (!plan.has("underlay")) return;
    var image = plan.path("underlay");
    object(image, "underlay", "x", "y", "width", "depth", "image", "opacity", "locked");
    box(image, "underlay");
    flag(image, "locked");
    number(image, "opacity", 0, 1);
    var value = image.path("image").asText("");
    var prefix = "data:image/jpeg;base64,";
    require(
        value.startsWith(prefix)
            && value.length() <= 420000
            && value.substring(prefix.length()).matches("[A-Za-z0-9+/]+={0,2}"),
        "underlay.image",
        "Érvényes JPEG képalátét szükséges.");
  }

  static void opening(JsonNode opening, String type, String field) {
    if (opening.has("base")) integer(opening.path("base"), 0, LIMIT, field + ".base");
    if (type.equals("door")) {
      if (opening.has("hinge")) choice(opening, "hinge", "start", "end");
      if (opening.has("angle")) number(opening, "angle", 1, 180);
    } else
      require(
          !opening.has("hinge") && !opening.has("angle"), field, "Csak nyíló ajtónál adható meg.");
    if (type.equals("sliding") || type.equals("folding")) {
      sign(opening, "motionSide");
      integer(opening.path("travel"), 1, LIMIT, field + ".travel");
    } else
      require(
          !opening.has("motionSide") && !opening.has("travel"), field, "Érvénytelen mozgásadat.");
  }

  static void furniture(JsonNode item, String field, boolean placement) {
    if (item.has("height")) integer(item.path("height"), 1, LIMIT, field + ".height");
    for (String key : List.of("note", "url")) {
      if (item.has(key)) {
        var value = item.path(key);
        require(
            value.isString() && !value.asText().isBlank() && value.asText().length() <= 500,
            field + "." + key,
            "1–500 karakter szükséges.");
        if (key.equals("url"))
          require(
              value.asText().matches("(?i)https?://[^\\s]+"),
              field + ".url",
              "HTTP vagy HTTPS terméklink szükséges.");
      }
    }
    for (var zone : entries(item, "zones", 24)) {
      object(zone, "zones", "name", "x", "y", "width", "depth");
      name(zone.path("name"), "zones.name");
      box(zone, "zones");
    }
    if (placement)
      for (String key : List.of("flipX", "flipY", "locked")) {
        if (item.has(key)) flag(item, key);
      }
  }

  static void template(JsonNode item) {
    object(item, "template", "name", "points", "height", "zones", "note", "url");
    name(item.path("name"), "template.name");
    furniture(item, "template", false);
    var points = new ArrayList<Point>();
    for (var vertex : list(item, "points", 3, 64)) {
      object(vertex, "template.points", "x", "y");
      points.add(point(vertex, 0, "template.points"));
    }
    require(simple(points), "template.points", "Érvényes, normalizált kontúr szükséges.");
  }

  private static void endpoint(JsonNode node) {
    choice(node, "kind", "point", "wall", "furniture");
    point(node, -LIMIT, "measures.endpoint");
    switch (node.path("kind").asText()) {
      case "wall" -> {
        object(node, "wall endpoint", "kind", "target", "x", "y", "t", "side");
        id(node.path("target"), "target");
        number(node, "t", 0, 1);
        sign(node, "side");
      }
      case "furniture" -> {
        object(node, "furniture endpoint", "kind", "target", "x", "y", "u", "v");
        id(node.path("target"), "target");
        number(node, "u", 0, 1);
        number(node, "v", 0, 1);
      }
      default -> object(node, "fixed endpoint", "kind", "x", "y");
    }
  }

  static void layout(JsonNode layout) {
    var ids = new HashSet<String>();
    for (var strip : entries(layout, "strips", 150)) {
      object(strip, "strips", "id", "name", "x", "y", "width", "depth");
      unique(strip, ids, "strips");
      name(strip.path("name"), "strips.name");
      box(strip, "strips");
    }
    ids.clear();
    for (var measure : entries(layout, "measures", 150)) {
      object(measure, "measures", "id", "a", "b", "hidden");
      unique(measure, ids, "measures");
      flag(measure, "hidden");
      endpoint(measure.path("a"));
      endpoint(measure.path("b"));
    }
  }
}
