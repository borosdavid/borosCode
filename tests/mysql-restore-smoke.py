"""Restore an isolated 9.7.4 application fixture into the 26.10 CI container."""
from datetime import datetime, timezone
from hashlib import file_digest, sha256
from http.cookiejar import CookieJar
import json
import os
from pathlib import Path
import runpy
import shutil
import subprocess
import sys
import tarfile
import tempfile
from urllib.request import HTTPCookieProcessor, ProxyHandler, build_opener
from uuid import uuid4


schema = "inventory_jpa_test_restore"
lakb_api = "/api/lakberendezo/projects"
helpers = runpy.run_path(str(Path(__file__).with_name("first-account-smoke.py")))


def mysql(container, command, *, data=None):
    return subprocess.run(
        ["docker", "exec", "-i", "-e", "MYSQL_PWD", container, *command],
        env={**os.environ, "MYSQL_PWD": os.environ["OTTHONTAR_SMOKE_DB_PASSWORD"]},
        input=data, stdout=subprocess.PIPE, check=True,
    ).stdout


def query(container, sql):
    return mysql(container, ["mysql", "-uroot", "--batch", "--skip-column-names", "-e", sql])


def database(port):
    return f"jdbc:mysql://127.0.0.1:{int(port)}/{schema}"


def verify_encrypted_restore(source, photos, directory, config):
    directory = Path(directory)
    prior = os.environ.get("OTTHONTAR_PREVIOUS_INVENTORY_JAR")
    assert prior, "The encrypted restore proof needs the previous Inventory JAR."
    tree = directory / "snapshot"
    tree.mkdir()
    shutil.copytree(photos, tree / "photos")
    (tree / "config").mkdir()
    (tree / "config/origins.txt").touch()
    snapshot = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    (tree / "metadata.txt").write_text(f"database={schema}\ntimestamp_utc={snapshot}\n")
    (tree / "database.sql").write_bytes(mysql(source, [
        "mysqldump", "-uroot", "--single-transaction", "--set-gtid-purged=OFF", "--databases", schema,
    ]))
    lines = []
    for path in sorted(tree.rglob("*")):
        if path.is_file():
            with path.open("rb") as file:
                checksum = file_digest(file, "sha256").hexdigest()
            lines.append(f"{checksum}  {path.relative_to(tree)}\n")
    (tree / "SHA256SUMS").write_text("".join(lines))
    identity = directory / "identity.txt"
    subprocess.run(["age-keygen", "-o", str(identity)], check=True, stderr=subprocess.DEVNULL)
    recipient = subprocess.check_output(["age-keygen", "-y", str(identity)], text=True).strip()
    archive = directory / "fixture.tar.age"
    with subprocess.Popen(["age", "-r", recipient, "-o", str(archive)], stdin=subprocess.PIPE) as encoder:
        with tarfile.open(fileobj=encoder.stdin, mode="w|") as tar:
            for path in sorted(tree.iterdir()):
                tar.add(path, arcname=path.name)
        encoder.stdin.close()
        assert encoder.wait() == 0
    config_path = directory / "smoke.json"
    config_path.touch(mode=0o600)
    config_path.write_text(json.dumps(config))
    script = Path(__file__).resolve().parents[1] / "scripts/restore_ubuntu_backup.py"
    report = json.loads(subprocess.check_output([sys.executable, str(script), str(archive), str(identity),
        str(config_path), str(helpers["INVENTORY"]), "--previous-jar", prior]))
    assert report["restore"] == "verified" and report["previousOnNewSchema"] == "passed"
    assert report["mysqlImageTag"] == "26.10.0.1" and report["mysqlVersion"] == "26.10.0"
    assert report["flywayVersion"] and report["lakberendezoRestore"] == "verified"
    print("OK: 01D age archive, isolated restore, application JPEG hashes and previous binary against the restored schema")
    print("Restore proof:", json.dumps(report))


def lakberendezo_fixture(client, origin, headers):
    points = [{"x": x, "y": y} for x, y in ((0, 0), (600, 0), (600, 400), (0, 400))]
    chair = {"id": "szek", "name": "Próbaszék", "points": points, "y": 700}
    plan = {"version": 1, "nodes": [{"id": "a", "x": 0, "y": 0}, {"id": "b", "x": 3000, "y": 0}],
            "walls": [{"id": "w", "start": "a", "end": "b", "thickness": 120}],
            "openings": [{"id": "o", "wallId": "w", "type": "window", "offset": 300, "width": 800}],
            "variants": [{"id": "n1", "name": "N1", "furniture": [dict(chair, x=900, rotation=0)]},
                         {"id": "n2", "name": "N2", "furniture": [dict(chair, x=1300, rotation=45)]}]}
    create = {"creationId": str(uuid4()), "requestId": str(uuid4()), "name": "Lakberendező mentési minta", "plan": plan}
    actual = json.loads(helpers["request"](client, origin, lakb_api, data=json.dumps(create).encode(),
                        headers={**headers, "Content-Type": "application/json"}, expected=201))
    assert len(actual["id"]) == 36 and actual["id"] != create["creationId"]
    assert actual == {"id": actual["id"], "name": create["name"], "revision": 1, "plan": plan}
    return actual


def main():
    source, target = os.environ["SOURCE_MYSQL"], os.environ["TARGET_MYSQL"]
    assert source != target
    print("MySQL source and destination:", query(source, "SELECT VERSION()").decode().strip(),
          query(target, "SELECT VERSION()").decode().strip(), flush=True)
    env = dict(os.environ, SPRING_DATASOURCE_URL=database(os.environ["SOURCE_PORT"]),
               SPRING_DATASOURCE_USERNAME="root",
               SPRING_DATASOURCE_PASSWORD=os.environ["OTTHONTAR_SMOKE_DB_PASSWORD"],
               SESSION_COOKIE_SECURE="false", SPRING_MAIN_BANNER_MODE="off",
               LOGGING_LEVEL_ROOT="WARN")
    username, password = "restore-" + uuid4().hex[:8], uuid4().hex
    with tempfile.TemporaryDirectory(prefix="otthontar-restore-") as directory:
        photos = Path(directory) / "source-photos"
        restored = Path(directory) / "target-photos"
        helpers["first_account"](env, directory, username, password)
        with helpers["service"](helpers["IMAGING"], helpers["free_port"](), directory, env) as imaging:
            source_env = dict(env, IMAGING_URL=imaging, PHOTO_DIR=str(photos))
            with helpers["service"](helpers["INVENTORY"], helpers["free_port"](), directory, source_env) as origin:
                client = build_opener(ProxyHandler({}), HTTPCookieProcessor(CookieJar()))
                headers = helpers["login"](client, origin, username, password)
                item, photo = helpers["save_fixture"](client, origin, headers)
                project = lakberendezo_fixture(client, origin, headers)
                hashes = {size: sha256(helpers["request"](client, origin, f"/api/photos/{photo}/{size}")).digest()
                          for size in ("original", "small")}

        sql = mysql(source, ["mysqldump", "-uroot", "--single-transaction", "--set-gtid-purged=OFF", schema])
        mysql(target, ["mysql", "-uroot", schema], data=sql)
        shutil.copytree(photos, restored)
        for table in ("location", "item", "photo", "calendar_event", "calendar_event_item", "lakb_project", "lakb_plan", "flyway_schema_history"):
            count = f"SELECT COUNT(*) FROM {schema}.{table}"
            assert query(source, count) == query(target, count), table
        target_env = dict(env, SPRING_DATASOURCE_URL=database(os.environ["TARGET_PORT"]), PHOTO_DIR=str(restored))
        with helpers["service"](helpers["INVENTORY"], helpers["free_port"](), directory, target_env) as origin:
            client = build_opener(ProxyHandler({}), HTTPCookieProcessor(CookieJar()))
            helpers["login"](client, origin, username, password)
            view = json.loads(helpers["request"](client, origin, f"/api/items/{item}"))
            assert view["cover"] == photo
            for size, expected in hashes.items():
                assert sha256(helpers["request"](client, origin, f"/api/photos/{photo}/{size}")).digest() == expected
            helpers["request"](client, origin, "/api/calendar?from=2026-11-01&until=2026-12-01")
            restored_project = json.loads(helpers["request"](client, origin, f"{lakb_api}/{project['id']}"))
            assert restored_project == project
        assert query(source, f"SELECT COUNT(*) FROM {schema}.photo") == b"1\n"
        print("OK: isolated dump/restore, schema counts, account, original and thumbnail SHA-256, calendar")
        canonical = json.dumps(project["plan"], ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode("utf-8")
        verify_encrypted_restore(source, photos, directory, {
            "origin": "http://127.0.0.1", "item": item, "photo": photo,
            "username": username, "password": password,
            "lakbProject": {"id": project["id"], "name": project["name"], "revision": project["revision"],
                            "planSha256": sha256(canonical).hexdigest()},
        })


if __name__ == "__main__":
    main()
