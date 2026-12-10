#!/usr/bin/env python3
"""Prove a 01D backup by restoring it to a disposable local MySQL instance."""
import argparse
from contextlib import contextmanager
from datetime import datetime, timezone
from hashlib import sha256
import json
import os
from pathlib import Path, PurePosixPath
import re
from secrets import token_hex
import shutil
import signal
import socket
import subprocess
import sys
import tarfile
import tempfile
import time
from uuid import UUID

from otthontar_ops import CheckError, Probe, digest, probe_application, read_probe_config

DOCKER = ["docker", "--host", "unix:///var/run/docker.sock"]


@contextmanager
def process(args, **options):
    child = subprocess.Popen(args, **options)
    try:
        yield child
    finally:
        if child.poll() is None:
            child.terminate()
            try:
                child.wait(timeout=10)
            except subprocess.TimeoutExpired:
                child.kill()
                child.wait()
        if child.stdout is not None:
            child.stdout.close()


def unpack(archive, identity, directory):
    hashes = {}
    manifest = None
    with process(["age", "-d", "-i", str(identity), str(archive)],
                 stdout=subprocess.PIPE, stderr=subprocess.DEVNULL) as decoder:
        with tarfile.open(fileobj=decoder.stdout, mode="r|*") as members:
            for member in members:
                path = PurePosixPath(member.name)
                if (path.is_absolute() or ".." in path.parts or path.as_posix() != member.name.rstrip("/")
                        or not path.parts or any(char in member.name for char in "\r\n\\")):
                    raise CheckError("Az archívum útvonalai érvénytelenek.")
                root = path.parts[0]
                if member.isdir() and root in ("photos", "config"):
                    continue
                if (not member.isfile() or path.as_posix() in hashes
                        or root not in ("photos", "config", "database.sql", "metadata.txt", "SHA256SUMS")
                        or root not in ("photos", "config") and len(path.parts) != 1):
                    raise CheckError("Az archívum szerkezete érvénytelen.")
                source = members.extractfile(member)
                if root == "SHA256SUMS":
                    if manifest is not None or member.size > 64 * 1024 * 1024:
                        raise CheckError("Az archívum ellenőrzőlistája érvénytelen.")
                    manifest = source.read().decode("utf-8")
                    continue
                checksum = sha256()
                if root == "config":
                    while block := source.read(65536):
                        checksum.update(block)
                else:
                    target = directory / path
                    target.parent.mkdir(parents=True, exist_ok=True)
                    with target.open("xb") as file:
                        while block := source.read(65536):
                            file.write(block)
                            checksum.update(block)
                hashes[path.as_posix()] = checksum.hexdigest()
        # The tar parser can stop at the end marker before age finishes authenticating.
        while decoder.stdout.read(65536):
            pass
        if decoder.wait(timeout=15):
            raise CheckError("A mentés visszafejtése sikertelen.")
    expected = {}
    for line in (manifest or "").splitlines():
        match = re.fullmatch(r"([a-f0-9]{64}) [ *](.+)", line)
        if not match or match[2] in expected:
            raise CheckError("Az archívum ellenőrzőlistája érvénytelen.")
        expected[match[2]] = match[1]
    if expected != hashes or not {"database.sql", "metadata.txt", "config/origins.txt"} <= hashes.keys():
        raise CheckError("Az archívum hiányos vagy az SHA-256 ellenőrzés sikertelen.")
    if not (directory / "database.sql").stat().st_size:
        raise CheckError("Az adatbázismentés üres.")
    metadata = dict(line.split("=", 1) for line in (directory / "metadata.txt").read_text().splitlines()
                    if "=" in line)
    schema = metadata.get("database", "")
    if not re.fullmatch(r"[a-zA-Z0-9_]{1,64}", schema):
        raise CheckError("A mentés adatbázis-azonosítója érvénytelen.")
    stamp = datetime.strptime(metadata["timestamp_utc"], "%Y%m%dT%H%M%SZ").replace(tzinfo=timezone.utc)
    return schema, stamp, hashes


def command(args, *, check=True, **options):
    result = subprocess.run(args, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, **options)
    if check and result.returncode:
        raise CheckError(f"Sikertelen elkülönített művelet ({args[0]}).")
    return result


@contextmanager
def isolated_mysql(version, schema, dump):
    name = "otthontar-restore-" + token_hex(8)
    password = token_hex(24)
    try:
        command(DOCKER + ["run", "--detach", "--rm", "--name", name,
                 "--publish", "127.0.0.1::3306", "-e", "MYSQL_ROOT_PASSWORD",
                 "-e", "MYSQL_ROOT_HOST=%", "-e", "MYSQL_DATABASE",
                 "mysql:" + version],
                env=dict(os.environ, MYSQL_ROOT_PASSWORD=password, MYSQL_DATABASE=schema))
        mysql = DOCKER + ["exec", "-i", "-e", "MYSQL_PWD", name,
                 "mysql", "--protocol=TCP", "-h127.0.0.1", "-uroot", "--batch"]
        env = dict(os.environ, MYSQL_PWD=password)
        deadline = time.monotonic() + 120
        while command(mysql + ["-e", "SELECT 1"], env=env, check=False, timeout=10).returncode:
            if time.monotonic() >= deadline:
                raise CheckError("Az elkülönített MySQL indulása lejárt.")
            time.sleep(2)
        published = command(DOCKER + ["port", name, "3306/tcp"], timeout=10).stdout.decode().strip()
        match = re.fullmatch(r"127\.0\.0\.1:(\d+)", published)
        if not match:
            raise CheckError("Az elkülönített MySQL nem a loopback címen figyel.")
        with dump.open("rb") as sql:
            command(mysql + [schema], env=env, stdin=sql, timeout=1800)
        version = command(mysql + ["--skip-column-names", "-e", "SELECT VERSION()"],
                          env=env, timeout=10).stdout.decode().strip()
        reported_version = re.match(r"[0-9]+(?:\.[0-9]+){1,4}", version)
        if not reported_version:
            raise CheckError("Az elkülönített MySQL verziója nem olvasható.")
        yield int(match[1]), password, reported_version[0]
    finally:
        command(DOCKER + ["rm", "--force", "--volumes", name], check=False, timeout=20)


def check_restored_jar(jar, java, directory, schema, port, password, config, hashes, *, previous=False):
    with socket.socket() as listener:
        listener.bind(("127.0.0.1", 0))
        web_port = listener.getsockname()[1]
    origin = f"http://127.0.0.1:{web_port}"
    env = {key: os.environ[key] for key in ("PATH", "LANG", "LC_ALL") if key in os.environ}
    env.update(SPRING_DATASOURCE_URL=f"jdbc:mysql://127.0.0.1:{port}/{schema}?sslMode=DISABLED&allowPublicKeyRetrieval=true",
               SPRING_DATASOURCE_USERNAME="root", SPRING_DATASOURCE_PASSWORD=password,
               SESSION_COOKIE_SECURE="false", PHOTO_DIR=str(directory / "photos"),
               IMAGING_URL="http://127.0.0.1:1", SPRING_FLYWAY_ENABLED=str(not previous).lower())
    with process([java, "-Xmx384m", "-jar", str(jar), f"--server.port={web_port}"],
                 cwd=directory, env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL) as app:
        probe = Probe(origin)
        deadline = time.monotonic() + 90
        while app.poll() is None and time.monotonic() < deadline:
            try:
                if probe.request("/actuator/health")["status"] == "UP":
                    break
            except (CheckError, ValueError, OSError):
                pass
            time.sleep(0.5)
        else:
            raise CheckError("A visszaállított alkalmazás nem indult el.")
        probe_application(dict(config, origin=origin), expected_hashes=hashes)
        if not previous:
            if expected := config.get("lakbProject"):
                try:
                    project_id = str(UUID(expected["id"]))
                    probe.sign_in(config["username"], config["password"])
                    project = probe.request(f"/api/lakberendezo/projects/{project_id}")
                    encoded = json.dumps(project["plan"], ensure_ascii=False, sort_keys=True,
                                         separators=(",", ":")).encode("utf-8")
                    if (project["id"] != project_id or project["name"] != expected["name"]
                            or project["revision"] != expected["revision"]
                            or sha256(encoded).hexdigest() != expected["planSha256"]):
                        raise CheckError("A visszaállított lakásprojekt eltér a várt állapottól.")
                except (KeyError, ValueError, TypeError):
                    raise CheckError("A lakásprojekt vagy a próbakonfiguráció érvénytelen.") from None
            return probe.request("/actuator/otthontar-status")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path)
    parser.add_argument("identity", type=Path)
    parser.add_argument("probe_config", type=Path)
    parser.add_argument("jar", type=Path)
    parser.add_argument("--previous-jar", type=Path)
    parser.add_argument("--mysql-version", default="26.10.0.1")
    args = parser.parse_args()
    os.umask(0o077)
    def interrupted(_signum, _frame):
        raise KeyboardInterrupt
    for stopping_signal in (signal.SIGTERM, signal.SIGHUP):
        signal.signal(stopping_signal, interrupted)
    try:
        if not re.fullmatch(r"\d+(?:\.\d+){2,3}", args.mysql_version):
            raise CheckError("Teljes MySQL-verzió szükséges.")
        for dependency in ("docker", "age"):
            if not shutil.which(dependency):
                raise CheckError(f"Hiányzó program: {dependency}.")
        java = str(Path(os.environ["JAVA_HOME"]) / "bin/java") if os.environ.get("JAVA_HOME") else "java"
        if not args.jar.is_file() or args.previous_jar and not args.previous_jar.is_file():
            raise CheckError("Az ellenőrzendő Inventory JAR hiányzik.")
        config = read_probe_config(args.probe_config)
        start = time.monotonic()
        with tempfile.TemporaryDirectory(prefix="otthontar-restore-") as directory:
            directory = Path(directory)
            schema, stamp, manifest = unpack(args.archive, args.identity, directory)
            photo = config["photo"]
            hashes = {size: manifest.get(f"photos/{photo}{suffix}")
                      for size, suffix in (("original", ".jpg"), ("small", ".small.jpg"))}
            if not all(hashes.values()):
                raise CheckError("A próbakép eredetije vagy előnézete hiányzik a mentésből.")
            with isolated_mysql(args.mysql_version, schema, directory / "database.sql") as (port, password, version):
                live = check_restored_jar(args.jar.resolve(), java, directory, schema, port, password, config, hashes)
                if (live["databaseVersion"] != version or live["pendingMigrations"]
                        or live["migrationFailed"] or live["flywayVersion"] in ("disabled", "empty")):
                    raise CheckError("Az alkalmazás adatbázis-verziója vagy migrációs állapota eltér a célállapottól.")
                duration = round(time.monotonic() - start, 1)
                result = {"restore": "verified", "restoreSeconds": duration, "backupUtc": stamp.isoformat(),
                          "backupAgeSeconds": int((datetime.now(timezone.utc) - stamp).total_seconds()),
                          "mysqlVersion": version, "mysqlImageTag": args.mysql_version,
                          "flywayVersion": live["flywayVersion"],
                          "jarSha256": digest(args.jar), "previousOnNewSchema": "not-checked"}
                if config.get("lakbProject"):
                    result["lakberendezoRestore"] = "verified"
                if args.previous_jar:
                    result["previousJarSha256"] = digest(args.previous_jar)
                    try:
                        check_restored_jar(args.previous_jar.resolve(), java, directory, schema, port,
                                           password, config, hashes, previous=True)
                        result["previousOnNewSchema"] = "passed"
                    except CheckError:
                        result["previousOnNewSchema"] = "failed"
                print(json.dumps(result, ensure_ascii=False))
                return 2 if result["previousOnNewSchema"] == "failed" else 0
    except KeyboardInterrupt:
        print("A visszaállítási próba megszakadt.", file=sys.stderr)
        return 130
    except CheckError as error:
        print(error, file=sys.stderr)
        return 1
    except (OSError, ValueError, KeyError, TypeError, tarfile.TarError, subprocess.SubprocessError):
        print("A visszaállítási próba sikertelen. Ellenőrizd a mentést és a helyi környezetet.", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
