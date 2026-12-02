#!/usr/bin/env python3
"""Read-only checks for one Otthontár installation."""
import argparse
from datetime import date, timedelta
from hashlib import file_digest, sha256
from http.client import HTTPException
from http.cookiejar import CookieJar, DefaultCookiePolicy
import json
import os
from pathlib import Path
import re
import stat
import subprocess
import sys
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode, urlsplit
from urllib.request import HTTPRedirectHandler, HTTPCookieProcessor, ProxyHandler, Request, build_opener
from uuid import UUID, uuid4

REPO = Path(__file__).resolve().parents[1]
INVENTORY_URL = "http://127.0.0.1:18740/otthontar"
IMAGING_URL = "http://127.0.0.1:18741"


class CheckError(Exception):
    pass


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def digest(path):
    with open(path, "rb") as stream:
        return file_digest(stream, "sha256").hexdigest()


def checked_origin(value):
    parts = urlsplit(value)
    if (not parts.hostname or parts.username is not None or parts.password is not None
            or parts.query or parts.fragment or any(p in (".", "..") for p in parts.path.split("/"))
            or not re.fullmatch(r"(?:/[A-Za-z0-9_-]+)*/?", parts.path)
            or not (parts.scheme == "https"
                    or parts.scheme == "http" and parts.hostname in ("127.0.0.1", "::1", "localhost"))):
        raise CheckError("A próba címe HTTPS vagy helyi loopback HTTP legyen.")
    return value.rstrip("/")


def read_probe_config(path):
    permissions = path.lstat()
    if (not stat.S_ISREG(permissions.st_mode) or permissions.st_uid != os.getuid()
            or permissions.st_mode & 0o077):
        raise CheckError("A próbakonfiguráció saját 600-as fájl legyen.")
    data = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(data, dict) or not all(isinstance(data.get(key), str) and data[key]
                                              for key in ("username", "password")):
        raise CheckError("A próbakonfigurációból hiányzik a fiók.")
    return dict(data, origin=checked_origin(data["origin"]),
                item=str(UUID(data["item"])), photo=str(UUID(data["photo"])))


class Probe:
    def __init__(self, origin):
        self.origin = checked_origin(origin)
        # HTTP is accepted only for loopback. Keep the server's Secure cookie setting
        # and carry its session inside this origin-bound, redirect-free probe.
        policy = DefaultCookiePolicy(secure_protocols=("https", "http"))
        self.client = build_opener(ProxyHandler({}), NoRedirect(), HTTPCookieProcessor(CookieJar(policy)))

    def request(self, path, *, status=200, data=None, headers=None, image=False):
        req = Request(self.origin + path, data=data, headers=headers or {})
        try:
            response = self.client.open(req, timeout=15)
        except HTTPError as error:
            response = error
        except (URLError, OSError):
            raise CheckError("Nem elérhető az alkalmazás.") from None
        try:
            with response:
                if response.status != status:
                    raise CheckError(f"Várt HTTP {status}, kapott HTTP {response.status}.")
                if image:
                    head = response.read(3)
                    if response.headers.get_content_type() != "image/jpeg" or head != b"\xff\xd8\xff":
                        raise CheckError("A kép válasza nem érvényes JPEG.")
                    image_hash = sha256(head)
                    while block := response.read(65536):
                        image_hash.update(block)
                    return image_hash.hexdigest()
                if status == 200:
                    return json.load(response)
                return None
        except (HTTPException, OSError):
            raise CheckError("Megszakadt az alkalmazás válasza.") from None

    def sign_in(self, username, password, expected=204):
        token = self.request("/auth/csrf")
        self.request("/login", status=expected,
                     data=urlencode({"username": username, "password": password}).encode(),
                     headers={"Accept": "application/json", token["headerName"]: token["token"]})


def probe_application(config, expected_hashes=None):
    item, photo = config["item"], config["photo"]
    photo_url = f"/api/photos/{photo}"
    step = "védelem"
    try:
        anonymous = Probe(config["origin"])
        for path in ("/api/items", f"{photo_url}/original", f"{photo_url}/small"):
            anonymous.request(path, status=401)
        step = "elutasított bejelentkezés"
        anonymous.sign_in("otthontar-proba-" + uuid4().hex, uuid4().hex, expected=401)
        step = "belépés"
        app = Probe(config["origin"])
        app.sign_in(config["username"], config["password"])
        if app.request("/api/session")["username"] != config["username"]:
            raise CheckError("A munkamenet másik fiókhoz tartozik.")
        step = "leltár és kép összerendelése"
        detail = app.request(f"/api/items/{item}")
        if (detail.get("id") != item
                or photo not in {entry["id"] for entry in detail["photos"]}):
            raise CheckError("A kép nem a megadott tárgy mentett fényképe.")
        step = "naptár"
        today = date.today()
        period = f"from={today.isoformat()}&until={(today + timedelta(days=1)).isoformat()}"
        if not isinstance(app.request("/api/calendar?" + period), list):
            raise CheckError("A naptárválasz érvénytelen.")
        for size in ("original", "small"):
            step = "eredeti kép" if size == "original" else "előnézet"
            actual = app.request(f"{photo_url}/{size}", image=True)
            if expected_hashes and actual != expected_hashes[size]:
                raise CheckError("A kiszolgált kép eltér a mentésben ellenőrzött fájltól.")
    except CheckError as error:
        raise CheckError(f"Sikertelen próba ({step}). {error}") from None
    except (ValueError, KeyError, TypeError, OSError):
        raise CheckError(f"Sikertelen próba ({step}). Érvénytelen vagy megszakadt válasz.") from None


def systemd_value(unit, key):
    result = subprocess.run(["systemctl", "--user", "show", unit, "-p", key, "--value"],
                            capture_output=True, text=True, timeout=10)
    if result.returncode:
        raise CheckError(f"A szolgáltatás állapota nem kérhető le ({unit}).")
    return result.stdout.strip()


def process_start(pid):
    state = Path(f"/proc/{pid}/stat").read_text()
    return state.rsplit(")", 1)[1].split()[19]


def running_jar(pid, jar):
    process = Path(f"/proc/{pid}")
    args = (process / "cmdline").read_bytes().split(b"\0")
    if os.fsencode(jar) not in args or b"-jar" not in args:
        raise CheckError("A folyamat indítási adatai eltérnek a várt JAR-tól.")
    for fd in (process / "fd").iterdir():
        try:
            target = os.readlink(fd).removesuffix(" (deleted)")
        except FileNotFoundError:
            continue
        if target == str(jar):
            return digest(fd)
    raise CheckError("A futó JAR bájtjai nem ellenőrizhetők.")


def deployment_status(repo):
    output = {"inventory": {}, "imaging": {}}
    started = {}
    for module, url in (("inventory", INVENTORY_URL), ("imaging", IMAGING_URL)):
        data = output[module]
        unit = f"otthontar-{module}.service"
        data["active"] = systemd_value(unit, "ActiveState") == "active"
        pid = int(systemd_value(unit, "MainPID") or 0)
        if not data["active"] or pid <= 0:
            continue
        try:
            data["healthy"] = Probe(url).request("/actuator/health")["status"] == "UP"
        except (CheckError, KeyError, TypeError, ValueError):
            data["healthy"] = False
        try:
            began = process_start(pid)
            hashed = running_jar(pid, repo / module / "target" / f"{module}-1.0.0.jar")
            data.update(pid=pid, sha256=hashed)
            started[module] = began
        except (CheckError, OSError, IndexError):
            data["artifact"] = "unverified"
    inventory, imaging = output["inventory"], output["imaging"]
    if "pid" in inventory:
        inventory["database"] = "unverified"
        try:
            live = Probe(INVENTORY_URL).request("/actuator/otthontar-status")
            if live["pid"] == inventory["pid"]:
                inventory.update({key: live[key] for key in (
                    "profiles", "databaseVersion", "flywayVersion", "pendingMigrations", "migrationFailed")})
                del inventory["database"]
        except (CheckError, KeyError, TypeError, ValueError):
            pass
    for module, began in started.items():
        data = output[module]
        try:
            stable = (str(data["pid"]) == systemd_value(f"otthontar-{module}.service", "MainPID")
                      and process_start(data["pid"]) == began)
        except (OSError, CheckError, IndexError):
            stable = False
        if not stable:
            data.clear()
            data["artifact"] = "changed-during-check"
    output["commit"] = "unverified"
    if all("sha256" in output[module] for module in ("inventory", "imaging")):
        record = repo / ".local/ubuntu/releases" / (inventory["sha256"] + "." + imaging["sha256"])
        try:
            commit = record.read_text().strip()
            if re.fullmatch(r"[a-f0-9]{40}|[a-f0-9]{64}", commit):
                output["commit"] = commit
        except OSError:
            pass
    return output


def backup_status(directory):
    timer, unit = "otthontar-backup.timer", "otthontar-backup.service"
    archives = sorted(p.name for p in directory.iterdir() if p.is_file() and not p.is_symlink()
                      and re.fullmatch(r"otthontar-\d{8}T\d{6}Z-\d+\.tar\.age", p.name))
    return {"timer": systemd_value(timer, "ActiveState") == "active",
            "lastTrigger": systemd_value(timer, "LastTriggerUSec"),
            "lastServiceStart": systemd_value(unit, "ExecMainStartTimestamp"),
            "lastServiceExit": systemd_value(unit, "ExecMainExitTimestamp"),
            "result": systemd_value(unit, "Result"),
            "latestArchive": archives[-1] if archives else None}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="action", required=True)
    sub.add_parser("status")
    for action in ("smoke", "check-config"):
        probe = sub.add_parser(action)
        probe.add_argument("config", type=Path)
        probe.add_argument("--local", action="store_true")
    sub.add_parser("backup-status").add_argument("directory", type=Path)
    args = parser.parse_args()
    try:
        if args.action == "status":
            result = deployment_status(REPO)
            print(json.dumps(result, ensure_ascii=False))
            if not all(row.get("active") and row.get("healthy")
                       for row in (result["inventory"], result["imaging"])):
                return 1
            runtime = result["inventory"]
            return 0 if (result["commit"] != "unverified" and runtime.get("pendingMigrations") == 0
                         and runtime.get("migrationFailed") is False
                         and runtime.get("databaseVersion") not in (None, "unknown")
                         and runtime["flywayVersion"] not in ("disabled", "empty")) else 2
        if args.action == "backup-status":
            print(json.dumps(backup_status(args.directory), ensure_ascii=False))
        else:
            config = read_probe_config(args.config)
            if args.local and config["origin"] != INVENTORY_URL:
                raise CheckError("A frissítő próbacíme az Ubuntu helyi Inventory címe legyen.")
            if args.action == "smoke":
                probe_application(config)
                print("Funkciópróba sikeres: védelem, belépés, leltár, naptár, eredeti és előnézet.")
    except CheckError as error:
        print(error, file=sys.stderr)
        return 1
    except (OSError, ValueError, KeyError, TypeError, subprocess.SubprocessError):
        print("A próba nem futtatható. Ellenőrizd a környezetet vagy a konfigurációt.", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
