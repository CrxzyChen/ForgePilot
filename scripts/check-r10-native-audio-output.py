"""Device-free asynchronous PCM residency and shared native decoding checks."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("packages", type=Path, help="Directory with empty-2d/empty-3d/empty.json exports")
    args = parser.parse_args()
    root = Path(__file__).resolve().parents[1]
    packages = args.packages.resolve()
    base = root / "artifacts/r10-native-audio-output-v1"
    base.mkdir(parents=True, exist_ok=True)
    output = Path(tempfile.mkdtemp(prefix="run-", dir=base))
    tracked = [root / p for p in [
        "scripts/check-r10-native-audio-output.py", "Cargo.lock", "Cargo.toml",
        "docs/testing/R10-NATIVE-AUDIO-RESIDENCY-v1.json",
        "crates/player/Cargo.toml", "crates/player/src/main.rs",
        "crates/player/src/audio_inspection.rs", "crates/player/src/audio_master.rs",
        "crates/player/src/native_audio_validation.rs", "crates/player/src/native_audio_validation_tests.rs",
        "crates/player/src/native_resources.rs",
        "crates/player/src/audio/state.rs", "crates/player/src/audio/output.rs", "crates/player/src/audio/service.rs",
        "crates/player/src/native_audio_output_tests.rs", "crates/player/src/native_persistence_window.rs", "crates/player/src/native_schedule.rs",
        "docs/testing/R10-NATIVE-AUDIO-OUTPUT-v1.json", "crates/player/src/native_player_worker.rs",
        "crates/player/src/audio/projection.rs", "crates/player/src/native_audio_projection_tests.rs",
        "docs/testing/R10-NATIVE-AUDIO-PROJECTION-v1.json", "crates/player/src/audio/residency.rs",
        "crates/player/src/native_audio_residency_tests.rs", "crates/player/src/resources/read.rs", "crates/player/src/resources/pool.rs", "crates/player/src/native_player.rs",
        "crates/player/src/native_player_scenes.rs",
    ]] + [packages / f"{preset}.json" for preset in ["empty-2d", "empty-3d", "empty"]]
    digest = lambda p: hashlib.sha256(p.read_bytes()).hexdigest()
    hashes = {str(p): digest(p) for p in tracked}
    (output / "inputs.json").write_text(json.dumps(hashes, indent=2), encoding="utf-8")
    flags = subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0
    build = subprocess.run(["cargo", "test", "--locked", "--offline", "-p", "ai-game-player", "--bin", "ai-game-player", "--no-run", "--message-format=json"], cwd=root, capture_output=True, text=True, encoding="utf-8", errors="replace", creationflags=flags, timeout=300)
    (output / "build.log").write_text(build.stdout + build.stderr, encoding="utf-8")
    report = {"status": "FAIL", "qualification": "NOT_RUN", "scope": "Player output reducer/adapter and production PlayerApp methods with injected device, plus projection/residency/decode regressions; no real window/device capture or performance qualification", "hashScope": "listed direct sources, lockfile and actual package inputs; not a transitive-source qualification", "tests": []}
    try:
        assert build.returncode == 0, "Player test build failed"
        records = [json.loads(line) for line in build.stdout.splitlines() if line.startswith("{")]
        executable = Path(next(r["executable"] for r in reversed(records) if r.get("executable") and r.get("target", {}).get("name") == "ai-game-player"))
        binary_hash = digest(executable)
        report.update(binary=str(executable), binaryHash=binary_hash)
        env = dict(os.environ, AIGAME_AUDIO_RESOURCE_PACKAGES=str(packages))
        checks = [
            ("output", ["audio::service::tests", "--skip", "native_audio_output_device_probe"], 9),
            ("projection", ["native_audio_projection_tests"], 3),
            ("residency", ["audio::residency::tests"], 6),
            ("native", ["native_audio_decode", "--skip", "real_package_verifier"], 6),
            ("packages", ["native_audio_decode_real_package_verifier", "--ignored"], 1),
            ("inspection", ["audio_inspection::tests"], 2),
            ("master", ["audio_master::tests"], 1),
        ]
        for name, arguments, expected in checks:
            result = subprocess.run([str(executable), *arguments, "--nocapture", "--test-threads=1"], cwd=root, env=env, capture_output=True, text=True, encoding="utf-8", errors="replace", creationflags=flags, timeout=120)
            log = result.stdout + result.stderr
            (output / f"{name}.log").write_text(log, encoding="utf-8")
            match = re.search(r"test result: (\w+)\. (\d+) passed; (\d+) failed; (\d+) ignored;", log)
            counts = dict(zip(["passed", "failed", "ignored"], map(int, match.groups()[1:]))) if match else None
            passed = result.returncode == 0 and counts == {"passed": expected, "failed": 0, "ignored": 0}
            report["tests"].append({"name": name, "arguments": arguments, "exitCode": result.returncode, "counts": counts, "status": "PASS" if passed else "FAIL"})
        assert all(digest(p) == hashes[str(p)] for p in tracked), "Inputs changed during verification"
        assert digest(executable) == binary_hash, "Binary changed during verification"
        assert all(test["status"] == "PASS" for test in report["tests"]), "Required cases failed or did not run"
        report["status"] = "PASS"
    except Exception as error:
        report["error"] = f"{type(error).__name__}: {error}"
        raise
    finally:
        (output / "result.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
        print(json.dumps({"status": report["status"], "output": str(output), "tests": report["tests"]}))


if __name__ == "__main__":
    main()
