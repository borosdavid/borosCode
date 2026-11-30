"""Restore an isolated 9.7.4 application fixture into the 26.10 CI container."""
from hashlib import sha256
from http.cookiejar import CookieJar
import json
import os
from pathlib import Path
import runpy
import shutil
import subprocess
import tempfile
from urllib.request import HTTPCookieProcessor, ProxyHandler, build_opener
from uuid import uuid4


schema = "inventory_jpa_test_restore"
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
                hashes = {size: sha256(helpers["request"](client, origin, f"/api/photos/{photo}/{size}")).digest()
                          for size in ("original", "small")}

        sql = mysql(source, ["mysqldump", "-uroot", "--single-transaction", "--set-gtid-purged=OFF", schema])
        mysql(target, ["mysql", "-uroot", schema], data=sql)
        shutil.copytree(photos, restored)
        for table in ("location", "item", "photo", "calendar_event", "calendar_event_item", "flyway_schema_history"):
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
        assert query(source, f"SELECT COUNT(*) FROM {schema}.photo") == b"1\n"
        print("OK: isolated dump/restore, schema counts, account, original and thumbnail SHA-256, calendar")


if __name__ == "__main__":
    main()
