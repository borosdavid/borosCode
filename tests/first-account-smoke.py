"""Run the packaged CLI, inventory and imaging against a fresh local MySQL test database."""
import base64
from contextlib import contextmanager
import errno
from http.cookiejar import CookieJar
from pathlib import Path
import json
import os
import pty
import re
import select
import socket
import subprocess
import sys
import tempfile
import time
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import HTTPCookieProcessor, ProxyHandler, Request, build_opener
from uuid import uuid4


ROOT = Path(__file__).resolve().parents[1]
INVENTORY = ROOT / "inventory/target/inventory-1.0.0.jar"
IMAGING = ROOT / "imaging/target/imaging-1.0.0.jar"
JAVA = str(Path(os.environ["JAVA_HOME"]) / "bin/java") if "JAVA_HOME" in os.environ else "java"
FIXTURE_JPEG = base64.b64decode(
    "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRof"
    "Hh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwh"
    "MjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAAR"
    "CAADAAQDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAP/xAAUEAEAAAAAAAAAAAAAAAA"
    "AAAAA/8QAFAEBAAAAAAAAAAAAAAAAAAAABf/EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAMAwEAA"
    "hEDEQA/AJAGBb//2Q=="
)


def check(condition, message):
    if not condition:
        raise AssertionError(message)


@contextmanager
def child(command, **kwargs):
    process = subprocess.Popen(command, **kwargs)
    try:
        yield process
    finally:
        if process.poll() is None:
            process.terminate()
            try:
                process.wait(timeout=12)
            except subprocess.TimeoutExpired:
                process.kill()
                process.wait()


def first_account(env, directory, username, password):
    """Give the real CLI a terminal so System.console() reads the generated password."""
    master, slave = pty.openpty()
    try:
        with child(
            [JAVA, "-Dfile.encoding=UTF-8", "-jar", str(INVENTORY), "account", "create", username],
            cwd=directory, env=env, stdin=slave, stdout=slave, stderr=slave,
        ) as process:
            os.close(slave)
            slave = None
            output = b""
            pending = ["Jelszó: ".encode(), "Jelszó újra: ".encode()]
            search_from = 0
            deadline = time.monotonic() + 75
            while time.monotonic() < deadline:
                if not select.select([master], [], [], 0.2)[0]:
                    continue
                try:
                    chunk = os.read(master, 8192)
                except OSError as ex:
                    if ex.errno != errno.EIO:  # Linux reports PTY closure as EIO.
                        raise
                    break
                if not chunk:
                    break
                output += chunk
                while pending and (offset := output.find(pending[0], search_from)) != -1:
                    search_from = offset + len(pending.pop(0))
                    os.write(master, password.encode() + b"\n")
            else:
                raise TimeoutError("First-account CLI did not finish.")
            result = process.wait(timeout=5)
            check(password.encode() not in output, "The CLI echoed the generated password.")
            if result or pending:
                raise AssertionError("The first-account CLI failed:\n" + output.decode(errors="replace")[-4000:])
    finally:
        os.close(master)
        if slave is not None:
            os.close(slave)


def free_port():
    with socket.socket() as listener:
        listener.bind(("127.0.0.1", 0))
        return listener.getsockname()[1]


def request(client, origin, path, *, data=None, headers=None, expected=200):
    req = Request(origin + path, data=data, headers=headers or {})
    try:
        response = client.open(req, timeout=5)
    except HTTPError as error:
        response = error
    with response:
        check(response.status == expected, f"{req.get_method()} {path}: expected {expected}, got {response.status}")
        return response.read()


def login(client, origin, username, password):
    token = json.loads(request(client, origin, "/auth/csrf"))
    request(
        client, origin, "/login",
        data=urlencode({"username": username, "password": password}).encode(),
        headers={"Accept": "application/json", token["headerName"]: token["token"]},
        expected=204,
    )
    session = json.loads(request(client, origin, "/api/session"))
    check(session["username"] == username, "The session does not belong to the newly created account.")
    return {
        session["headerName"]: session["token"],
        "X-Otthontar-User": session["id"],
        "X-Otthontar-Request": "1",
    }


@contextmanager
def service(jar, port, directory, env):
    origin = f"http://127.0.0.1:{port}" + env.get("APP_CONTEXT_PATH", "")
    with tempfile.TemporaryFile() as log, child(
        [JAVA, "-Xmx256m", "-Djava.awt.headless=true", "-jar", str(jar), f"--server.port={port}"],
        cwd=directory, env=env, stdout=log, stderr=subprocess.STDOUT,
    ) as process:
        probe = build_opener(ProxyHandler({}))
        try:
            healthy = False
            for _ in range(150):
                if process.poll() is not None:
                    break
                try:
                    with probe.open(origin + "/actuator/health", timeout=1) as response:
                        healthy = json.load(response)["status"] == "UP"
                except (URLError, TimeoutError):
                    pass
                if healthy:
                    break
                time.sleep(0.2)
            if not healthy:
                raise RuntimeError(f"{jar.name} did not become healthy.")
            yield origin
        except Exception:
            log.seek(max(0, log.seek(0, os.SEEK_END) - 6000))
            print(f"{jar.name} log:\n{log.read().decode(errors='replace')}", flush=True)
            raise


def save_fixture(client, origin, headers):
    request(client, origin, "/api/places", data=b'{"name":"Smoke test location"}',
            headers={**headers, "Content-Type": "application/json"})
    places = json.loads(request(client, origin, "/api/places"))
    item_id = str(uuid4())
    draft = json.dumps({
        "id": item_id, "version": 0, "name": "Smoke test item", "description": "",
        "location": places[0]["id"], "status": "KEEP", "cover": "new:0", "actionId": "KEEP",
    }).encode()
    boundary = uuid4().hex
    body = (
        f'--{boundary}\r\nContent-Disposition: form-data; name="draft"\r\n'
        'Content-Type: application/json\r\n\r\n'
    ).encode() + draft + (
        f'\r\n--{boundary}\r\nContent-Disposition: form-data; name="files"; filename="fixture.jpg"\r\n'
        'Content-Type: image/jpeg\r\n\r\n'
    ).encode() + FIXTURE_JPEG + f"\r\n--{boundary}--\r\n".encode()
    saved = json.loads(request(
        client, origin, "/api/items", data=body, headers={
            **headers, "Content-Type": f"multipart/form-data; boundary={boundary}",
            "X-Otthontar-Save-Id": str(uuid4()),
        },
    ))
    check(saved["id"] == item_id and len(saved["photos"]) == 1, "The photo save did not succeed.")
    return item_id, saved["cover"]


def main():
    # Only the explicitly selected local fixture schema is reachable from either JAR.
    db_url = os.environ["OTTHONTAR_SMOKE_DB_URL"]
    check(re.fullmatch(r"jdbc:mysql://127\.0\.0\.1:[0-9]+/inventory_jpa_test_cli", db_url),
          "Use a fresh loopback inventory_jpa_test_cli database.")
    env = {
        name: os.environ[name] for name in ("PATH", "LANG", "LC_ALL") if name in os.environ
    }
    env.update(
        SPRING_DATASOURCE_URL=db_url,
        SPRING_DATASOURCE_USERNAME=os.environ["OTTHONTAR_SMOKE_DB_USER"],
        SPRING_DATASOURCE_PASSWORD=os.environ["OTTHONTAR_SMOKE_DB_PASSWORD"],
        SPRING_MAIN_BANNER_MODE="off",
        LOGGING_LEVEL_ROOT="WARN",
        SESSION_COOKIE_SECURE="false",
    )
    check(INVENTORY.is_file() and IMAGING.is_file(), "Package both JARs before running the smoke test.")
    username = "smoke-" + uuid4().hex[:12]
    password = uuid4().hex
    with tempfile.TemporaryDirectory(prefix="otthontar-smoke-") as directory:
        first_account(env, directory, username, password)
        print("OK: created the first account with the packaged CLI and hidden terminal input")
        with service(IMAGING, free_port(), directory, env) as imaging:
            web_env = {**env, "IMAGING_URL": imaging, "PHOTO_DIR": str(Path(directory) / "photos")}
            port = free_port()
            context_path = os.environ.get("OTTHONTAR_SMOKE_CONTEXT_PATH", "")
            web_env.update(APP_CONTEXT_PATH=context_path, APP_UPLOAD_MAX_REQUEST_SIZE="90MB")
            with service(INVENTORY, port, directory, web_env) as origin:
                client = build_opener(ProxyHandler({}), HTTPCookieProcessor(CookieJar()))
                sys.path.insert(0, str(ROOT / "scripts"))
                from otthontar_ops import Probe, digest, probe_application, running_jar

                status = json.loads(request(client, origin, "/actuator/otthontar-status"))
                check(set(status) == {"pid", "profiles", "databaseVersion", "flywayVersion",
                                      "pendingMigrations", "migrationFailed"}, "Unexpected operator status fields.")
                check(status["profiles"] == ["default"] and status["databaseVersion"]
                      and status["flywayVersion"] and status["pendingMigrations"] == 0
                      and not status["migrationFailed"], "Unexpected DB, profile or schema state.")
                check(running_jar(status["pid"], INVENTORY) == digest(INVENTORY),
                      "The observed JAR differs from the packaged Inventory JAR.")
                request(client, origin, "/api/items", expected=401)
                request(client, origin, "/api/offline/v1/snapshot", expected=401)
                login_page = request(client, origin, "/leltar").decode()
                check(f'action="{context_path}/login"' in login_page, "The login form left the app path.")
                headers = login(client, origin, username, password)
                inventory_page = request(client, origin, "/leltar/beallitasok").decode()
                check(f'data-app-root="{context_path}/"' in inventory_page, "Wrong client URL base.")
                check('data-upload-limit-mib="90"' in inventory_page, "Wrong upload limit.")
                check(f'href="{context_path}/leltar/naptar"' in inventory_page,
                      "The inventory calendar link left the app path.")
                calendar_page = request(client, origin, "/leltar/naptar").decode()
                check('id="calendar-form"' in calendar_page, "The calendar route did not render the calendar.")
                for extension, marker in (("js", b"AccountAuth"), ("css", b".calendar-table")):
                    asset = re.search(r'"' + re.escape(context_path) +
                                      r'(/leltar/assets/calendar-[0-9a-f]{32}\.' + extension + r')"',
                                      calendar_page)
                    check(asset is not None, f"Missing content-versioned calendar {extension} path.")
                    check(marker in request(client, origin, asset.group(1)),
                          f"The calendar {extension} resource could not be read.")
                move_page = request(client, origin, "/leltar/koltozesi-tervek").decode()
                move_asset = re.search(r'"' + re.escape(context_path) +
                                       r'(/leltar/assets/move-plans-[0-9a-f]{32}\.js)"', move_page)
                check(move_asset and b"saveGroups" in request(client, origin, move_asset.group(1)),
                      "The versioned move planner could not be reached.")
                print("OK: calendar page and content-versioned assets under the application path")
                offline_page = request(build_opener(ProxyHandler({})), origin, "/offline.html").decode()
                check('data-offline-shell="true"' in offline_page and 'id="logout-form"' not in offline_page,
                      "The shared shell must work anonymously and contain no logout token.")
                check(f'href="{context_path}/leltar"' in offline_page, "The offline page left the app path.")
                offline_asset = re.search(r'"' + re.escape(context_path) +
                                          r'(/leltar/assets/offline-inventory-[0-9a-f]{32}\.js)"', offline_page)
                check(offline_asset and b"OfflineInventoryStore" in
                      request(build_opener(ProxyHandler({})), origin, offline_asset.group(1)),
                      "The offline fallback cannot load its content-versioned public script.")
                manifest = json.loads(request(client, origin, "/manifest.webmanifest"))
                check(manifest["start_url"] == "./leltar", "The manifest start URL left the app path.")
                empty = json.loads(request(client, origin, "/api/offline/v1/snapshot", headers=headers))
                item_id, photo_id = save_fixture(client, origin, headers)
                updated = json.loads(request(client, origin, "/api/offline/v1/changes?after=" + empty["cursor"],
                                             headers=headers))
                item = next((row for row in updated["items"] if row["id"] == item_id), None)
                check(item and item["photos"][0]["id"] == photo_id,
                      "The offline change did not include the new item and its preview ID.")
                online = json.loads(request(client, origin, f"/api/items/{item_id}"))
                photo_path = f"/api/photos/{photo_id}/original"
                req = Request(origin + photo_path + "?download=true")
                with client.open(req, timeout=5) as downloaded:
                    check(downloaded.headers["Content-Disposition"].startswith("attachment"),
                          "The original should download as a file.")
                    check("no-store" in downloaded.headers["Cache-Control"],
                          "The original should not survive in the HTTP cache.")
                    length = len(downloaded.read())
                check(item["photos"][0]["originalBytes"] == online["photos"][0]["originalBytes"] == length,
                      "Both views should show the byte size of the original file.")
                check(request(client, origin, f"/api/photos/{photo_id}/small").startswith(b"\xff\xd8"),
                      "Imaging did not produce a JPEG preview.")
            with service(INVENTORY, port, directory, dict(web_env, SESSION_COOKIE_SECURE="true")) as origin:
                request(client, origin, "/api/items", expected=401)
                probe_application({"origin": origin, "username": username, "password": password,
                                   "item": item_id, "photo": photo_id})
                client = Probe(origin).client
                login(client, origin, username, password)
                saved = json.loads(request(client, origin, f"/api/items/{item_id}"))
                check(saved["cover"] == photo_id, "The cover did not persist across the restart.")
                check(request(client, origin, f"/api/photos/{photo_id}/original") == FIXTURE_JPEG,
                      "The original photo did not persist across the restart.")
        print("OK: real HTTP login, photo upload, thumbnail and restart persistence")


if __name__ == "__main__":
    main()
