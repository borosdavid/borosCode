"""Small operator fixtures without Docker or production data."""
import io
import os
import shutil
import subprocess
from pathlib import Path
import sys
import tarfile
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
from otthontar_ops import CheckError, checked_origin, deployment_status, digest, read_probe_config, running_jar
from restore_ubuntu_backup import unpack


class OperatorTests(unittest.TestCase):
    def test_substituted_jar_uses_running_bytes(self):
        with tempfile.TemporaryDirectory() as work:
            jar = Path(work) / "inventory.jar"
            jar.write_bytes(b"old")
            expected = digest(jar)
            original_args = Path.read_bytes
            with jar.open("rb"):
                sibling = jar.with_suffix(".new")
                sibling.write_bytes(b"new")
                sibling.replace(jar)

                def cmdline(path):
                    if path.name == "cmdline":
                        return b"java\0-jar\0" + os.fsencode(jar) + b"\0"
                    return original_args(path)

                with patch.object(Path, "read_bytes", cmdline):
                    self.assertEqual(running_jar(os.getpid(), jar), expected)
                    self.assertNotEqual(digest(jar), expected)

    @patch("otthontar_ops.systemd_value", side_effect=lambda _, key: "inactive" if key == "ActiveState" else "0")
    def test_stopped_service_is_not_reported_as_deployed(self, _systemd):
        result = deployment_status(Path("/unused"))
        self.assertFalse(result["inventory"]["active"])
        self.assertFalse(result["imaging"]["active"])
        self.assertEqual(result["commit"], "unverified")

    def test_probe_origin_and_private_file(self):
        self.assertEqual(checked_origin("http://127.0.0.1:18740/otthontar/"),
                         "http://127.0.0.1:18740/otthontar")
        self.assertEqual(checked_origin("https://boroscode.com/otthontar/"),
                         "https://boroscode.com/otthontar")
        with self.assertRaises(CheckError):
            checked_origin("http://boroscode.com/otthontar")
        with tempfile.TemporaryDirectory() as work:
            config = Path(work) / "smoke.json"
            config.write_text("{}")
            config.chmod(0o644)
            with self.assertRaises(CheckError):
                read_probe_config(config)

    def test_update_publishes_manifest_only_after_health(self):
        updater = Path(__file__).resolve().parents[1] / "scripts/Update-Ubuntu.sh"
        for fail in (False, True):
            with self.subTest(fail=fail), tempfile.TemporaryDirectory() as work:
                repo = Path(work)
                profile = repo / ".local/ubuntu"
                (repo / "scripts").mkdir()
                shutil.copy(updater, repo / "scripts")
                bin_dir = repo / "tools"
                bin_dir.mkdir()
                for path, body in {
                    bin_dir / "git": """#!/bin/bash
case "$*" in
  *rev-parse*) printf '%040d\n' 42 ;;
  *'worktree add'*) mkdir -p "$6"; touch "$6/.git" ;;
  *'worktree remove'*) rm -rf -- "$5" ;;
esac
""",
                    bin_dir / "systemctl": "#!/bin/sh\nexit 0\n",
                    bin_dir / "sleep": "#!/bin/sh\nexit 0\n",
                    bin_dir / "curl": """#!/bin/sh
if [ "$FAIL_FIXTURE" = yes ] && [ "$(cat "$REPO_FIXTURE/inventory/target/inventory-1.0.0.jar")" = new ]; then
  exit 22
fi
echo '{"status":"UP"}'
""",
                    profile / "jdk/bin/java": "#!/bin/sh\nexit 0\n",
                    profile / "maven/bin/mvn": """#!/bin/sh
for module in inventory imaging; do
  mkdir -p "$module/target"
  printf new > "$module/target/$module-1.0.0.jar"
done
""",
                }.items():
                    path.parent.mkdir(parents=True, exist_ok=True)
                    path.write_text(body)
                    path.chmod(0o700)
                jars = [repo / module / "target" / f"{module}-1.0.0.jar" for module in ("inventory", "imaging")]
                for jar in jars:
                    jar.parent.mkdir(parents=True)
                    jar.write_bytes(b"old")
                env = dict(os.environ, PATH=f"{bin_dir}:{os.environ['PATH']}",
                           FAIL_FIXTURE="yes" if fail else "no", REPO_FIXTURE=str(repo),
                           OTTHONTAR_SMOKE_CONFIG="")
                outcome = subprocess.run(["bash", str(repo / "scripts/Update-Ubuntu.sh")],
                                         env=env, capture_output=True, timeout=15)
                records = list((profile / "releases").iterdir())
                self.assertEqual(outcome.returncode, int(fail), outcome.stderr)
                self.assertEqual([jar.read_bytes() for jar in jars], [b"old" if fail else b"new"] * 2)
                self.assertEqual(len(records), 0 if fail else 1)
                if records:
                    self.assertEqual(records[0].name, ".".join(digest(jar) for jar in jars))
                    self.assertEqual(records[0].read_text().strip(), f"{42:040}")

    def test_archive_rejects_mismatched_hash(self):
        with tempfile.TemporaryDirectory() as work:
            work = Path(work)
            fixture_bin = work / "tools"
            fixture_bin.mkdir()
            fake_age = fixture_bin / "age"
            fake_age.write_text('#!/bin/sh\ncat -- "$4"\n')
            fake_age.chmod(0o700)
            target = work / "target"
            target.mkdir()
            archive = work / "fixture.tar"
            with tarfile.open(archive, "w") as tar:
                for name, value in (("database.sql", b"fixture data"), ("SHA256SUMS", b"0" * 64 + b"  database.sql\n")):
                    info = tarfile.TarInfo(name)
                    info.size = len(value)
                    tar.addfile(info, io.BytesIO(value))
            with patch.dict(os.environ, {"PATH": f"{fixture_bin}:{os.environ['PATH']}"}):
                with self.assertRaisesRegex(CheckError, "SHA-256"):
                    unpack(archive, work / "unused", target)


if __name__ == "__main__":
    unittest.main()
