package hu.boros.inventory;

import static org.junit.jupiter.api.Assertions.*;

import com.sun.net.httpserver.HttpServer;
import jakarta.persistence.EntityManagerFactory;
import java.io.*;
import java.math.BigDecimal;
import java.net.*;
import java.net.http.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.sql.*;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.function.Supplier;
import org.flywaydb.core.Flyway;
import org.hibernate.SessionFactory;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.boot.builder.SpringApplicationBuilder;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.ConfigurableApplicationContext;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Primary;
import org.springframework.orm.jpa.EntityManagerFactoryUtils;
import org.springframework.scheduling.annotation.ScheduledAnnotationBeanPostProcessor;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.multipart.MultipartFile;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

class PersistenceIT {
  @TempDir static Path photoRoot;

  static final HttpClient http =
      HttpClient.newBuilder()
          .cookieHandler(new CookieManager(null, CookiePolicy.ACCEPT_ALL))
          .connectTimeout(Duration.ofSeconds(3))
          .build();
  static final AtomicInteger imagingStatus = new AtomicInteger(200);
  static final AtomicInteger imagingCalls = new AtomicInteger();
  static final String legacyPlace = UUID.randomUUID().toString();
  static final List<String> legacyIds = new ArrayList<>();
  static final byte[] jpeg = Base64.getDecoder().decode("/9j/2Q==");
  static HttpServer imaging;
  static ConfigurableApplicationContext context;
  static ObjectMapper json;
  static String origin;
  static String csrfHeader;
  static String csrfToken;
  static String accountId;
  static final String accountPassword = UUID.randomUUID().toString();
  static String databaseUrl;
  static String databaseUser;
  static String databasePassword;
  static Map<String, String> originalSchema;
  static List<Map<String, Object>> legacyList;
  static Map<String, Map<String, Object>> legacyDetails;

  @TestConfiguration(proxyBeanMethods = false)
  static class FixedCalendarClock {
    @Bean
    @Primary
    Clock fixtureClock() {
      return Clock.fixed(Instant.parse("2026-11-28T23:30:00Z"), ZoneOffset.UTC);
    }
  }

  @BeforeAll
  static void start() throws Exception {
    databaseUrl = System.getProperty("test.db.url", "");
    assertTrue(
        databaseUrl.matches(
            "jdbc:mysql://127\\.0\\.0\\.1:[0-9]+/inventory_jpa_test(?:_[a-zA-Z0-9]+)?(?:\\?.*)?"),
        "Kizárólag a külön inventory_jpa_test séma használható, explicit test.db.url paraméterrel.");
    databaseUser = System.getProperty("test.db.user", "root");
    databasePassword = Objects.toString(System.getenv("OTTHONTAR_TEST_DB_PASSWORD"), "");
    Flyway.configure()
        .dataSource(databaseUrl, databaseUser, databasePassword)
        .target("2")
        .load()
        .migrate();
    try (var connection = connection();
        var sql = connection.createStatement()) {
      try (var result = sql.executeQuery("select count(*) from item")) {
        assertTrue(result.next());
        assertEquals(0, result.getInt(1), "Friss, üres tesztadatbázis szükséges.");
      }
      sql.executeUpdate("insert into location values ('" + legacyPlace + "','Régi helyszín')");
      for (int index = 0; index < 4; index++) {
        String id = UUID.randomUUID().toString();
        legacyIds.add(id);
        String status = index == 0 ? "SOLD" : index == 1 ? "KEEP" : "WAIT";
        sql.executeUpdate(
            "insert into item(id,version,name,description,location_id,status,actual,sold_date,trashed,action_id) values ('"
                + id
                + "',7,'Régi "
                + index
                + "','Ékezetes leírás','"
                + legacyPlace
                + "','"
                + status
                + "',999999999999.99,'2026-11-13',"
                + (index == 3 ? 1 : 0)
                + ",'"
                + (status.equals("KEEP") ? "KEEP" : "SALE")
                + "')");
      }
      String firstPhoto = UUID.randomUUID().toString();
      String secondPhoto = UUID.randomUUID().toString();
      sql.executeUpdate(
          "insert into photo values ('"
              + secondPhoto
              + "','"
              + legacyIds.getFirst()
              + "','második.jpg',1),('"
              + firstPhoto
              + "','"
              + legacyIds.getFirst()
              + "','első.jpg',0)");
      sql.executeUpdate(
          "update item set cover='" + firstPhoto + "' where id='" + legacyIds.getFirst() + "'");
    }
    Flyway.configure()
        .dataSource(databaseUrl, databaseUser, databasePassword)
        .target("5")
        .load()
        .migrate();
    originalSchema = schema();
    legacyList =
        rows(
            "select i.*,l.name as place from item i join location l on i.location_id=l.id where trashed=0 order by (status='SOLD'),i.name,i.id");
    legacyDetails = new HashMap<>();
    for (String id : legacyIds) {
      var item = rows("select * from item where id='" + id + "'").getFirst();
      item.put(
          "photos",
          rows("select id,filename from photo where item_id='" + id + "' order by position_no"));
      legacyDetails.put(id, item);
    }
    imaging = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
    imaging.createContext(
        "/thumbnail",
        exchange -> {
          imagingCalls.incrementAndGet();
          exchange.getRequestBody().readAllBytes();
          exchange.getResponseHeaders().set("Content-Type", "image/jpeg");
          exchange.sendResponseHeaders(imagingStatus.get(), jpeg.length);
          exchange.getResponseBody().write(jpeg);
          exchange.close();
        });
    imaging.start();
    startApplication();
  }

  static void startApplication() {
    context =
        new SpringApplicationBuilder(Inventory.class, FixedCalendarClock.class)
            .run(
                "--server.port=0",
                "--server.address=127.0.0.1",
                "--server.servlet.session.cookie.secure=false",
                "--spring.datasource.url=" + databaseUrl,
                "--spring.datasource.username=" + databaseUser,
                "--spring.datasource.password=" + databasePassword,
                "--spring.jpa.hibernate.ddl-auto=validate",
                "--spring.jpa.open-in-view=false",
                "--spring.jpa.properties.hibernate.generate_statistics=true",
                "--logging.level.root=WARN",
                "--logging.level.org.hibernate.engine.internal.StatisticalLoggingSessionEventListener=OFF",
                "--app.photos=" + photoRoot,
                "--app.imaging=http://127.0.0.1:" + imaging.getAddress().getPort());
    context.getBean(ScheduledAnnotationBeanPostProcessor.class).destroy();
    json = context.getBean(ObjectMapper.class);
    origin = "http://127.0.0.1:" + context.getEnvironment().getProperty("local.server.port");
    try {
      var accounts = context.getBean(AccountRepository.class);
      if (accounts.findByUsername("persistence-test").isEmpty())
        accounts.saveAndFlush(
            new AccountEntity(
                "persistence-test",
                context
                    .getBean(org.springframework.security.crypto.password.PasswordEncoder.class)
                    .encode(accountPassword)));
      var token =
          json.readTree(
              http.send(
                      HttpRequest.newBuilder(URI.create(origin + "/auth/csrf")).GET().build(),
                      HttpResponse.BodyHandlers.ofByteArray())
                  .body());
      var login =
          http.send(
              HttpRequest.newBuilder(URI.create(origin + "/login"))
                  .header("Accept", "application/json")
                  .header("Content-Type", "application/x-www-form-urlencoded")
                  .header(token.get("headerName").asText(), token.get("token").asText())
                  .POST(
                      HttpRequest.BodyPublishers.ofString(
                          "username=persistence-test&password=" + accountPassword))
                  .build(),
              HttpResponse.BodyHandlers.ofByteArray());
      assertStatus(204, login);
      var session = get("/api/session");
      csrfHeader = session.get("headerName").asText();
      csrfToken = session.get("token").asText();
      accountId = session.get("id").asText();
    } catch (Exception ex) {
      throw new IllegalStateException("Test account login failed", ex);
    }
  }

  @BeforeEach
  void resetImaging() {
    imagingStatus.set(200);
  }

  @AfterAll
  static void stop() {
    if (context != null) context.close();
    if (imaging != null) imaging.stop(0);
  }

  @Test
  void centralMappingPreservesAccountAndRejectsDuplicateOrDisabled() {
    var repository = context.getBean(AccountRepository.class);
    var links = context.getBean(CentralIdentityLinks.class);
    var first = repository.saveAndFlush(new AccountEntity("central-test-first", "fixture"));
    var second = repository.saveAndFlush(new AccountEntity("central-test-second", "fixture"));
    String subject = UUID.randomUUID().toString();
    links.link(first.id, subject);
    assertEquals(first.id, links.resolve(CentralIdentityLinks.ISSUER, subject).orElseThrow().id);
    assertTrue(links.resolve("https://other.invalid/realms/boroscode", subject).isEmpty());
    assertTrue(links.resolve(CentralIdentityLinks.ISSUER, first.username).isEmpty());
    assertThrows(
        org.springframework.dao.DataIntegrityViolationException.class,
        () -> links.link(second.id, subject));
    assertThrows(
        org.springframework.dao.DataIntegrityViolationException.class,
        () -> links.link(first.id, UUID.randomUUID().toString()));
    assertEquals(first.id, links.resolve(CentralIdentityLinks.ISSUER, subject).orElseThrow().id);
    var current = repository.findById(first.id).orElseThrow();
    current.enabled = false;
    repository.saveAndFlush(current);
    assertTrue(links.resolve(CentralIdentityLinks.ISSUER, subject).isEmpty());
    assertThrows(IllegalArgumentException.class, () -> links.link(first.id, subject));
  }

  @Test
  void preservesLegacyRowsJsonContractsOrderingAndSchema() throws Exception {
    assertEquals(originalSchema, schema());
    var listed = get("/api/items?trash=false");
    var oldRows = new ArrayList<JsonNode>();
    for (var row : listed) if (legacyIds.contains(row.get("id").asText())) oldRows.add(row);
    assertEquals(json.readTree(json.writeValueAsBytes(legacyList)), json.valueToTree(oldRows));
    for (String id : legacyIds) {
      assertEquals(
          json.readTree(json.writeValueAsBytes(legacyDetails.get(id))), get("/api/items/" + id));
    }
    var trash = get("/api/items?trash=true");
    assertTrue(containsId(trash, legacyIds.getLast()));
    assertFalse(containsId(listed, legacyIds.getLast()));
    assertEquals("UP", get("/actuator/health").get("status").asText());
    assertEquals(200, request("GET", "/leltar", null).statusCode());
    assertEquals(404, request("GET", "/api/items/" + UUID.randomUUID(), null).statusCode());
  }

  @Test
  void keepsPlaceAndActionValidationConflictsAndOrdering() throws Exception {
    String name = "Hely " + UUID.randomUUID();
    assertStatus(200, post("/api/places", Map.of("name", "  " + name + "  ")));
    assertStatus(409, post("/api/places", Map.of("name", name)));
    assertStatus(409, post("/api/places", Map.of("id", UUID.randomUUID(), "name", name + " új")));
    assertStatus(422, post("/api/places", Map.of("name", " ")));
    assertStatus(200, post("/api/places", Map.of("id", placeId(name), "name", name)));
    String actionName = "Művelet " + UUID.randomUUID();
    assertStatus(
        200, post("/api/actions", Map.of("name", actionName, "kind", "CUSTOM", "active", false)));
    var custom = actionNamed(actionName);
    assertTrue(custom.get("active").asBoolean());
    assertStatus(400, post("/api/actions", Map.of("name", actionName, "kind", "MOVE")));
    assertStatus(
        409, post("/api/actions", Map.of("name", actionName, "kind", "MOVE", "active", true)));
    assertStatus(
        422, post("/api/actions", Map.of("name", "Hibás", "kind", "SALE", "active", true)));
    assertStatus(
        409, post("/api/actions", Map.of("id", "missing", "name", "Hiányzik", "active", true)));
    assertStatus(
        200,
        post(
            "/api/actions",
            Map.of(
                "id",
                custom.get("id").asText(),
                "name",
                actionName,
                "kind",
                "SALE",
                "active",
                true)));
    assertEquals("CUSTOM", actionNamed(actionName).get("kind").asText());
    var actions = get("/api/actions");
    assertEquals(
        json.readTree(
            json.writeValueAsBytes(
                rows(
                    "select * from item_action order by FIELD(kind,'KEEP','SALE','MOVE','CUSTOM'),name"))),
        actions);
  }

  @Test
  void preservesInitialVersionDuplicateIdAndForeignKeyConflicts() throws Exception {
    var draft = draft();
    var created = saved(draft);
    assertEquals(1, created.get("version").asLong());
    assertStatus(409, save(draft));
    assertEquals(1, get("/api/items/" + draft.get("id")).get("version").asLong());
    draft.put("version", 1);
    assertEquals(2, saved(draft).get("version").asLong());
    assertStatus(409, save(draft));
    draft.put("id", UUID.randomUUID().toString());
    draft.put("version", 0);
    draft.put("location", UUID.randomUUID().toString());
    assertStatus(409, save(draft));
    assertStatus(404, request("GET", "/api/items/" + draft.get("id"), null));
    draft.put("location", legacyPlace);
    draft.put("actionId", "missing");
    assertStatus(422, save(draft));
    draft.put("actionId", "MOVE");
    draft.put("destination", UUID.randomUUID().toString());
    assertStatus(409, save(draft));
  }

  @Test
  void preservesInactiveActionsAndMoveRules() throws Exception {
    String actionName = "Költözés " + UUID.randomUUID();
    assertStatus(
        200, post("/api/actions", Map.of("name", actionName, "kind", "MOVE", "active", true)));
    String action = actionNamed(actionName).get("id").asText();
    String destination = createPlace();
    var draft = draft();
    draft.put("actionId", action);
    draft.put("destination", legacyPlace);
    assertStatus(422, save(draft));
    draft.put("destination", destination);
    assertEquals(1, saved(draft).get("version").asLong());
    assertStatus(
        200, post("/api/actions", Map.of("id", action, "name", actionName, "active", false)));
    draft.put("version", 1);
    assertEquals(2, saved(draft).get("version").asLong());
    var other = new LinkedHashMap<>(draft);
    other.put("id", UUID.randomUUID().toString());
    other.put("version", 0);
    assertStatus(422, save(other));
    String id = draft.get("id").toString();
    assertStatus(200, post("/api/items/" + id + "/move?version=2", null));
    var moved = get("/api/items/" + id);
    assertEquals(destination, moved.get("location_id").asText());
    assertTrue(moved.get("destination_id").isNull());
    assertTrue(moved.get("action_id").isNull());
    assertEquals(3, moved.get("version").asLong());
    assertStatus(409, post("/api/items/" + id + "/move?version=3", null));
    draft.put("id", UUID.randomUUID().toString());
    draft.put("version", 0);
    draft.put("actionId", "SALE");
    assertStatus(422, save(draft));
  }

  @Test
  void preservesSaleTrashRestoreAndPurgePreconditions() throws Exception {
    var draft = draft();
    String id = draft.get("id").toString();
    saved(draft);
    assertStatus(
        409,
        post(
            "/api/items/" + id + "/sold",
            Map.of("version", 1, "actual", 12, "soldDate", "2026-11-13")));
    draft.put("version", 1);
    draft.put("actionId", "SALE");
    draft.put("status", "WAIT");
    saved(draft);
    assertStatus(
        422,
        post(
            "/api/items/" + id + "/sold",
            Map.of("version", 2, "actual", -1, "soldDate", "2026-11-13")));
    assertStatus(422, post("/api/items/" + id + "/sold", Map.of("version", 2, "actual", 12)));
    assertStatus(
        200,
        post(
            "/api/items/" + id + "/sold",
            Map.of("version", 2, "actual", 12.34, "soldDate", "2026-11-13")));
    var sold = get("/api/items/" + id);
    assertEquals("SOLD", sold.get("status").asText());
    assertEquals("2026-11-13", sold.get("sold_date").asText());
    assertEquals(new BigDecimal("12.34"), sold.get("actual").decimalValue());
    assertStatus(
        409,
        post(
            "/api/items/" + id + "/sold",
            Map.of("version", 3, "actual", 12, "soldDate", "2026-11-13")));
    assertStatus(409, post("/api/items/" + id + "/restore?version=3", null));
    assertStatus(409, post("/api/items/" + id + "/purge?version=3", null));
    assertStatus(422, post("/api/items/" + id + "/unknown?version=3", null));
    assertStatus(200, post("/api/items/" + id + "/trash?version=3", null));
    assertFalse(containsId(get("/api/items"), id));
    assertTrue(containsId(get("/api/items?trash=true"), id));
    draft.put("version", 4);
    assertStatus(409, save(draft));
    assertStatus(409, post("/api/items/" + id + "/trash?version=4", null));
    assertStatus(200, post("/api/items/" + id + "/restore?version=4", null));
    assertStatus(200, post("/api/items/" + id + "/trash?version=5", null));
    assertStatus(200, post("/api/items/" + id + "/purge?version=6", null));
    assertStatus(404, request("GET", "/api/items/" + id, null));
  }

  @Test
  void storesOriginalsOrderedPhotosAndCoverWithoutExtraVersionIncrements() throws Exception {
    var draft = draft();
    draft.put("cover", "new:1");
    var created = saved(draft, upload("egy.jpg"), upload("kettő.jpeg"));
    String id = draft.get("id").toString();
    assertEquals(1, created.get("version").asLong());
    assertEquals(2, created.get("photos").size());
    assertEquals("egy.jpg", created.get("photos").get(0).get("filename").asText());
    String cover = created.get("photos").get(1).get("id").asText();
    assertEquals(cover, created.get("cover").asText());
    for (String size : List.of("original", "small")) {
      var response = request("GET", "/api/photos/" + cover + "/" + size, null);
      assertStatus(200, response);
      assertArrayEquals(jpeg, response.body());
      assertEquals("image/jpeg", response.headers().firstValue("Content-Type").orElseThrow());
    }
    assertStatus(404, request("GET", "/api/photos/" + cover + "/large", null));
    draft.put("version", 1);
    draft.put("cover", created.get("photos").get(0).get("id").asText());
    var updated = saved(draft, upload("három.jpg"));
    assertEquals(2, updated.get("version").asLong());
    assertEquals(3, updated.get("photos").size());
    assertEquals(draft.get("cover"), updated.get("cover").asText());
    int calls = imagingCalls.get();
    assertStatus(409, save(draft, upload("stale.jpg")));
    assertEquals(calls, imagingCalls.get());
    assertEquals(3, get("/api/items/" + id).get("photos").size());
    String orphan = UUID.randomUUID().toString();
    Files.write(photoRoot.resolve(orphan + ".jpg"), jpeg);
    assertStatus(404, request("GET", "/api/photos/" + orphan + "/original", null));
    Files.delete(photoRoot.resolve(cover + ".small.jpg"));
    assertStatus(404, request("GET", "/api/photos/" + cover + "/small", null));
  }

  @Test
  void downloadsThePrivateOriginalWithTheNumberedUtf8AttachmentName() throws Exception {
    var item = saved(draft(), upload("árvíz.jpg"), upload("árvíz.jpg"));
    String id = item.get("photos").get(1).get("id").asText();
    String route = "/api/photos/" + id + "/original";
    var original = request("GET", route, null);
    assertStatus(200, original);
    assertTrue(original.headers().firstValue("Content-Disposition").isEmpty());
    var attachment = request("GET", route + "?download=true&sequence=3", null);
    assertStatus(200, attachment);
    assertArrayEquals(Files.readAllBytes(photoRoot.resolve(id + ".jpg")), attachment.body());
    var disposition =
        org.springframework.http.ContentDisposition.parse(
            attachment.headers().firstValue("Content-Disposition").orElseThrow());
    assertTrue(disposition.isAttachment());
    assertEquals("árvíz (3).jpg", disposition.getFilename());
    assertEquals("no-store", attachment.headers().firstValue("Cache-Control").orElseThrow());
    assertEquals("_CON.jpg", Photos.downloadName("CON.jpg", 1));
    assertEquals("út_vonal (2).jpg", Photos.downloadName("út/vonal.jpg", 2));
    assertStatus(
        401,
        HttpClient.newHttpClient()
            .send(
                HttpRequest.newBuilder(URI.create(origin + route + "?download=true")).GET().build(),
                HttpResponse.BodyHandlers.ofByteArray()));
    Files.delete(photoRoot.resolve(id + ".jpg"));
    assertStatus(404, request("GET", route + "?download=true", null));
  }

  @Test
  void rollsBackMetadataPhotosAndVersionAfterImagingOrCoverFailures() throws Exception {
    var draft = draft();
    saved(draft);
    String id = draft.get("id").toString();
    draft.put("version", 1);
    draft.put("name", "Nem menthető");
    long before = fileCount();
    draft.put("cover", UUID.randomUUID().toString());
    assertStatus(422, save(draft, upload("visszagörgetés.jpg")));
    assertEquals(before, fileCount());
    draft.remove("cover");
    imagingStatus.set(422);
    assertStatus(422, save(draft, upload("hibás.jpg")));
    imagingStatus.set(500);
    assertStatus(503, save(draft, upload("nem-elérhető.jpg")));
    assertEquals(before, fileCount());
    var unchanged = get("/api/items/" + id);
    assertEquals(1, unchanged.get("version").asLong());
    assertNotEquals("Nem menthető", unchanged.get("name").asText());
    assertTrue(unchanged.get("photos").isEmpty());
    imagingStatus.set(200);
    assertStatus(422, save(draft, upload("hibás.png")));
    assertEquals(2, saved(draft).get("version").asLong());
  }

  @Test
  void sqlFlushFailureCompensatesAlreadyWrittenFiles() throws Exception {
    var ledger = context.getBean(Ledger.class);
    var photos = context.getBean(Photos.class);
    long before = fileCount();
    assertThrows(
        RuntimeException.class,
        () ->
            transaction()
                .executeWithoutResult(
                    status -> {
                      String photo = photos.store(upload("sql-hiba.jpg"));
                      ledger.entities.persist(
                          new PhotoEntity(photo, UUID.randomUUID().toString(), "sql-hiba.jpg", 0));
                      ledger.photoRecords.flush();
                    }));
    assertEquals(before, fileCount());
  }

  @Test
  void purgeQueueSurvivesFileFailureAndApplicationRestart() throws Exception {
    var draft = draft();
    var item = saved(draft, upload("törlendő.jpg"));
    String id = draft.get("id").toString();
    String photo = item.get("cover").asText();
    Path blocked = photoRoot.resolve(photo + ".jpg");
    Files.delete(blocked);
    Files.createDirectory(blocked);
    Files.writeString(blocked.resolve("akadály"), "retry");
    assertStatus(200, post("/api/items/" + id + "/trash?version=1", null));
    assertStatus(200, post("/api/items/" + id + "/purge?version=2", null));
    assertTrue(context.getBean(FileCleanupRepository.class).existsById(photo));
    assertFalse(context.getBean(PhotoRepository.class).existsById(photo));
    context.close();
    startApplication();
    assertTrue(context.getBean(FileCleanupRepository.class).existsById(photo));
    assertStatus(404, request("GET", "/api/items/" + id, null));
    Files.delete(blocked.resolve("akadály"));
    Files.delete(blocked);
    context.getBean(Photos.class).cleanup();
    assertFalse(context.getBean(FileCleanupRepository.class).existsById(photo));
    assertFalse(Files.exists(photoRoot.resolve(photo + ".small.jpg")));
  }

  @Test
  void failedRollbackRemovalIsDurablyQueuedInAnotherTransaction() throws Exception {
    var photos = context.getBean(Photos.class);
    String[] photoId = new String[1];
    assertThrows(
        IllegalStateException.class,
        () ->
            transaction()
                .executeWithoutResult(
                    status -> {
                      try {
                        photoId[0] = photos.store(upload("rollback.jpg"));
                        Path original = photos.path(photoId[0], false);
                        Files.delete(original);
                        Files.createDirectory(original);
                        Files.writeString(original.resolve("akadály"), "retry");
                      } catch (IOException exception) {
                        throw new UncheckedIOException(exception);
                      }
                      throw new IllegalStateException("Kikényszerített rollback");
                    }));
    assertTrue(context.getBean(FileCleanupRepository.class).existsById(photoId[0]));
    Path original = photos.path(photoId[0], false);
    Files.delete(original.resolve("akadály"));
    Files.delete(original);
    photos.cleanup();
    assertFalse(context.getBean(FileCleanupRepository.class).existsById(photoId[0]));
    assertFalse(Files.exists(photos.path(photoId[0], true)));
  }

  @Test
  void concurrentSavesWithSameVersionHaveExactlyOneWinner() throws Exception {
    var draft = draft();
    saved(draft);
    draft.put("version", 1);
    race(() -> saveUnchecked(draft), () -> saveUnchecked(draft));
    assertEquals(2, get("/api/items/" + draft.get("id")).get("version").asLong());
  }

  @Test
  void savesMoreThanOneHundredMegabytesInSeparateRequestsAndCommitsPhotosOnce() throws Exception {
    var draft = draft();
    var largeJpeg = Arrays.copyOf(jpeg, 35_000_000);
    var first = UUID.randomUUID().toString();
    var second = UUID.randomUUID().toString();
    var third = UUID.randomUUID().toString();
    String operation = UUID.randomUUID().toString();
    int before = imagingCalls.get();
    assertStatus(204, stage(first, "elso.jpg", largeJpeg));
    assertStatus(204, stage(first, "elso.jpg", largeJpeg));
    assertStatus(409, stage(first, "masik.jpg", jpeg));
    assertStatus(204, stage(second, "masodik.jpg", largeJpeg));
    assertStatus(204, stage(third, "harmadik.jpg", largeJpeg));
    assertEquals(before + 3, imagingCalls.get());
    var uploads = List.of(first, second, third);
    String firstPhoto =
        rows("select photo_id from pending_photo_upload where upload_id='" + first + "'")
            .getFirst()
            .get("photo_id")
            .toString();
    assertStatus(404, request("GET", "/api/photos/" + firstPhoto + "/original", null));

    draft.put("cover", "new:3");
    assertStatus(422, saveWithUploads(draft, operation, null, uploads));
    assertFalse(containsId(get("/api/items"), draft.get("id").toString()));
    assertStatus(404, request("GET", "/api/photos/" + firstPhoto + "/original", null));
    draft.put("cover", "new:1");
    var saved = saveWithUploads(draft, operation, null, uploads);
    assertStatus(200, saved);
    var item = json.readTree(saved.body());
    assertEquals(3, item.get("photos").size());
    assertEquals(firstPhoto, item.get("photos").get(0).get("id").asText());
    assertEquals(item.get("photos").get(1).get("id"), item.get("cover"));
    assertEquals("harmadik.jpg", item.get("photos").get(2).get("filename").asText());
    var repeated = saveWithUploads(draft, operation, null, uploads);
    assertStatus(200, repeated);
    assertEquals(item, json.readTree(repeated.body()));
    assertEquals(before + 3, imagingCalls.get());
    var missing = saveWithUploads(draft(), UUID.randomUUID().toString(), null, uploads);
    assertStatus(409, missing);
    assertEquals("PHOTO_UPLOAD_MISSING", json.readTree(missing.body()).get("code").asText());
  }

  @Test
  void removesExpiredPendingImagesAndLeavesCommittedImagesAlone() throws Exception {
    String id = UUID.randomUUID().toString();
    assertStatus(204, stage(id, "idozites.jpg", jpeg));
    var result = rows("select photo_id from pending_photo_upload where upload_id='" + id + "'");
    String photo = result.getFirst().get("photo_id").toString();
    var photos = context.getBean(Photos.class);
    assertTrue(Files.exists(photos.path(photo, false)));
    try (var connection = connection();
        var sql = connection.createStatement()) {
      sql.executeUpdate(
          "update pending_photo_upload set expires_at=current_timestamp - interval 1 hour where upload_id='"
              + id
              + "'");
    }
    context.getBean(PhotoUploads.class).expire();
    photos.cleanup();
    assertFalse(Files.exists(photos.path(photo, false)));
    assertFalse(Files.exists(photos.path(photo, true)));
    assertTrue(
        rows("select upload_id from pending_photo_upload where upload_id='" + id + "'").isEmpty());
  }

  static HttpResponse<byte[]> stage(String id, String filename, byte[] bytes) throws Exception {
    String boundary = UUID.randomUUID().toString();
    var body =
        HttpRequest.BodyPublishers.concat(
            HttpRequest.BodyPublishers.ofString(
                "--"
                    + boundary
                    + "\r\nContent-Disposition: form-data; name=\"file\"; filename=\""
                    + filename
                    + "\"\r\nContent-Type: image/jpeg\r\n\r\n"),
            HttpRequest.BodyPublishers.ofByteArray(bytes),
            HttpRequest.BodyPublishers.ofString("\r\n--" + boundary + "--\r\n"));
    return http.send(
        HttpRequest.newBuilder(URI.create(origin + "/api/items/uploads/" + id))
            .timeout(Duration.ofSeconds(30))
            .header("Content-Type", "multipart/form-data; boundary=" + boundary)
            .header("X-Otthontar-Request", "1")
            .header(csrfHeader, csrfToken)
            .header("X-Otthontar-User", accountId)
            .PUT(body)
            .build(),
        HttpResponse.BodyHandlers.ofByteArray());
  }

  @Test
  void concurrentAndRepeatedPhotoSaveWithSameOperationAppliesOnce() throws Exception {
    var draft = draft();
    saved(draft);
    draft.put("version", 1);
    String operation = UUID.randomUUID().toString();
    var photo = upload("retry.jpg");
    int callsBefore = imagingCalls.get();
    try (var workers = Executors.newFixedThreadPool(2)) {
      var start = new CountDownLatch(1);
      Callable<HttpResponse<byte[]>> upload =
          () -> {
            await(start);
            return saveWithOperation(draft, operation, photo);
          };
      var first = workers.submit(upload);
      var second = workers.submit(upload);
      start.countDown();
      assertStatus(200, first.get(15, TimeUnit.SECONDS));
      assertStatus(200, second.get(15, TimeUnit.SECONDS));
    }
    var replay = saveWithOperation(draft, operation, photo);
    assertStatus(200, replay);
    var item = json.readTree(replay.body());
    assertEquals(2, item.get("version").asLong());
    assertEquals(1, item.get("photos").size());
    assertStatus(409, saveWithOperation(draft, operation, upload("different.jpg")));
    assertEquals(callsBefore + 1, imagingCalls.get());
  }

  @Test
  void rolledBackPhotoSaveCanBeRetriedWithTheSameOperation() throws Exception {
    var draft = draft();
    String operation = UUID.randomUUID().toString();
    var photo = upload("retry-after-failure.jpg");
    imagingStatus.set(503);
    try {
      assertStatus(503, saveWithOperation(draft, operation, photo));
      assertFalse(containsId(get("/api/items"), draft.get("id").toString()));
    } finally {
      imagingStatus.set(200);
    }
    var retry = saveWithOperation(draft, operation, photo);
    assertStatus(200, retry);
    assertEquals(1, json.readTree(retry.body()).get("photos").size());
  }

  @Test
  void concurrentSaveSaleTrashAndMoveKeepVersionPreconditions() throws Exception {
    var sale = draft();
    sale.put("actionId", "SALE");
    sale.put("status", "LISTED");
    saved(sale);
    sale.put("version", 1);
    race(
        () -> saveUnchecked(sale),
        () ->
            postUnchecked(
                "/api/items/" + sale.get("id") + "/sold",
                Map.of("version", 1, "actual", 1, "soldDate", "2026-11-13")));
    var trash = draft();
    saved(trash);
    trash.put("version", 1);
    race(
        () -> saveUnchecked(trash),
        () -> postUnchecked("/api/items/" + trash.get("id") + "/trash?version=1", null));
    var move = draft();
    move.put("actionId", "MOVE");
    move.put("destination", createPlace());
    saved(move);
    move.put("version", 1);
    race(
        () -> saveUnchecked(move),
        () -> postUnchecked("/api/items/" + move.get("id") + "/move?version=1", null));
    var purge = draft();
    saved(purge);
    String id = purge.get("id").toString();
    assertStatus(200, post("/api/items/" + id + "/trash?version=1", null));
    race(
        () -> postUnchecked("/api/items/" + id + "/restore?version=2", null),
        () -> postUnchecked("/api/items/" + id + "/purge?version=2", null));
  }

  @Test
  void assignmentSharedLockBlocksActionDeactivation() throws Exception {
    String name = "Zárolás " + UUID.randomUUID();
    assertStatus(200, post("/api/actions", Map.of("name", name, "kind", "CUSTOM", "active", true)));
    String id = actionNamed(name).get("id").asText();
    var locked = new CountDownLatch(1);
    var release = new CountDownLatch(1);
    try (var workers = Executors.newFixedThreadPool(2)) {
      var reader =
          workers.submit(
              () ->
                  transaction()
                      .executeWithoutResult(
                          status -> {
                            assertTrue(
                                context
                                    .getBean(ActionRepository.class)
                                    .lockForAssignment(id)
                                    .isPresent());
                            locked.countDown();
                            await(release);
                          }));
      assertTrue(locked.await(5, TimeUnit.SECONDS));
      var writer =
          workers.submit(
              () ->
                  context
                      .getBean(Actions.class)
                      .save(new Actions.Choice(id, name, "CUSTOM", false)));
      try {
        assertThrows(TimeoutException.class, () -> writer.get(250, TimeUnit.MILLISECONDS));
      } finally {
        release.countDown();
      }
      reader.get(5, TimeUnit.SECONDS);
      writer.get(5, TimeUnit.SECONDS);
    } finally {
      release.countDown();
    }
    assertFalse(actionNamed(name).get("active").asBoolean());
  }

  @Test
  void listsAndDetailsHaveBoundedQueryCountsWithoutLazySerialization() throws Exception {
    for (int index = 0; index < 12; index++) saved(draft());
    var statistics =
        context.getBean(EntityManagerFactory.class).unwrap(SessionFactory.class).getStatistics();
    statistics.clear();
    var items = context.getBean(Ledger.class).items(false);
    assertTrue(items.size() >= 12);
    assertEquals(1, statistics.getPrepareStatementCount());
    statistics.clear();
    var detail = context.getBean(Ledger.class).item(UUID.fromString(legacyIds.getFirst()));
    assertEquals(2, statistics.getPrepareStatementCount());
    assertEquals(2, detail.photos().size());
    long reads = statistics.getPrepareStatementCount();
    json.writeValueAsString(items);
    json.writeValueAsString(detail);
    assertEquals(reads, statistics.getPrepareStatementCount());
  }

  static void race(Supplier<Integer> first, Supplier<Integer> second) throws Exception {
    race(first, second, 200, 409);
  }

  static void race(
      Supplier<Integer> first, Supplier<Integer> second, int firstStatus, int secondStatus)
      throws Exception {
    var start = new CountDownLatch(1);
    try (var workers = Executors.newFixedThreadPool(2)) {
      var left =
          workers.submit(
              () -> {
                await(start);
                return first.get();
              });
      var right =
          workers.submit(
              () -> {
                await(start);
                return second.get();
              });
      start.countDown();
      var outcomes =
          new ArrayList<>(List.of(left.get(10, TimeUnit.SECONDS), right.get(10, TimeUnit.SECONDS)));
      Collections.sort(outcomes);
      assertEquals(List.of(firstStatus, secondStatus), outcomes);
    }
  }

  static void await(CountDownLatch latch) {
    try {
      assertTrue(latch.await(5, TimeUnit.SECONDS));
    } catch (InterruptedException exception) {
      Thread.currentThread().interrupt();
      throw new IllegalStateException(exception);
    }
  }

  static int saveUnchecked(Map<String, Object> draft) {
    try {
      return save(draft).statusCode();
    } catch (Exception exception) {
      throw new IllegalStateException(exception);
    }
  }

  @Test
  void calendarUsesInclusiveEventDaysAndExclusiveQueryEnd() throws Exception {
    String item = saved(draft()).get("id").asText();
    var event = calendarDraft("MOVE", "2026-12-31", item);
    event.put("plannedEnd", "2027-01-02");
    var created = createCalendar(event);
    String id = created.get("id").asText();
    assertEquals("2027-01-02", created.get("plannedEnd").asText());
    assertTrue(containsId(calendarPeriod("2026-12-31", "2027-01-01", item), id));
    assertTrue(containsId(calendarPeriod("2027-01-01", "2027-01-02", item), id));
    assertTrue(containsId(calendarPeriod("2027-01-02", "2027-01-03", item), id));
    assertFalse(containsId(calendarPeriod("2027-01-03", "2027-01-04", item), id));
    assertFalse(containsId(calendarPeriod("2026-12-30", "2026-12-31", item), id));

    event.put("version", created.get("version").asLong());
    event.put("status", "DONE");
    event.put("actualStart", "2027-01-03");
    assertStatus(422, request("PUT", "/api/calendar/" + id, event));
    event.put("actualEnd", "2027-01-02");
    assertStatus(422, request("PUT", "/api/calendar/" + id, event));
    event.put("actualEnd", "2027-01-04");
    assertStatus(200, request("PUT", "/api/calendar/" + id, event));
    var completed = get("/api/calendar/" + id);
    assertEquals("2026-12-31", completed.get("plannedStart").asText());
    assertFalse(containsId(calendarPeriod("2027-01-01", "2027-01-03", item), id));
    assertTrue(containsId(calendarPeriod("2027-01-04", "2027-01-05", item), id));
    assertStatus(422, request("GET", "/api/calendar?from=2026-01-01&until=2027-01-03", null));
  }

  @Test
  void calendarWarnsOnOverlappingPlansAndKeepsOverdueEventsOpen() throws Exception {
    String item = saved(draft()).get("id").asText();
    String second = saved(draft()).get("id").asText();
    String originLocation = createPlace();
    var move = calendarDraft("MOVE", "2001-02-01", item);
    move.put("plannedEnd", "2001-02-03");
    move.put(
        "items",
        List.of(
            Map.of("itemId", item, "originLocationId", originLocation), Map.of("itemId", second)));
    var savedMove = createCalendar(move);
    String moveId = savedMove.get("id").asText();
    assertTrue(savedMove.get("overdue").asBoolean());
    assertEquals("PLANNED", savedMove.get("status").asText());
    var sale = createCalendar(calendarDraft("SALE", "2001-02-03", item));
    var warning = sale.get("warnings").get(0);
    assertEquals("SALE_MOVE_OVERLAP", warning.get("code").asText());
    assertEquals(moveId, warning.get("eventIds").get(0).asText());
    assertEquals(1, get("/api/calendar/" + moveId).get("warnings").size());
    assertEquals(
        0, createCalendar(calendarDraft("SALE", "2001-02-04", second)).get("warnings").size());
    var filtered =
        get(
            "/api/calendar?from=2001-02-01&until=2001-02-05&type=MOVE"
                + "&status=PLANNED&locationId="
                + originLocation
                + "&itemId="
                + item);
    assertEquals(1, filtered.size());
    assertEquals(moveId, filtered.get(0).get("id").asText());
    assertEquals(2, filtered.get(0).get("items").size());
  }

  @Test
  void calendarSaleReservationSurvivesParallelWritesAndIsReleasedOnCancellation() throws Exception {
    String item = saved(draft()).get("id").asText();
    var first = calendarDraft("SALE", "2027-03-01", item);
    var second = calendarDraft("SALE", "2027-03-03", item);
    var start = new CountDownLatch(1);
    try (var workers = Executors.newFixedThreadPool(2)) {
      var left =
          workers.submit(
              () -> {
                await(start);
                return postUnchecked("/api/calendar", first);
              });
      var right =
          workers.submit(
              () -> {
                await(start);
                return postUnchecked("/api/calendar", second);
              });
      start.countDown();
      assertEquals(
          List.of(201, 409),
          java.util.stream.Stream.of(
                  left.get(15, TimeUnit.SECONDS), right.get(15, TimeUnit.SECONDS))
              .sorted()
              .toList());
    }
    var listed = calendarPeriod("2027-03-01", "2027-03-05", item);
    assertEquals(1, listed.size());
    var winning = listed.get(0);
    var winningDraft = winning.get("id").asText().equals(first.get("id")) ? first : second;
    var losingDraft = winningDraft == first ? second : first;
    assertStatus(404, request("GET", "/api/calendar/" + losingDraft.get("id"), null));
    var duplicate = post("/api/calendar", losingDraft);
    assertStatus(409, duplicate);
    var conflicting = json.readTree(duplicate.body()).get("conflictingEvents").get(0);
    assertEquals(winning.get("id"), conflicting.get("id"));
    assertEquals(winning.get("title"), conflicting.get("title"));
    assertStatus(409, post("/api/calendar", winningDraft));
    winningDraft.put("version", winning.get("version").asLong());
    winningDraft.put("status", "CANCELLED");
    assertStatus(200, request("PUT", "/api/calendar/" + winningDraft.get("id"), winningDraft));
    assertStatus(201, post("/api/calendar", losingDraft));
    var cancelled = get("/api/calendar/" + winningDraft.get("id"));
    assertEquals("CANCELLED", cancelled.get("status").asText());
    assertEquals(winningDraft.get("plannedStart"), cancelled.get("plannedStart").asText());
  }

  @Test
  void calendarLocationOnlyChangeRevisionsAndMissingLinksAreHandled() throws Exception {
    String item = saved(draft()).get("id").asText();
    String other = saved(draft()).get("id").asText();
    String firstLocation = createPlace();
    String secondLocation = createPlace();
    var event = calendarDraft("MOVE", "2027-05-01", item);
    event.put("locationId", firstLocation);
    event.put(
        "items",
        List.of(
            Map.of("itemId", item, "originLocationId", firstLocation),
            Map.of("itemId", other, "originLocationId", firstLocation)));
    var baseline = createCalendar(event);
    String id = baseline.get("id").asText();
    event.put("version", baseline.get("version").asLong());
    event.put(
        "items",
        List.of(
            Map.of("itemId", item, "originLocationId", secondLocation),
            Map.of("itemId", other, "originLocationId", firstLocation)));
    assertStatus(200, request("PUT", "/api/calendar/" + id, event));
    var updated = get("/api/calendar/" + id);
    assertTrue(updated.get("version").asLong() > baseline.get("version").asLong());
    assertEquals(firstLocation, updated.get("locationId").asText());
    for (var link : updated.get("items")) {
      String expected = item.equals(link.get("itemId").asText()) ? secondLocation : firstLocation;
      assertEquals(expected, link.get("originLocationId").asText());
    }
    event.put("title", "Felülírási kísérlet");
    assertStatus(409, request("PUT", "/api/calendar/" + id, event));
    assertEquals(updated, get("/api/calendar/" + id));

    event.put("version", updated.get("version").asLong());
    event.put("items", List.of(Map.of("itemId", item), Map.of("itemId", item)));
    assertStatus(422, request("PUT", "/api/calendar/" + id, event));
    event.put("items", List.of(Map.of("itemId", UUID.randomUUID().toString())));
    assertStatus(422, request("PUT", "/api/calendar/" + id, event));
    event.put(
        "items", List.of(Map.of("itemId", item, "originLocationId", UUID.randomUUID().toString())));
    assertStatus(422, request("PUT", "/api/calendar/" + id, event));
    assertEquals(updated, get("/api/calendar/" + id));
  }

  @Test
  void calendarAllowsOnlyOneUpdateAtTheSameRevision() throws Exception {
    var first = calendarDraft("OTHER", "2027-06-01", null);
    var before = createCalendar(first);
    first.put("version", before.get("version").asLong());
    first.put("title", "Első változat");
    var second = new LinkedHashMap<>(first);
    second.put("title", "Második változat");
    String route = "/api/calendar/" + first.get("id");
    race(() -> putCalendarUnchecked(route, first), () -> putCalendarUnchecked(route, second));
    var after = get(route);
    assertEquals(before.get("version").asLong() + 1, after.get("version").asLong());
    assertTrue(
        List.of(first.get("title"), second.get("title")).contains(after.get("title").asText()));
  }

  static int putCalendarUnchecked(String route, Map<String, Object> draft) {
    try {
      return request("PUT", route, draft).statusCode();
    } catch (Exception exception) {
      throw new IllegalStateException(exception);
    }
  }

  @Test
  void calendarHistorySurvivesTrashAndPermanentDeletion() throws Exception {
    String item = saved(draft()).get("id").asText();
    String location = createPlace();
    var event = calendarDraft("OTHER", null, item);
    event.put("locationId", location);
    event.put("items", List.of(Map.of("itemId", item, "originLocationId", location)));
    event.put("status", "DONE");
    event.put("actualStart", "2024-02-29");
    String id = createCalendar(event).get("id").asText();
    assertStatus(200, post("/api/items/" + item + "/trash?version=1", null));
    assertEquals(1, get("/api/calendar/" + id).get("items").size());
    try (var db = connection();
        var sql = db.prepareStatement("delete from location where id=?")) {
      sql.setString(1, location);
      assertEquals(1, sql.executeUpdate());
    }
    var withoutLocation = get("/api/calendar/" + id);
    assertTrue(withoutLocation.get("locationId").isNull());
    assertTrue(withoutLocation.get("items").get(0).get("originLocationId").isNull());
    assertStatus(200, post("/api/items/" + item + "/purge?version=2", null));
    var history = get("/api/calendar/" + id);
    assertEquals(0, history.get("items").size());
    assertEquals("2024-02-29", history.get("actualStart").asText());
  }

  @Test
  void calendarUsesTheExistingSessionAndCsrfProtection() throws Exception {
    try (var anonymous = HttpClient.newHttpClient()) {
      var list =
          HttpRequest.newBuilder(
                  URI.create(origin + "/api/calendar?from=2027-01-01&until=2027-02-01"))
              .GET()
              .build();
      assertStatus(401, anonymous.send(list, HttpResponse.BodyHandlers.ofByteArray()));
      var write =
          HttpRequest.newBuilder(URI.create(origin + "/api/calendar"))
              .header("Content-Type", "application/json")
              .header("X-Otthontar-Request", "1")
              .POST(HttpRequest.BodyPublishers.ofString("{}"))
              .build();
      assertStatus(401, anonymous.send(write, HttpResponse.BodyHandlers.ofByteArray()));
    }
    var draft = calendarDraft("OTHER", "2027-01-01", null);
    var invalidToken =
        HttpRequest.newBuilder(URI.create(origin + "/api/calendar"))
            .header("Content-Type", "application/json")
            .header("X-Otthontar-Request", "1")
            .header("X-Otthontar-User", accountId)
            .header(csrfHeader, "invalid-csrf")
            .POST(HttpRequest.BodyPublishers.ofByteArray(json.writeValueAsBytes(draft)))
            .build();
    assertStatus(403, http.send(invalidToken, HttpResponse.BodyHandlers.ofByteArray()));
    assertStatus(404, request("GET", "/api/calendar/" + draft.get("id"), null));
    assertStatus(201, post("/api/calendar", draft));
  }

  @Test
  void calendarRetainsExistingIdsWhenLinkingOlderSales() throws Exception {
    var legacy = draft();
    legacy.put("status", "SOLD");
    legacy.put("actionId", "SALE");
    legacy.put("soldDate", "2026-10-08");
    String item = saved(legacy).get("id").asText();
    String factId = CalendarFacts.saleId(item).toString();
    var before = calendarPeriod("2026-10-08", "2026-10-09", item);
    assertEquals(factId, before.get(0).get("id").asText());
    var path = "/api/calendar/facts/" + factId;
    assertEquals(item, get(path).get("itemId").asText());
    assertStatus(
        404,
        request(
            "GET",
            "/api/calendar/facts/" + CalendarFacts.saleId(UUID.randomUUID().toString()),
            null));

    var event = createCalendar(calendarDraft("SALE", "2026-10-08", item));
    assertEquals(event.get("id"), get(path + "/candidates").get(0).get("id"));
    assertStatus(
        200,
        request(
            "PUT",
            path + "/assignment",
            Map.of(
                "eventId", event.get("id").asText(),
                "eventVersion", event.get("version").asLong(),
                "factVersion", get(path).get("version").asLong())));
    var after = calendarPeriod("2026-10-08", "2026-10-09", item);
    assertEquals(1, after.size());
    assertEquals(factId, after.get(0).get("facts").get(0).get("id").asText());
    assertEquals(event.get("id"), get(path).get("eventId"));
  }

  @Test
  void calendarReadsLegacySalesAndTracksCorrectionsAndWithdrawal() throws Exception {
    var oldSale = calendarPeriod("2026-11-13", "2026-11-14", legacyIds.getFirst());
    assertEquals(1, oldSale.size());
    assertEquals("INVENTORY", oldSale.get(0).get("source").asText());
    assertEquals(
        CalendarFacts.saleId(legacyIds.getFirst()).toString(), oldSale.get(0).get("id").asText());
    assertEquals(0, calendarPeriod("2026-11-13", "2026-11-14", legacyIds.get(1)).size());

    var draft = draft();
    draft.put("status", "LISTED");
    draft.put("actionId", "SALE");
    String item = saved(draft).get("id").asText();
    var plan = createCalendar(calendarDraft("SALE", "2026-11-27", item));
    var path = "/api/calendar/" + plan.get("id").asText();
    assertStatus(
        200,
        post(
            "/api/items/" + item + "/sold",
            Map.of("version", 1, "actual", 1200, "soldDate", "2026-11-27")));
    assertStatus(
        409,
        post(
            "/api/items/" + item + "/sold",
            Map.of("version", 1, "actual", 1200, "soldDate", "2026-11-27")));
    assertEquals(1, calendarPeriod("2026-11-27", "2026-11-28", item).size());
    var attached = get(path);
    assertEquals("PLANNED", attached.get("status").asText());
    assertEquals("2026-11-27", attached.get("facts").get(0).get("date").asText());

    draft.put("version", 2);
    draft.put("status", "SOLD");
    draft.put("soldDate", "2026-11-28");
    saved(draft);
    var corrected = calendarPeriod("2026-11-28", "2026-11-29", item);
    assertEquals(1, corrected.size());
    assertEquals(CalendarFacts.saleId(item).toString(), corrected.get(0).get("id").asText());
    assertEquals(plan.get("id"), corrected.get(0).get("facts").get(0).get("eventId"));

    draft.put("version", 3);
    draft.put("status", "LISTED");
    draft.remove("soldDate");
    saved(draft);
    assertEquals(0, calendarPeriod("2026-11-28", "2026-11-29", item).size());
    assertTrue(get(path).get("facts").get(0).get("withdrawn").asBoolean());

    var direct = draft();
    String directId = saved(direct).get("id").asText();
    var directPlan = createCalendar(calendarDraft("SALE", "2026-11-27", directId));
    direct.put("version", 1);
    direct.put("actionId", "SALE");
    direct.put("status", "SOLD");
    saved(direct);
    assertEquals(0, get("/api/calendar/" + directPlan.get("id").asText()).get("facts").size());
    direct.put("version", 2);
    direct.put("soldDate", "2026-11-27");
    saved(direct);
    assertEquals(
        directPlan.get("id"),
        get("/api/calendar/facts/" + CalendarFacts.saleId(directId)).get("eventId"));
  }

  @Test
  void calendarMoveIsAtomicUsesBudapestDayAndKeepsTheRecordedPlaces() throws Exception {
    assertEquals(0, calendarPeriod("2026-11-29", "2026-11-30", legacyIds.get(2)).size());
    var moving = draft();
    String destination = createPlace();
    moving.put("actionId", "MOVE");
    moving.put("destination", destination);
    String item = saved(moving).get("id").asText();
    var plan = createCalendar(calendarDraft("MOVE", "2026-11-29", item));
    String move = "/api/items/" + item + "/move?version=1";
    race(() -> postUnchecked(move, null), () -> postUnchecked(move, null));
    assertEquals(destination, get("/api/items/" + item).get("location_id").asText());
    var listed = calendarPeriod("2026-11-29", "2026-11-30", item);
    assertEquals(1, listed.size());
    assertEquals(plan.get("id"), listed.get(0).get("id"));
    var actual = listed.get(0).get("facts").get(0);
    assertEquals("PLANNED", listed.get(0).get("status").asText());
    assertEquals("2026-11-29", actual.get("date").asText());
    assertEquals(legacyPlace, actual.get("originLocationId").asText());
    assertEquals(destination, actual.get("destinationLocationId").asText());

    var standalone = draft();
    standalone.put("actionId", "MOVE");
    standalone.put("destination", destination);
    String another = saved(standalone).get("id").asText();
    standalone.put("version", 1);
    standalone.put("executeMove", true);
    standalone.put("cover", UUID.randomUUID().toString());
    assertStatus(422, save(standalone));
    assertEquals(0, calendarPeriod("2026-11-29", "2026-11-30", another).size());
    assertEquals(legacyPlace, get("/api/items/" + another).get("location_id").asText());
    standalone.remove("cover");
    String operation = UUID.randomUUID().toString();
    assertStatus(200, saveWithOperation(standalone, operation));
    assertStatus(200, saveWithOperation(standalone, operation));
    var events = calendarPeriod("2026-11-29", "2026-11-30", another);
    assertEquals(1, events.size());
    assertEquals("INVENTORY", events.get(0).get("source").asText());
    var fact = events.get(0).get("facts").get(0);
    assertTrue(fact.get("eventId").isNull());
    assertEquals(destination, fact.get("destinationLocationId").asText());
    standalone.remove("executeMove");
    standalone.remove("destination");
    standalone.put("actionId", "KEEP");
    standalone.put("version", 3);
    saved(standalone);
    assertEquals(fact, get("/api/calendar/facts/" + fact.get("id").asText()));
  }

  @Test
  void calendarRecordsOnlyOneFactWhenBothMoveRoutesRace() throws Exception {
    var moving = draft();
    String destination = createPlace();
    moving.put("actionId", "MOVE");
    moving.put("destination", destination);
    String item = saved(moving).get("id").asText();
    var plan = createCalendar(calendarDraft("MOVE", "2026-11-29", item));
    moving.put("version", 1);
    moving.put("executeMove", true);

    String route = "/api/items/" + item + "/move?version=1";
    race(() -> saveUnchecked(moving), () -> postUnchecked(route, null));
    assertStatus(409, save(moving));
    assertStatus(409, post(route, null));

    var moved = get("/api/items/" + item);
    assertEquals(destination, moved.get("location_id").asText());
    assertTrue(moved.get("version").asLong() == 2 || moved.get("version").asLong() == 3);
    var facts = get("/api/calendar/" + plan.get("id").asText()).get("facts");
    assertEquals(1, facts.size());
    assertEquals(legacyPlace, facts.get(0).get("originLocationId").asText());
    assertEquals(destination, facts.get(0).get("destinationLocationId").asText());
    assertEquals(plan.get("id"), facts.get(0).get("eventId"));
  }

  @Test
  void bothMoveRoutesRollBackTheItemAndItsLinkedFact() throws Exception {
    var ledger = context.getBean(Ledger.class);
    var factory = context.getBean(EntityManagerFactory.class);
    for (boolean saveAndMove : List.of(false, true)) {
      var moving = draft();
      moving.put("actionId", "MOVE");
      moving.put("destination", createPlace());
      String item = saved(moving).get("id").asText();
      String plan = createCalendar(calendarDraft("MOVE", "2026-11-29", item)).get("id").asText();
      moving.put("version", 1);
      moving.put("executeMove", true);
      var draft = json.convertValue(moving, Ledger.Draft.class);

      transaction()
          .executeWithoutResult(
              tx -> {
                if (saveAndMove) ledger.save(draft, List.of(), null);
                else ledger.transition(UUID.fromString(item), 1, "move");
                var entities = EntityManagerFactoryUtils.getTransactionalEntityManager(factory);
                assertNotNull(entities);
                entities.flush();
                assertEquals(
                    plan,
                    entities
                        .createNativeQuery(
                            "select event_id from calendar_inventory_fact where item_id = :id")
                        .setParameter("id", item)
                        .getSingleResult());
                tx.setRollbackOnly();
              });

      var after = get("/api/items/" + item);
      assertEquals(legacyPlace, after.get("location_id").asText());
      assertEquals(1, after.get("version").asLong());
      assertTrue(get("/api/calendar/" + plan).get("facts").isEmpty());
    }
  }

  @Test
  void calendarCanLinkAnAmbiguousMoveOnlyToAValidEvent() throws Exception {
    var moving = draft();
    moving.put("actionId", "MOVE");
    moving.put("destination", createPlace());
    String item = saved(moving).get("id").asText();
    var first = createCalendar(calendarDraft("MOVE", "2026-11-29", item));
    var second = createCalendar(calendarDraft("MOVE", "2026-11-30", item));
    var wrongType = createCalendar(calendarDraft("SALE", "2026-11-29", item));
    var wrongItem = createCalendar(calendarDraft("MOVE", "2026-11-29", null));
    assertStatus(200, post("/api/items/" + item + "/move?version=1", null));

    var listed = calendarPeriod("2026-11-29", "2026-11-30", item);
    assertEquals(3, listed.size()); // Two plans of different types and the standalone move.
    String factId = null;
    for (var view : listed)
      if (view.get("source").asText().equals("INVENTORY")) factId = view.get("id").asText();
    assertNotNull(factId);
    String path = "/api/calendar/facts/" + factId;
    assertEquals(2, get(path + "/candidates").size());
    assertStatus(422, request("PUT", path + "/assignment", assignment(wrongType)));
    assertStatus(422, request("PUT", path + "/assignment", assignment(wrongItem)));
    assertStatus(200, request("PUT", path + "/assignment", assignment(second)));
    assertStatus(200, request("PUT", path + "/assignment", assignment(second)));
    assertStatus(409, request("PUT", path + "/assignment", assignment(first)));
    assertEquals(second.get("id"), get(path).get("eventId"));
    assertTrue(containsId(calendarPeriod("2026-11-29", "2026-11-30", item), factId));
    var planPath = "/api/calendar/" + second.get("id").asText();
    var plan = get(planPath);
    assertEquals("PLANNED", plan.get("status").asText());
    assertEquals(1, plan.get("facts").size());

    var complete =
        json.convertValue(
            plan, new tools.jackson.core.type.TypeReference<Map<String, Object>>() {});
    complete
        .keySet()
        .retainAll(
            Set.of(
                "id",
                "version",
                "title",
                "type",
                "notes",
                "locationId",
                "plannedStart",
                "plannedEnd",
                "items"));
    complete.put("status", "DONE");
    complete.put("actualStart", "2026-11-29");
    assertStatus(200, request("PUT", planPath, complete));
    assertFalse(containsId(calendarPeriod("2026-11-29", "2026-11-30", item), factId));
  }

  private static Map<String, Object> assignment(JsonNode event) {
    return Map.of(
        "eventId",
        event.get("id").asText(),
        "eventVersion",
        event.get("version").asLong(),
        "factVersion",
        0);
  }

  @Test
  void itemLocationApprovalIsVersionedAtomicAndOnlyUpdatesTheAffectedLink() throws Exception {
    var item = draft();
    String id = saved(item).get("id").asText();
    String other = saved(draft()).get("id").asText();
    String newPlace = createPlace();
    var open = calendarDraft("MOVE", "2026-12-02", id);
    open.put(
        "items",
        List.of(
            Map.of("itemId", id, "originLocationId", legacyPlace),
            Map.of("itemId", other, "originLocationId", legacyPlace)));
    open.put("locationId", legacyPlace);
    var plan = createCalendar(open);
    var otherPlan = createCalendar(calendarDraft("TRANSPORT", "2026-12-04", id));
    var done = calendarDraft("OTHER", null, id);
    done.put("status", "DONE");
    done.put("actualStart", "2026-11-01");
    done.put("items", List.of(Map.of("itemId", id, "originLocationId", legacyPlace)));
    var historical = createCalendar(done);

    item.put("version", 1);
    item.put("location", newPlace);
    String operation = UUID.randomUUID().toString();
    var pending = saveWithOperation(item, operation);
    assertStatus(409, pending);
    var challenge = json.readTree(pending.body());
    assertEquals("CALENDAR_LOCATION_APPROVAL", challenge.get("code").asText());
    assertEquals(2, challenge.get("events").size());
    assertEquals(legacyPlace, get("/api/items/" + id).get("location_id").asText());
    String path = "/api/calendar/" + plan.get("id").asText();
    assertEquals(plan, get(path));

    open.put("version", plan.get("version").asLong());
    open.put("title", "Átütemezett költözés");
    assertStatus(200, request("PUT", path, open));
    var stale = saveApproved(item, operation, challenge.get("approval"));
    assertStatus(409, stale);
    var updatedApproval = json.readTree(stale.body()).get("approval");
    assertNotEquals(challenge.get("approval"), updatedApproval);
    assertEquals(legacyPlace, get("/api/items/" + id).get("location_id").asText());

    item.put("cover", UUID.randomUUID().toString());
    assertStatus(422, saveApproved(item, operation, updatedApproval));
    assertEquals(legacyPlace, get("/api/items/" + id).get("location_id").asText());
    item.remove("cover");
    assertStatus(200, saveApproved(item, operation, updatedApproval));
    assertStatus(200, saveApproved(item, operation, updatedApproval));
    assertEquals(2, get("/api/items/" + id).get("version").asLong());
    var updated = get(path);
    assertEquals(legacyPlace, updated.get("locationId").asText());
    for (var link : updated.get("items"))
      assertEquals(
          link.get("itemId").asText().equals(id) ? newPlace : legacyPlace,
          link.get("originLocationId").asText());
    assertEquals(
        newPlace,
        get("/api/calendar/" + otherPlan.get("id").asText())
            .get("items")
            .get(0)
            .get("originLocationId")
            .asText());
    assertEquals(historical, get("/api/calendar/" + historical.get("id").asText()));
  }

  @Test
  void bulkMoveDraftsSeparateOriginsAndReplaySafely() throws Exception {
    String destination = createPlace();
    String secondOrigin = createPlace();
    var first = moveItem(legacyPlace);
    var second = moveItem(legacyPlace);
    var third = moveItem(secondOrigin);
    createCalendar(calendarDraft("SALE", "2026-11-29", first.get("id").toString()));
    var firstInput = movePlanInput(legacyPlace, destination, List.of(first, second));
    var mixed = new LinkedHashMap<>(firstInput);
    mixed.put("items", List.of(first, third));
    assertStatus(409, post("/api/move-plans", mixed));
    var draft = moveResponse(post("/api/move-plans", firstInput));
    var replay = moveResponse(post("/api/move-plans", firstInput));
    assertEquals(draft, replay);
    String id = draft.get("plan").get("id").asText();
    var other =
        moveResponse(
            post("/api/move-plans", movePlanInput(secondOrigin, destination, List.of(third))));
    assertNotEquals(id, other.get("plan").get("id").asText());
    assertTrue(draft.get("plan").get("start").isNull());
    assertFalse(draft.get("plan").get("started").asBoolean());
    assertEquals(2, draft.get("items").size());
    assertTrue(draft.get("items").valueStream().anyMatch(item -> item.get("salePlan").asBoolean()));
    assertTrue(get("/api/calendar/" + id).get("movePlan").asBoolean());
    assertFalse(
        containsId(calendarPeriod("2026-11-29", "2026-11-30", first.get("id").toString()), id));
    assertEquals(draft, get("/api/move-plans/" + id));
    assertStatus(422, post("/api/move-plans/" + id + "/start", Map.of("version", 0)));
  }

  @Test
  void addToAnExistingCalendarMoveKeepsItsDateAndOriginalCalendarLocation() throws Exception {
    var first = moveItem(legacyPlace);
    var extra = moveItem(legacyPlace);
    var legacy = calendarDraft("MOVE", "2026-11-29", first.get("id").toString());
    legacy.put("locationId", legacyPlace);
    var event = createCalendar(legacy);
    String id = event.get("id").asText();
    String destination = createPlace();
    var plan =
        moveResponse(
            post(
                "/api/move-plans/" + id + "/items",
                Map.of(
                    "origin",
                    legacyPlace,
                    "destination",
                    destination,
                    "version",
                    event.get("version").asLong(),
                    "items",
                    List.of(extra))));
    assertEquals(id, plan.get("plan").get("id").asText());
    assertEquals("2026-11-29", plan.get("plan").get("start").asText());
    assertEquals(destination, plan.get("plan").get("destination").asText());
    assertEquals(2, plan.get("items").size());
    assertEquals(legacyPlace, get("/api/calendar/" + id).get("locationId").asText());
  }

  @Test
  void startedBulkMoveKeepsSevenFactsWhileReschedulingAndAddingToClosedPlan() throws Exception {
    String destination = createPlace();
    var group = new ArrayList<Map<String, Object>>();
    for (int i = 0; i < 12; i++) group.add(moveItem(legacyPlace));
    var sale =
        createCalendar(calendarDraft("SALE", "2026-11-29", group.getFirst().get("id").toString()));
    var state =
        moveResponse(post("/api/move-plans", movePlanInput(legacyPlace, destination, group)));
    String id = state.get("plan").get("id").asText();
    String route = "/api/move-plans/" + id;
    assertStatus(
        409,
        post(
            route + "/items/" + group.getFirst().get("id") + "/execute",
            Map.of("version", 0, "itemVersion", 1)));
    state =
        moveResponse(
            request("PUT", route + "/schedule", Map.of("version", 0, "start", "2026-11-29")));
    long version = state.get("plan").get("version").asLong();
    var start = Map.of("version", version);
    try (var pool = Executors.newVirtualThreadPerTaskExecutor()) {
      var first = pool.submit(() -> moveResponse(post(route + "/start", start)));
      var second = pool.submit(() -> moveResponse(post(route + "/start", start)));
      state = first.get(15, TimeUnit.SECONDS);
      assertEquals(state, second.get(15, TimeUnit.SECONDS));
    }
    version = state.get("plan").get("version").asLong();
    var completed = new LinkedHashMap<String, JsonNode>();
    for (var pick : group.subList(0, 7)) {
      String itemId = pick.get("id").toString();
      String execute = route + "/items/" + itemId + "/execute";
      var input = Map.of("version", version, "itemVersion", 1);
      state = moveResponse(post(execute, input));
      assertEquals(state, moveResponse(post(execute, input)));
      assertEquals(destination, get("/api/items/" + itemId).get("location_id").asText());
      completed.put(
          itemId,
          state
              .get("items")
              .valueStream()
              .filter(item -> itemId.equals(item.get("id").asText()))
              .findFirst()
              .orElseThrow()
              .get("fact"));
    }
    assertStatus(409, post(route + "/finish", Map.of("version", version)));
    state =
        moveResponse(
            request(
                "PUT",
                route + "/schedule",
                Map.of("version", version, "start", "2026-12-03", "end", "2026-12-04")));
    assertEquals(id, state.get("plan").get("id").asText());
    assertEquals("2026-12-04", state.get("plan").get("end").asText());
    for (var item : state.get("items")) {
      String itemId = item.get("id").asText();
      if (completed.containsKey(itemId)) assertEquals(completed.get(itemId), item.get("fact"));
      else assertEquals(legacyPlace, item.get("location").asText());
    }
    var extra = moveItem(legacyPlace);
    version = state.get("plan").get("version").asLong();
    var append = Map.of("version", version, "origin", legacyPlace, "items", List.of(extra));
    state = moveResponse(post(route + "/items", append));
    assertEquals(state, moveResponse(post(route + "/items", append)));
    assertEquals(13, state.get("items").size());
    version = state.get("plan").get("version").asLong();
    for (var item : state.get("items")) {
      if (item.get("fact").isNull())
        assertStatus(
            200,
            post(
                route + "/items/" + item.get("id").asText() + "/execute",
                Map.of("version", version, "itemVersion", item.get("version").asLong())));
    }
    state = moveResponse(post(route + "/finish", Map.of("version", version)));
    assertEquals("DONE", state.get("plan").get("status").asText());
    var late = moveItem(legacyPlace);
    var addLate =
        Map.of(
            "version",
            state.get("plan").get("version").asLong(),
            "origin",
            legacyPlace,
            "items",
            List.of(late));
    state = moveResponse(post(route + "/items", addLate));
    assertEquals(state, moveResponse(post(route + "/items", addLate)));
    assertEquals("DONE", state.get("plan").get("status").asText());
    var lateEntry =
        state
            .get("items")
            .valueStream()
            .filter(item -> item.get("id").asText().equals(late.get("id")))
            .findFirst()
            .orElseThrow();
    assertTrue(lateEntry.get("afterClose").asBoolean());
    assertTrue(lateEntry.get("fact").isNull());
    assertEquals(legacyPlace, lateEntry.get("location").asText());
    state =
        moveResponse(
            post(
                route + "/items/" + late.get("id") + "/execute",
                Map.of("version", state.get("plan").get("version").asLong(), "itemVersion", 1)));
    assertEquals("DONE", state.get("plan").get("status").asText());
    for (var item : state.get("items")) {
      String itemId = item.get("id").asText();
      if (completed.containsKey(itemId)) assertEquals(completed.get(itemId), item.get("fact"));
    }
    assertEquals(sale, get("/api/calendar/" + sale.get("id").asText()));
  }

  @Test
  void offlineSnapshotSpansLegacyItemsPhotoPagesTrashAndVersionedChanges() throws Exception {
    var row = draft();
    var created = saved(row, new Upload("egy.jpg", jpeg), new Upload("kettő.jpg", jpeg));
    var hidden = saved(draft());
    String id = created.get("id").asText();
    String hiddenId = hidden.get("id").asText();
    var ledger = context.getBean(Ledger.class);
    ledger.transition(UUID.fromString(hiddenId), hidden.get("version").asLong(), "trash");
    var initial = offline("/snapshot?limit=1");
    assertEquals(1, initial.get("format").asInt());
    String cursor = initial.get("cursor").asText();
    var all = new HashMap<String, JsonNode>();
    for (var page = initial; ; ) {
      assertEquals(cursor, page.get("cursor").asText());
      for (var item : page.get("items")) assertNull(all.put(item.get("id").asText(), item));
      if (page.get("next").isNull()) break;
      page = offline("/snapshot?limit=4&at=" + cursor + "&after=" + page.get("next").asText());
    }
    assertEquals(initial.get("total").asInt(), all.size());
    assertTrue(all.get(hiddenId).get("trashed").asBoolean());
    assertEquals(created.get("photos"), all.get(id).get("photos"));
    assertEquals(created.get("cover"), all.get(id).get("cover"));
    assertTrue(containsId(initial.get("places"), legacyPlace));
    assertTrue(containsId(initial.get("actions"), "MOVE"));
    assertTrue(all.keySet().containsAll(legacyIds));

    ledger.transition(UUID.fromString(hiddenId), hidden.get("version").asLong() + 1, "purge");
    row.put("version", created.get("version").asLong());
    var edited = saved(row, new Upload("három.jpg", jpeg));
    var first = offline("/changes?limit=1&after=" + cursor);
    assertEquals(hiddenId, first.get("deleted").get(0).asText());
    var second =
        offline(
            "/changes?limit=1&at="
                + first.get("cursor").asText()
                + "&after="
                + first.get("next").asText());
    assertEquals(edited.get("photos"), second.get("items").get(0).get("photos"));
    assertTrue(second.get("next").isNull());
    assertStatus(
        409, offlineResponse("/snapshot?limit=1&at=" + cursor + "&after=" + id, accountId));
    assertStatus(410, offlineResponse("/changes?after=0:" + UUID.randomUUID(), accountId));
    assertStatus(403, offlineResponse("/snapshot", UUID.randomUUID().toString()));
    assertStatus(
        401,
        HttpClient.newHttpClient()
            .send(
                HttpRequest.newBuilder(URI.create(origin + "/api/offline/v1/snapshot"))
                    .header("X-Otthontar-User", accountId)
                    .GET()
                    .build(),
                HttpResponse.BodyHandlers.ofByteArray()));
  }

  @Test
  void offlineMutationsRetainReceiptsAndUseTheInventoryJournal() throws Exception {
    String prefix = "/api/offline/v1/mutations/";
    String device = UUID.randomUUID().toString();
    String place = UUID.randomUUID().toString();
    String name = "Offline hely " + place;
    String placeOperation = prefix + UUID.randomUUID();
    String originalCursor = offline("/snapshot?limit=1").get("cursor").asText();
    var location =
        Map.of(
            "format",
            1,
            "device",
            device,
            "id",
            place,
            "version",
            0,
            "place",
            Map.of("name", name));
    assertStatus(200, post(placeOperation, location));
    assertStatus(200, post(placeOperation, location));
    assertEquals(place, placeId(name));

    var draft = draft();
    draft.put("location", place);
    draft.put("cover", "new:1");
    String id = draft.get("id").toString();
    String first = UUID.randomUUID().toString();
    String second = UUID.randomUUID().toString();
    String creation = prefix + UUID.randomUUID();
    var payload =
        new LinkedHashMap<String, Object>(
            Map.of(
                "format",
                1,
                "device",
                device,
                "id",
                id,
                "version",
                0,
                "draft",
                draft,
                "uploads",
                List.of(first, second),
                "photoOrder",
                List.of(second, first)));
    var missing = post(creation, payload);
    assertStatus(409, missing);
    assertEquals("PHOTO_UPLOAD_MISSING", json.readTree(missing.body()).get("code").asText());
    assertFalse(containsId(get("/api/items"), id));
    assertStatus(204, stage(first, "első-offline.jpg", jpeg));
    assertStatus(204, stage(second, "második-offline.jpg", jpeg));
    String incomplete =
        rows("select photo_id from pending_photo_upload where upload_id='" + first + "'")
            .getFirst()
            .get("photo_id")
            .toString();
    Files.delete(context.getBean(Photos.class).path(incomplete, true));
    var damaged = post(creation, payload);
    assertStatus(409, damaged);
    assertEquals("PHOTO_UPLOAD_MISSING", json.readTree(damaged.body()).get("code").asText());
    assertStatus(204, stage(first, "első-offline.jpg", jpeg));
    payload.put("photoOrder", List.of(second));
    assertStatus(422, post(creation, payload));
    assertFalse(containsId(get("/api/items"), id));
    payload.put("photoOrder", List.of(second, first));
    race(() -> postUnchecked(creation, payload), () -> postUnchecked(creation, payload), 200, 200);
    var created = post(creation, payload);
    assertStatus(200, created);
    var receipt = json.readTree(created.body());
    var item = receipt.get("item");
    assertEquals(get("/api/items/" + id), item);
    assertEquals(receipt.get("photos").get(second), item.get("cover"));
    assertEquals(receipt.get("photos").get(second), item.get("photos").get(0).get("id"));
    assertEquals(receipt.get("photos").get(first), item.get("photos").get(1).get("id"));
    assertArrayEquals(
        jpeg,
        request("GET", "/api/photos/" + item.get("cover").asText() + "/original", null).body());
    assertTrue(containsId(offline("/changes?after=" + originalCursor).get("items"), id));

    var nonmatching = new LinkedHashMap<>(payload);
    nonmatching.put("trashed", true);
    assertStatus(409, post(creation, nonmatching));
    var desktop = new LinkedHashMap<>(draft);
    desktop.put("version", 1);
    desktop.put("cover", item.get("cover").asText());
    desktop.put("name", "Asztali szerkesztés");
    assertStatus(200, save(desktop));
    assertEquals(receipt, json.readTree(post(creation, payload).body()));
    String trash = prefix + UUID.randomUUID();
    var transition =
        new LinkedHashMap<String, Object>(
            Map.of("format", 1, "device", device, "id", id, "version", 1, "trashed", true));
    assertStatus(409, post(trash, transition));
    transition.put("version", 2);
    assertStatus(200, post(trash, transition));
    assertStatus(200, post(trash, transition));
    assertTrue(containsId(get("/api/items?trash=true"), id));

    var moving = new LinkedHashMap<>(desktop);
    moving.put("version", 3);
    moving.put("actionId", "MOVE");
    moving.put("destination", legacyPlace);
    moving.put("executeMove", true);
    var move = new LinkedHashMap<>(payload);
    move.remove("uploads");
    move.put("draft", moving);
    move.put("version", 3);
    move.put("trashed", false);
    move.put("photoOrder", List.of(receipt.get("photos").get(second).asText()));
    move.put("removedPhotos", List.of(receipt.get("photos").get(first).asText()));
    var moved = post(prefix + UUID.randomUUID(), move);
    assertStatus(200, moved);
    var movedItem = json.readTree(moved.body()).get("item");
    assertEquals(6, movedItem.get("version").asLong());
    assertFalse(movedItem.get("trashed").asBoolean());
    assertEquals(1, movedItem.get("photos").size());
    assertEquals(legacyPlace, movedItem.get("location_id").asText());
    assertEquals(
        "MOVE", calendarPeriod("2026-11-29", "2026-11-30", id).get(0).get("type").asText());

    var selling = new LinkedHashMap<>(moving);
    selling.remove("executeMove");
    selling.remove("destination");
    selling.put("version", 6);
    selling.put("location", legacyPlace);
    selling.put("actionId", "SALE");
    selling.put("status", "SOLD");
    selling.put("soldDate", "2026-11-29");
    selling.put("actual", 12000);
    assertStatus(
        200,
        post(
            prefix + UUID.randomUUID(),
            Map.of("format", 1, "device", device, "id", id, "version", 6, "draft", selling)));
    assertEquals(
        "SALE", get("/api/calendar/facts/" + CalendarFacts.saleId(id)).get("type").asText());
  }

  @Test
  void offlineCursorIncludesLaterCommitFirstAndIgnoresRollback() throws Exception {
    var rowA = saved(draft());
    var rowB = saved(draft());
    var rowRollback = saved(draft());
    var firstId = UUID.fromString(rowA.get("id").asText());
    var secondId = UUID.fromString(rowB.get("id").asText());
    var abortedId = UUID.fromString(rowRollback.get("id").asText());
    String initial = offline("/snapshot?limit=1").get("cursor").asText();
    var ledger = context.getBean(Ledger.class);
    var transactions = new TransactionTemplate(context.getBean(PlatformTransactionManager.class));
    var staged = new CountDownLatch(1);
    var release = new CountDownLatch(1);
    try (var pool = Executors.newFixedThreadPool(2)) {
      var delayed =
          pool.submit(
              () ->
                  transactions.executeWithoutResult(
                      tx -> {
                        ledger.transition(firstId, rowA.get("version").asLong(), "trash");
                        staged.countDown();
                        await(release);
                      }));
      try {
        await(staged);
        var early =
            pool.submit(() -> ledger.transition(secondId, rowB.get("version").asLong(), "trash"));
        early.get(8, TimeUnit.SECONDS);
        var middle = offline("/changes?after=" + initial);
        assertEquals(1, middle.get("items").size());
        assertEquals(secondId.toString(), middle.get("items").get(0).get("id").asText());
        transactions.executeWithoutResult(
            tx -> {
              ledger.transition(abortedId, rowRollback.get("version").asLong(), "trash");
              tx.setRollbackOnly();
            });
        assertEquals(middle.get("cursor"), offline("/snapshot?limit=1").get("cursor"));
        release.countDown();
        delayed.get(8, TimeUnit.SECONDS);
        var last = offline("/changes?after=" + middle.get("cursor").asText());
        assertEquals(1, last.get("items").size());
        assertEquals(firstId.toString(), last.get("items").get(0).get("id").asText());
        assertTrue(last.get("items").get(0).get("trashed").asBoolean());
      } finally {
        release.countDown();
      }
    }
  }

  private static JsonNode offline(String route) throws Exception {
    var response = offlineResponse(route, accountId);
    assertStatus(200, response);
    assertTrue(response.headers().firstValue("Cache-Control").orElse("").contains("no-store"));
    return json.readTree(response.body());
  }

  private static HttpResponse<byte[]> offlineResponse(String route, String account)
      throws Exception {
    return http.send(
        HttpRequest.newBuilder(URI.create(origin + "/api/offline/v1" + route))
            .header("X-Otthontar-User", account)
            .GET()
            .build(),
        HttpResponse.BodyHandlers.ofByteArray());
  }

  private static Map<String, Object> moveItem(String origin) throws Exception {
    var item = draft();
    item.put("location", origin);
    var created = saved(item);
    return Map.of("id", created.get("id").asText(), "version", created.get("version").asLong());
  }

  private static Map<String, Object> movePlanInput(
      String origin, String destination, List<Map<String, Object>> items) {
    return Map.of(
        "id",
        UUID.randomUUID().toString(),
        "title",
        "Költözés",
        "origin",
        origin,
        "destination",
        destination,
        "items",
        items);
  }

  private static JsonNode moveResponse(HttpResponse<byte[]> response) {
    assertStatus(200, response);
    return json.readTree(response.body());
  }

  static Map<String, Object> calendarDraft(String type, String date, String itemId) {
    var draft = new LinkedHashMap<String, Object>();
    draft.put("id", UUID.randomUUID().toString());
    draft.put("title", "Esemény");
    draft.put("type", type);
    draft.put("status", "PLANNED");
    draft.put("plannedStart", date);
    if (itemId != null) draft.put("items", List.of(Map.of("itemId", itemId)));
    return draft;
  }

  static JsonNode createCalendar(Map<String, Object> draft) throws Exception {
    var saved = post("/api/calendar", draft);
    assertStatus(201, saved);
    return json.readTree(saved.body());
  }

  static JsonNode calendarPeriod(String from, String until, String item) throws Exception {
    return get("/api/calendar?from=" + from + "&until=" + until + "&itemId=" + item);
  }

  static int postUnchecked(String route, Object body) {
    try {
      return post(route, body).statusCode();
    } catch (Exception exception) {
      throw new IllegalStateException(exception);
    }
  }

  static Map<String, Object> draft() {
    var draft = new LinkedHashMap<String, Object>();
    draft.put("id", UUID.randomUUID().toString());
    draft.put("version", 0);
    draft.put("name", "Tárgy " + UUID.randomUUID());
    draft.put("description", "Leírás");
    draft.put("location", legacyPlace);
    draft.put("status", "KEEP");
    draft.put("actionId", "KEEP");
    return draft;
  }

  static String createPlace() throws Exception {
    String name = "Hely " + UUID.randomUUID();
    assertStatus(200, post("/api/places", Map.of("name", name)));
    return placeId(name);
  }

  static String placeId(String name) throws Exception {
    for (var place : get("/api/places"))
      if (name.equals(place.get("name").asText())) return place.get("id").asText();
    throw new AssertionError("Hiányzó helyszín: " + name);
  }

  static JsonNode actionNamed(String name) throws Exception {
    for (var action : get("/api/actions"))
      if (name.equals(action.get("name").asText())) return action;
    throw new AssertionError("Hiányzó művelet: " + name);
  }

  static boolean containsId(JsonNode rows, String id) {
    for (var row : rows) if (id.equals(row.get("id").asText())) return true;
    return false;
  }

  static JsonNode saved(Map<String, Object> draft, Upload... files) throws Exception {
    var response = save(draft, files);
    assertStatus(200, response);
    return json.readTree(response.body());
  }

  static HttpResponse<byte[]> save(Map<String, Object> draft, Upload... files) throws Exception {
    return saveWithOperation(draft, null, files);
  }

  static HttpResponse<byte[]> saveWithOperation(
      Map<String, Object> draft, String operation, Upload... files) throws Exception {
    return saveApproved(draft, operation, null, files);
  }

  static HttpResponse<byte[]> saveApproved(
      Map<String, Object> draft, String operation, JsonNode approval, Upload... files)
      throws Exception {
    return saveWithUploads(draft, operation, approval, null, files);
  }

  static HttpResponse<byte[]> saveWithUploads(
      Map<String, Object> draft,
      String operation,
      JsonNode approval,
      List<String> uploadedPhotos,
      Upload... files)
      throws Exception {
    String boundary = UUID.randomUUID().toString();
    var body = new ByteArrayOutputStream();
    body.write(
        ("--"
                + boundary
                + "\r\nContent-Disposition: form-data; name=\"draft\"\r\nContent-Type: application/json\r\n\r\n")
            .getBytes(StandardCharsets.UTF_8));
    body.write(json.writeValueAsBytes(draft));
    if (approval != null) {
      body.write(
          ("\r\n--"
                  + boundary
                  + "\r\nContent-Disposition: form-data; name=\"calendarApproval\"\r\nContent-Type: application/json\r\n\r\n")
              .getBytes(StandardCharsets.UTF_8));
      body.write(json.writeValueAsBytes(approval));
    }
    if (uploadedPhotos != null) {
      body.write(
          ("\r\n--"
                  + boundary
                  + "\r\nContent-Disposition: form-data; name=\"uploadedPhotos\"\r\nContent-Type: application/json\r\n\r\n")
              .getBytes(StandardCharsets.UTF_8));
      body.write(json.writeValueAsBytes(uploadedPhotos));
    }
    for (var file : files) {
      body.write(
          ("\r\n--"
                  + boundary
                  + "\r\nContent-Disposition: form-data; name=\"files\"; filename=\""
                  + file.filename()
                  + "\"\r\nContent-Type: image/jpeg\r\n\r\n")
              .getBytes(StandardCharsets.UTF_8));
      body.write(file.bytes());
    }
    body.write(("\r\n--" + boundary + "--\r\n").getBytes(StandardCharsets.UTF_8));
    var request =
        HttpRequest.newBuilder(URI.create(origin + "/api/items"))
            .timeout(Duration.ofSeconds(15))
            .header("Content-Type", "multipart/form-data; boundary=" + boundary)
            .header("X-Otthontar-Request", "1")
            .header(csrfHeader, csrfToken)
            .header("X-Otthontar-User", accountId);
    if (operation != null) request.header("X-Otthontar-Save-Id", operation);
    return http.send(
        request.POST(HttpRequest.BodyPublishers.ofByteArray(body.toByteArray())).build(),
        HttpResponse.BodyHandlers.ofByteArray());
  }

  @Test
  void lakberendezoKeepsProjectsPrivateAndSavesEachRevisionAtomically() throws Exception {
    String collection = "/api/lakberendezo/projects";
    String creationId = UUID.randomUUID().toString();
    var writer = Map.of(csrfHeader, csrfToken, "X-Otthontar-User", accountId);
    var original = lakbDocument(1600, 0, false);
    var create =
        Map.of(
            "creationId",
            creationId,
            "name",
            "Lakás A",
            "requestId",
            UUID.randomUUID().toString(),
            "plan",
            original);
    var response = post(collection, create);
    assertStatus(201, response);
    var created = json.readTree(response.body());
    String first = created.path("id").asText();
    String route = collection + "/" + first;
    assertNotEquals(creationId, first);
    var replay = post(collection, create);
    assertStatus(201, replay);
    assertEquals(created, json.readTree(replay.body()));
    assertEquals(1, get(route).path("revision").asLong());
    assertEquals(original, get(route).path("plan"));
    var another =
        post(
            collection,
            Map.of(
                "creationId",
                UUID.randomUUID().toString(),
                "name",
                "Lakás B",
                "requestId",
                UUID.randomUUID().toString(),
                "plan",
                original));
    assertStatus(201, another);
    String second = json.readTree(another.body()).path("id").asText();
    assertEquals(2, get(collection).size());

    var outsider =
        HttpClient.newBuilder()
            .cookieHandler(new CookieManager(null, CookiePolicy.ACCEPT_ALL))
            .build();
    var outsiderUser = "lakb-" + UUID.randomUUID();
    var password = UUID.randomUUID().toString();
    var encoder =
        context.getBean(org.springframework.security.crypto.password.PasswordEncoder.class);
    var account =
        context
            .getBean(AccountRepository.class)
            .saveAndFlush(new AccountEntity(outsiderUser, encoder.encode(password)));
    assertStatus(401, lakbHttp(outsider, "GET", route, null, Map.of()));
    var loginCsrf = json.readTree(lakbHttp(outsider, "GET", "/auth/csrf", null, Map.of()).body());
    var login =
        HttpRequest.newBuilder(URI.create(origin + "/login"))
            .header("Accept", "application/json")
            .header(loginCsrf.path("headerName").asText(), loginCsrf.path("token").asText())
            .header("Content-Type", "application/x-www-form-urlencoded")
            .POST(
                HttpRequest.BodyPublishers.ofString(
                    "username=" + outsiderUser + "&password=" + password))
            .build();
    assertStatus(204, outsider.send(login, HttpResponse.BodyHandlers.ofByteArray()));
    var session = json.readTree(lakbHttp(outsider, "GET", "/api/session", null, Map.of()).body());
    var otherHeaders =
        Map.of(
            session.path("headerName").asText(),
            session.path("token").asText(),
            "X-Otthontar-User",
            account.id);
    assertEquals(
        0, json.readTree(lakbHttp(outsider, "GET", collection, null, otherHeaders).body()).size());
    assertStatus(404, lakbHttp(outsider, "GET", route, null, otherHeaders));
    assertStatus(
        403, lakbHttp(outsider, "GET", collection, null, Map.of("X-Otthontar-User", accountId)));
    var competingA = lakbUpdate(1, lakbDocument(1600, 300, false));
    var competingB = lakbUpdate(1, lakbDocument(1600, 400, false));
    assertStatus(404, lakbHttp(outsider, "PUT", route, competingA, otherHeaders));
    assertStatus(
        409,
        lakbHttp(
            outsider,
            "PUT",
            route,
            competingA,
            Map.of(
                session.path("headerName").asText(),
                session.path("token").asText(),
                "X-Otthontar-User",
                accountId)));
    var own = lakbHttp(outsider, "POST", collection, create, otherHeaders);
    assertStatus(201, own);
    String outsiderId = json.readTree(own.body()).path("id").asText();
    assertNotEquals(first, outsiderId);
    assertStatus(404, request("GET", collection + "/" + outsiderId, null));

    try (var pool = Executors.newVirtualThreadPerTaskExecutor()) {
      var left = pool.submit(() -> lakbHttp(http, "PUT", route, competingA, writer));
      var right = pool.submit(() -> lakbHttp(http, "PUT", route, competingB, writer));
      var codes = List.of(left.get().statusCode(), right.get().statusCode());
      assertTrue(codes.contains(200) && codes.contains(409), codes.toString());
      var winner = codes.getFirst() == 200 ? competingA : competingB;
      assertStatus(200, request("PUT", route, winner));
      assertEquals(2, get(route).path("revision").asLong());
      assertEquals(winner.get("plan"), get(route).path("plan"));
    }
    var overhang = lakbDocument(300, 0, true);
    assertStatus(422, request("PUT", route, lakbUpdate(2, lakbDocument(300, 0, false))));
    assertStatus(200, request("PUT", route, lakbUpdate(2, overhang)));
    assertEquals(overhang, get(route).path("plan"));
    assertStatus(200, request("PUT", route, lakbUpdate(3, original)));
    assertEquals(4, get(route).path("revision").asLong());
    assertEquals(original, get(route).path("plan"));
    assertEquals(original, get(collection + "/" + second).path("plan"));
    var versionTwo = (tools.jackson.databind.node.ObjectNode) original.deepCopy();
    versionTwo.put("version", 2);
    versionTwo.set(
        "fixtures",
        json.valueToTree(
            List.of(
                Map.of(
                    "id", "socket", "type", "outlet", "wallId", "w", "offset", 100, "side", 1,
                    "height", 250))));
    var firstFurniture =
        (tools.jackson.databind.node.ObjectNode)
            versionTwo.path("variants").get(0).path("furniture").get(0);
    firstFurniture.put("flipX", true);
    firstFurniture.put("locked", true);
    firstFurniture.put("height", 850);
    firstFurniture.set(
        "zones",
        json.valueToTree(
            List.of(Map.of("name", "Fiók", "x", -50, "y", 200, "width", 200, "depth", 100))));
    assertStatus(200, request("PUT", route, lakbUpdate(4, versionTwo)));
    assertEquals(versionTwo, get(route).path("plan"));
    var invalid = (tools.jackson.databind.node.ObjectNode) versionTwo.deepCopy();
    ((tools.jackson.databind.node.ObjectNode) invalid.path("fixtures").get(0))
        .put("wallId", "missing");
    assertStatus(422, request("PUT", route, lakbUpdate(5, invalid)));
    assertEquals(versionTwo, get(route).path("plan"));

    String templates = collection + "/templates", template = templates + "/" + UUID.randomUUID();
    var shape =
        Map.of(
            "name",
            "Szék",
            "points",
            firstFurniture.path("points"),
            "height",
            850,
            "zones",
            firstFurniture.path("zones"));
    assertStatus(200, request("PUT", template, shape));
    assertEquals(json.valueToTree(shape), get(templates).get(0).path("shape"));
    assertEquals(
        0, json.readTree(lakbHttp(outsider, "GET", templates, null, otherHeaders).body()).size());
    var otherShape = Map.of("name", "Saját szék", "points", firstFurniture.path("points"));
    assertStatus(200, lakbHttp(outsider, "PUT", template, otherShape, otherHeaders));
    assertEquals("Szék", get(templates).get(0).path("shape").path("name").asText());
    assertStatus(204, lakbHttp(outsider, "DELETE", template, null, otherHeaders));
    assertEquals(1, get(templates).size());
    assertStatus(422, request("PUT", template, Map.of("name", "Hibás", "points", List.of())));
    assertStatus(204, request("DELETE", template, null));
    assertEquals(0, get(templates).size());
    assertEquals(200, request("GET", "/lakberendezo/", null).statusCode());
    assertEquals(200, request("GET", "/leltar", null).statusCode());
  }

  private static Map<String, Object> lakbUpdate(long expected, JsonNode plan) {
    return Map.of(
        "name",
        "Lakás A",
        "expectedRevision",
        expected,
        "requestId",
        UUID.randomUUID().toString(),
        "plan",
        plan);
  }

  private static JsonNode lakbDocument(int length, int x, boolean overhang) {
    var window =
        new LinkedHashMap<String, Object>(
            Map.of("id", "o", "wallId", "w", "type", "window", "offset", 200, "width", 500));
    if (overhang) window.put("overhang", true);
    var shape =
        List.of(
            Map.of("x", 0, "y", 0),
            Map.of("x", 200, "y", 0),
            Map.of("x", 200, "y", 200),
            Map.of("x", 0, "y", 200));
    var furniture1 =
        Map.of("id", "chair", "name", "Szék", "x", x, "y", 500, "rotation", 0, "points", shape);
    var furniture2 =
        Map.of("id", "chair", "name", "Szék", "x", 400, "y", 500, "rotation", 35, "points", shape);
    return json.valueToTree(
        Map.of(
            "version",
            1,
            "nodes",
            List.of(Map.of("id", "a", "x", 0, "y", 0), Map.of("id", "b", "x", length, "y", 0)),
            "walls",
            List.of(Map.of("id", "w", "start", "a", "end", "b", "thickness", 120)),
            "openings",
            List.of(window),
            "variants",
            List.of(
                Map.of("id", "n1", "name", "N1", "furniture", List.of(furniture1)),
                Map.of("id", "n2", "name", "N2", "furniture", List.of(furniture2)))));
  }

  private static HttpResponse<byte[]> lakbHttp(
      HttpClient client, String method, String path, Object body, Map<String, String> headers)
      throws Exception {
    var request = HttpRequest.newBuilder(URI.create(origin + path)).timeout(Duration.ofSeconds(15));
    headers.forEach(request::header);
    if (body != null) request.header("Content-Type", "application/json");
    if (!method.equals("GET")) request.header("X-Otthontar-Request", "1");
    return client.send(
        request
            .method(
                method,
                body == null
                    ? HttpRequest.BodyPublishers.noBody()
                    : HttpRequest.BodyPublishers.ofByteArray(json.writeValueAsBytes(body)))
            .build(),
        HttpResponse.BodyHandlers.ofByteArray());
  }

  static JsonNode get(String route) throws Exception {
    var response = request("GET", route, null);
    assertStatus(200, response);
    return json.readTree(response.body());
  }

  static HttpResponse<byte[]> post(String route, Object body) throws Exception {
    return request("POST", route, body);
  }

  static HttpResponse<byte[]> request(String method, String route, Object body) throws Exception {
    var builder =
        HttpRequest.newBuilder(URI.create(origin + route)).timeout(Duration.ofSeconds(15));
    if (body != null) builder.header("Content-Type", "application/json");
    if (!method.equals("GET"))
      builder
          .header("X-Otthontar-Request", "1")
          .header(csrfHeader, csrfToken)
          .header("X-Otthontar-User", accountId);
    return http.send(
        builder
            .method(
                method,
                body == null
                    ? HttpRequest.BodyPublishers.noBody()
                    : HttpRequest.BodyPublishers.ofByteArray(json.writeValueAsBytes(body)))
            .build(),
        HttpResponse.BodyHandlers.ofByteArray());
  }

  static void assertStatus(int expected, HttpResponse<byte[]> response) {
    assertEquals(
        expected, response.statusCode(), () -> new String(response.body(), StandardCharsets.UTF_8));
  }

  static TransactionTemplate transaction() {
    return new TransactionTemplate(context.getBean(PlatformTransactionManager.class));
  }

  static long fileCount() throws IOException {
    try (var paths = Files.list(photoRoot)) {
      return paths.count();
    }
  }

  static Connection connection() throws SQLException {
    return DriverManager.getConnection(databaseUrl, databaseUser, databasePassword);
  }

  static List<Map<String, Object>> rows(String query) throws SQLException {
    try (var connection = connection();
        var statement = connection.createStatement();
        var result = statement.executeQuery(query)) {
      var rows = new ArrayList<Map<String, Object>>();
      var metadata = result.getMetaData();
      while (result.next()) {
        var row = new LinkedHashMap<String, Object>();
        for (int column = 1; column <= metadata.getColumnCount(); column++) {
          Object value = result.getObject(column);
          if (value instanceof java.sql.Date date) value = date.toLocalDate().toString();
          row.put(metadata.getColumnLabel(column), value);
        }
        rows.add(row);
      }
      return rows;
    }
  }

  static Map<String, String> schema() throws SQLException {
    var schema = new LinkedHashMap<String, String>();
    try (var connection = connection();
        var statement = connection.createStatement()) {
      for (String table : List.of("location", "item", "photo", "item_action", "file_cleanup")) {
        try (var result = statement.executeQuery("show create table " + table)) {
          assertTrue(result.next());
          schema.put(
              table,
              result
                  .getString(2)
                  .replace(",\n  KEY `ix_item_sale_calendar` (`status`,`sold_date`)", ""));
        }
      }
    }
    return schema;
  }

  static Upload upload(String filename) {
    return new Upload(filename, jpeg);
  }

  record Upload(String filename, byte[] bytes) implements MultipartFile {
    public String getName() {
      return "files";
    }

    public String getOriginalFilename() {
      return filename;
    }

    public String getContentType() {
      return "image/jpeg";
    }

    public boolean isEmpty() {
      return bytes.length == 0;
    }

    public long getSize() {
      return bytes.length;
    }

    public byte[] getBytes() {
      return bytes;
    }

    public InputStream getInputStream() {
      return new ByteArrayInputStream(bytes);
    }

    public void transferTo(File destination) throws IOException {
      Files.write(destination.toPath(), bytes);
    }
  }
}
