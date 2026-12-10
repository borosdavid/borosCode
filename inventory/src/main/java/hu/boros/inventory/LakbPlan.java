package hu.boros.inventory;

import java.util.*;
import java.util.regex.Pattern;
import tools.jackson.databind.JsonNode;

final class LakbPlan {
  static final int VERSION = 2;
  static final int MAX_BYTES = 1024 * 1024;
  private static final long LIMIT = 1_000_000;
  private static final Pattern IDENTIFIER = Pattern.compile("[A-Za-z0-9_-]{1,80}");

  private LakbPlan() {}

  record Point(long x, long y) {}

  static void check(JsonNode plan) {
    boolean extended = integer(plan.path("version"), 1, VERSION, "plan.version") == 2;
    if (extended) {
      object(
          plan,
          "plan",
          "version",
          "nodes",
          "walls",
          "openings",
          "variants",
          "fixed",
          "fixtures",
          "roomNames",
          "underlay");
    } else object(plan, "plan", "version", "nodes", "walls", "openings", "variants");
    var nodes = new HashMap<String, Point>();
    var nodeIds = new HashSet<String>();
    for (var node : list(plan, "nodes", 0, 600)) {
      object(node, "nodes", "id", "x", "y");
      nodes.put(unique(node, nodeIds, "nodes"), point(node, -LIMIT, "nodes"));
    }
    var lengths = new HashMap<String, Double>();
    var wallIds = new HashSet<String>();
    for (var wall : list(plan, "walls", 0, 300)) {
      object(wall, "walls", "id", "start", "end", "thickness");
      var id = unique(wall, wallIds, "walls");
      var a = nodes.get(id(wall.path("start"), "walls.start"));
      var b = nodes.get(id(wall.path("end"), "walls.end"));
      require(
          a != null && b != null && !a.equals(b), "walls." + id, "Érvényes végpontok szükségesek.");
      integer(wall.path("thickness"), 1, 5000, "walls." + id + ".thickness");
      lengths.put(id, Math.hypot(b.x - a.x, b.y - a.y));
    }
    if (extended) LakbPlanDetails.floor(plan, wallIds);
    var openingIds = new HashSet<String>();
    for (var opening : list(plan, "openings", 0, 600)) {
      if (extended)
        object(
            opening,
            "openings",
            "id",
            "wallId",
            "type",
            "width",
            "offset",
            "swing",
            "overhang",
            "hinge",
            "angle",
            "base",
            "motionSide",
            "travel");
      else
        object(opening, "openings", "id", "wallId", "type", "width", "offset", "swing", "overhang");
      var id = unique(opening, openingIds, "openings");
      var field = "openings." + id;
      var length = lengths.get(id(opening.path("wallId"), field + ".wallId"));
      require(length != null, field + ".wallId", "A megadott fal nem létezik.");
      long width = integer(opening.path("width"), 1, 3 * LIMIT, field + ".width");
      long offset = integer(opening.path("offset"), 0, 3 * LIMIT, field + ".offset");
      var type = opening.path("type").asText("");
      require(
          type.equals("door")
              || type.equals("window")
              || (extended && Set.of("passage", "sliding", "folding").contains(type)),
          field + ".type",
          "Ajtó vagy ablak szükséges.");
      if (type.equals("door")) {
        long swing = integer(opening.path("swing"), -1, 1, field + ".swing");
        require(swing != 0, field + ".swing", "Az irány -1 vagy 1.");
      } else require(!opening.has("swing"), field + ".swing", "Ablakhoz nem tartozik nyitásirány.");
      if (extended) LakbPlanDetails.opening(opening, type, field);
      boolean overhang = length + 1e-7 < offset + width;
      var flag = opening.path("overhang");
      require(
          overhang ? flag.isBoolean() && flag.asBoolean() : flag.isMissingNode(),
          field,
          "A falon túlnyúló nyílászárót javítandó elemként kell jelölni.");
    }
    var variantIds = new HashSet<String>();
    int items = 0, vertices = 0;
    for (var variant : list(plan, "variants", 1, 30)) {
      if (extended) {
        object(variant, "variants", "id", "name", "furniture", "strips", "measures");
        LakbPlanDetails.layout(variant);
      } else object(variant, "variants", "id", "name", "furniture");
      var field = "variants." + unique(variant, variantIds, "variants");
      name(variant.path("name"), field + ".name");
      var furnitureIds = new HashSet<String>();
      for (var item : list(variant, "furniture", 0, 200)) {
        if (extended)
          object(
              item,
              field + ".furniture",
              "id",
              "name",
              "points",
              "x",
              "y",
              "rotation",
              "height",
              "zones",
              "note",
              "url",
              "flipX",
              "flipY",
              "locked");
        else object(item, field + ".furniture", "id", "name", "points", "x", "y", "rotation");
        var key = field + ".furniture." + unique(item, furnitureIds, field + ".furniture");
        if (extended) LakbPlanDetails.furniture(item, key, true);
        name(item.path("name"), key + ".name");
        point(item, -LIMIT, key);
        var rotation = item.path("rotation");
        require(
            rotation.isNumber() && rotation.asDouble() >= 0 && rotation.asDouble() < 360,
            key + ".rotation",
            "0 és 360 fok közötti érték szükséges, 360 nélkül.");
        var points = new ArrayList<Point>();
        for (var vertex : list(item, "points", 3, 64)) {
          object(vertex, key + ".points", "x", "y");
          points.add(point(vertex, 0, key + ".points"));
        }
        vertices += points.size();
        require(++items <= 1200 && vertices <= 12000, key, "Túl sok bútor vagy kontúrpont.");
        require(simple(points), key + ".points", "Egyszerű, önmetszés nélküli sokszög szükséges.");
      }
    }
  }

  static String name(JsonNode value, String field) {
    require(
        value.isString() && !value.asText().isBlank() && value.asText().length() <= 80,
        field,
        "1–80 karakteres név szükséges.");
    return value.asText().strip();
  }

  static void object(JsonNode node, String field, String... allowed) {
    require(node.isObject(), field, "Objektum szükséges.");
    var keys = Set.of(allowed);
    for (var entry : node.properties()) {
      require(keys.contains(entry.getKey()), field + "." + entry.getKey(), "Ismeretlen mező.");
    }
  }

  static long integer(JsonNode value, long min, long max, String field) {
    require(
        value.isIntegralNumber()
            && value.canConvertToLong()
            && value.asLong() >= min
            && value.asLong() <= max,
        field,
        "Érvényes egész szám szükséges.");
    return value.asLong();
  }

  static JsonNode list(JsonNode node, String key, int min, int max) {
    var value = node.path(key);
    require(
        value.isArray() && value.size() >= min && value.size() <= max,
        key,
        min + "–" + max + " elemű lista szükséges.");
    return value;
  }

  static String unique(JsonNode object, Set<String> used, String field) {
    var id = id(object.path("id"), field + ".id");
    require(used.add(id), field + "." + id, "Ismétlődő azonosító.");
    return id;
  }

  static String id(JsonNode value, String field) {
    require(
        value.isString() && IDENTIFIER.matcher(value.asText()).matches(),
        field,
        "Érvényes azonosító szükséges.");
    return value.asText();
  }

  static Point point(JsonNode node, long min, String field) {
    return new Point(
        integer(node.path("x"), min, LIMIT, field + ".x"),
        integer(node.path("y"), min, LIMIT, field + ".y"));
  }

  static boolean simple(List<Point> points) {
    long area = 0;
    int n = points.size();
    for (int i = 0; i < n; i++) {
      var a = points.get(i);
      var b = points.get((i + 1) % n);
      var next = points.get((i + 2) % n);
      if (a.equals(b)
          || (cross(a, b, next) == 0
              && (b.x - a.x) * (next.x - b.x) + (b.y - a.y) * (next.y - b.y) < 0)) return false;
      area += a.x * b.y - b.x * a.y;
      for (int j = i + 2; j < n; j++) {
        if (i == 0 && j == n - 1) continue;
        if (intersects(a, b, points.get(j), points.get((j + 1) % n))) return false;
      }
    }
    return area != 0
        && points.stream().anyMatch(p -> p.x == 0)
        && points.stream().anyMatch(p -> p.y == 0);
  }

  private static long cross(Point a, Point b, Point c) {
    return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
  }

  private static boolean onSegment(Point a, Point b, Point c) {
    return Math.min(a.x, b.x) <= c.x
        && c.x <= Math.max(a.x, b.x)
        && Math.min(a.y, b.y) <= c.y
        && c.y <= Math.max(a.y, b.y);
  }

  private static boolean intersects(Point a, Point b, Point c, Point d) {
    long ac = cross(a, b, c), ad = cross(a, b, d), ca = cross(c, d, a), cb = cross(c, d, b);
    return (ac == 0 && onSegment(a, b, c))
        || (ad == 0 && onSegment(a, b, d))
        || (ca == 0 && onSegment(c, d, a))
        || (cb == 0 && onSegment(c, d, b))
        || (Long.signum(ac) * Long.signum(ad) < 0 && Long.signum(ca) * Long.signum(cb) < 0);
  }

  static void require(boolean valid, String field, String message) {
    if (!valid) throw new IllegalArgumentException(field + ": " + message);
  }
}
