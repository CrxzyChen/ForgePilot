"""Run the frozen release Renderer lifecycle and sample Windows private memory."""
import ctypes
from ctypes import wintypes
import hashlib
import json
import os
from pathlib import Path
import platform
import re
import shutil
import subprocess
import tempfile
import time

ROOT = Path(__file__).resolve().parent.parent
PROFILE = ROOT / "docs/testing/R10-REFERENCE-PROFILE-v1.json"
FROZEN = ROOT / "docs/testing/R10-ANIMATION-LIFECYCLE-v1.json"
SOURCE = ROOT / "artifacts/r10-animation-fixture-FGuMvc/materials-4"
if os.name != "nt" or not SOURCE.is_dir():
    raise SystemExit("Requires Windows and the frozen neutral animation fixture")
PARENT = ROOT / "artifacts/r10-animation-lifecycle-v1"
PARENT.mkdir(parents=True, exist_ok=True)
OUTPUT = Path(tempfile.mkdtemp(prefix="run-", dir=PARENT))
PROFILE_DATA = json.loads(PROFILE.read_text(encoding="utf-8"))

def write(path, value):
    path.write_text(json.dumps(value, indent=2), encoding="utf-8")

def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()

def median(values):
    return sorted(values)[(len(values) - 1) // 2]

def environment():
    command = "@{cpu=(Get-CimInstance Win32_Processor | Select-Object -ExpandProperty Name); video=@(Get-CimInstance Win32_VideoController | Select-Object Name,DriverVersion)} | ConvertTo-Json -Depth 4 -Compress"
    hardware = json.loads(subprocess.check_output(["powershell.exe", "-NoProfile", "-Command", command], text=True, encoding="utf-8"))
    hardware["platform"] = platform.platform()
    hardware["version"] = platform.version()
    power = subprocess.check_output(["powercfg.exe", "/getactivescheme"], text=True, errors="replace")
    hardware["powerPlan"] = re.search(r"[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}", power).group(0).lower()
    class Power(ctypes.Structure):
        _fields_ = [("ac", wintypes.BYTE), ("flag", wintypes.BYTE), ("percent", wintypes.BYTE),
                    ("status", wintypes.BYTE), ("life", wintypes.DWORD), ("full", wintypes.DWORD)]
    state = Power()
    if not ctypes.windll.kernel32.GetSystemPowerStatus(ctypes.byref(state)):
        raise ctypes.WinError()
    hardware["acLineStatus"] = state.ac
    return hardware

class Memory(ctypes.Structure):
    _fields_ = [("cb", wintypes.DWORD), ("faults", wintypes.DWORD)] + [
        (name, ctypes.c_size_t) for name in ["peakWorkingSet", "workingSet", "quotaPeakPaged",
        "quotaPaged", "quotaPeakNonPaged", "quotaNonPaged", "pagefile", "peakPagefile", "privateBytes"]]

KERNEL = ctypes.WinDLL("kernel32", use_last_error=True)
PSAPI = ctypes.WinDLL("psapi", use_last_error=True)
KERNEL.OpenProcess.argtypes = [wintypes.DWORD, wintypes.BOOL, wintypes.DWORD]
KERNEL.OpenProcess.restype = wintypes.HANDLE
KERNEL.CloseHandle.argtypes = [wintypes.HANDLE]
PSAPI.GetProcessMemoryInfo.argtypes = [wintypes.HANDLE, ctypes.POINTER(Memory), wintypes.DWORD]
KERNEL.GetProcessTimes.argtypes = [wintypes.HANDLE] + [ctypes.POINTER(wintypes.FILETIME)] * 4
KERNEL.GetSystemTimes.argtypes = [ctypes.POINTER(wintypes.FILETIME)] * 3

def ticks(value):
    return (value.dwHighDateTime << 32) | value.dwLowDateTime

def sample(handle):
    memory = Memory()
    memory.cb = ctypes.sizeof(memory)
    if not PSAPI.GetProcessMemoryInfo(handle, ctypes.byref(memory), memory.cb):
        raise ctypes.WinError(ctypes.get_last_error())
    created, ended, kernel, user = (wintypes.FILETIME() for _ in range(4))
    idle, system_kernel, system_user = (wintypes.FILETIME() for _ in range(3))
    if not KERNEL.GetProcessTimes(handle, ctypes.byref(created), ctypes.byref(ended), ctypes.byref(kernel), ctypes.byref(user)):
        raise ctypes.WinError(ctypes.get_last_error())
    if not KERNEL.GetSystemTimes(ctypes.byref(idle), ctypes.byref(system_kernel), ctypes.byref(system_user)):
        raise ctypes.WinError(ctypes.get_last_error())
    return {"privateBytes": memory.privateBytes, "workingSetBytes": memory.workingSet,
            "processCpuTicks": ticks(kernel) + ticks(user), "systemIdleTicks": ticks(idle),
            "systemTotalTicks": ticks(system_kernel) + ticks(system_user)}

def run_trial(executable, index):
    trial = OUTPUT / f"trial-{index}"
    trial.mkdir()
    fixture = trial / "fixture"
    shutil.copytree(SOURCE, fixture)
    original = {p.relative_to(fixture).as_posix(): digest(p) for p in fixture.rglob("*") if p.is_file()}
    host = environment()
    write(trial / "environment.json", host)
    env = dict(os.environ, AIGAME_ANIMATION_SOURCE_FIXTURE=str(fixture), AIGAME_ANIMATION_SOURCE_OUTPUT=str(trial))
    rows = []
    with (trial / "test.txt").open("w", encoding="utf-8") as log:
        command = [str(executable), "animation_lifecycle_frozen_trace", "--exact", "--include-ignored", "--nocapture", "--test-threads=1"]
        # Rust's exact selector includes the module path; do not allow a zero-test pass.
        command[1] = "animation_lifecycle_test::animation_lifecycle_frozen_trace"
        child = subprocess.Popen(command, cwd=ROOT, env=env, stdout=log, stderr=subprocess.STDOUT, creationflags=subprocess.CREATE_NO_WINDOW)
        write(OUTPUT / "progress.json", {"status":"RUNNING", "trial":index, "pid":child.pid, "output":str(trial)})
        handle = KERNEL.OpenProcess(0x0400 | 0x0010, False, child.pid)
        if not handle:
            child.terminate()
            child.wait()
            raise ctypes.WinError(ctypes.get_last_error())
        start = time.monotonic()
        last = None
        timed_out = False
        try:
            with (trial / "memory.ndjson").open("w", encoding="utf-8") as samples:
                while child.poll() is None:
                    if time.monotonic() - start > 1200:
                        child.terminate()
                        timed_out = True
                        break
                    try:
                        state = json.loads((trial / "phase.json").read_text(encoding="utf-8"))
                    except (OSError, ValueError):
                        state = {"phase":"starting", "cycle":0}
                    try:
                        row = sample(handle)
                    except OSError:
                        if child.poll() is not None:
                            break
                        raise
                    row.update({"elapsedSeconds":time.monotonic()-start, "phase":state["phase"], "cycle":state["cycle"]})
                    if last:
                        total = row["systemTotalTicks"] - last["systemTotalTicks"]
                        if total > 0:
                            busy = total - (row["systemIdleTicks"] - last["systemIdleTicks"])
                            own = row["processCpuTicks"] - last["processCpuTicks"]
                            row["systemCpuPercent"] = 100 * busy / total
                            row["processCpuPercent"] = 100 * own / total
                            row["unattributedCpuPercent"] = max(0, 100 * (busy-own) / total)
                    samples.write(json.dumps(row) + "\n")
                    samples.flush()
                    rows.append(row)
                    last = row
                    time.sleep(0.25)
        except BaseException:
            if child.poll() is None:
                child.terminate()
            raise
        finally:
            KERNEL.CloseHandle(handle)
            child.wait()
    restored = all((fixture / path).is_file() and digest(fixture / path) == value for path, value in original.items())
    evidence = trial / "lifecycle.json"
    lifecycle = json.loads(evidence.read_text()) if evidence.exists() else None
    failures = []
    if timed_out or child.returncode != 0 or lifecycle is None:
        failures.append("lifecycle execution incomplete or failed")
    if lifecycle and (lifecycle["result"] != "PASS" or len(lifecycle["cycles"]) != 100):
        failures.append("missing 100-cycle correctness evidence")
    if not restored:
        failures.append("fixture bytes not restored")
    windows = {}
    for name in ["baseline", "final"]:
        values = [r for r in rows if r["phase"] == name]
        if len(values) < 200 or values[-1]["elapsedSeconds"] - values[0]["elapsedSeconds"] < 59:
            failures.append(name + " steady window incomplete")
        windows[name] = median([r["privateBytes"] for r in values]) if values else None
    growth = windows["final"] - windows["baseline"] if all(v is not None for v in windows.values()) else None
    peak = max((r["privateBytes"] for r in rows), default=0)
    if peak > 1024 * 1024**2:
        failures.append("private bytes peak exceeds 1024 MiB")
    if any(v is not None and v > 768 * 1024**2 for v in windows.values()):
        failures.append("steady private bytes exceeds 768 MiB")
    if growth is not None and growth > 16 * 1024**2:
        failures.append("lifecycle growth exceeds 16 MiB")
    noise = max((r.get("unattributedCpuPercent", 0) for r in rows if r["phase"] != "starting"), default=0)
    reference = PROFILE_DATA["hardware"]
    invalid = []
    if host["powerPlan"] != reference["powerPlan"] or host["acLineStatus"] != 1:
        invalid.append("power profile mismatch")
    if reference["cpu"].split()[-1] not in str(host["cpu"]) or not any(v["DriverVersion"] == reference["driver"] and "Iris" in v["Name"] for v in host["video"]):
        invalid.append("CPU or GPU driver mismatch")
    if not reference["os"].endswith(host["version"]):
        invalid.append("OS version mismatch")
    if lifecycle and ("Vulkan" not in lifecycle["adapter"] or "Iris" not in lifecycle["adapter"]):
        invalid.append("actual renderer adapter mismatch")
    if noise > 10:
        invalid.append("unattributed CPU exceeds 10 percent")
    result = {"result":"INVALID_ENVIRONMENT" if invalid else "FAIL" if failures else "PASS",
        "failures":failures, "invalidEnvironment":invalid, "exitCode":child.returncode,
        "fixtureHashes":original, "fixtureHashesRestored":restored, "sampleCount":len(rows),
        "privateBytesPeak":peak, "steadyMedianPrivateBytes":windows, "growthPrivateBytes":growth,
        "maximumUnattributedCpuPercent":noise, "correctness":"PASS" if lifecycle and lifecycle["result"] == "PASS" and len(lifecycle["cycles"]) == 100 else "FAIL",
        "fullPerformanceQualification":"NOT_RUN"}
    write(trial / "result.json", result)
    return result

def main():
    paths = sorted(set([PROFILE, FROZEN, Path(__file__).resolve(), ROOT / "Cargo.toml", ROOT / "Cargo.lock",
        ROOT / "scripts/r10/neutral-animation-glb.ts", ROOT / "scripts/check-r10-animation-fixture.ts",
        *ROOT.glob("crates/*/Cargo.toml"), *ROOT.glob("crates/*/src/**/*.rs"), *ROOT.glob("crates/player/src/*.wgsl")]))
    before = {p.relative_to(ROOT).as_posix():digest(p) for p in paths}
    write(OUTPUT / "progress.json", {"status":"BUILDING", "pid":os.getpid()})
    command = ["cargo", "test", "-p", "ai-game-player", "--bin", "ai-game-player", "--release", "--offline", "--no-run", "--message-format=json"]
    with (OUTPUT / "build.jsonl").open("w", encoding="utf-8") as stdout, (OUTPUT / "build.txt").open("w", encoding="utf-8") as stderr:
        build = subprocess.run(command, cwd=ROOT, stdout=stdout, stderr=stderr)
    if build.returncode:
        write(OUTPUT / "result.json", {"result":"BUILD_FAILED", "exitCode":build.returncode})
        raise SystemExit(build.returncode)
    messages = [json.loads(line) for line in (OUTPUT / "build.jsonl").read_text().splitlines() if line.startswith("{")]
    executable = Path(next(m["executable"] for m in reversed(messages) if m.get("reason") == "compiler-artifact" and m.get("executable") and m["profile"]["test"] and m["target"]["name"] == "ai-game-player"))
    binary_hash = digest(executable)
    trials = []
    for index in range(1, 4):
        trial = run_trial(executable, index)
        trials.append(trial)
        print(json.dumps({"trial":index, "result":trial["result"], "output":str(OUTPUT)}), flush=True)
        if trial["result"] != "PASS":
            break
    changed = [p for p, h in before.items() if digest(ROOT / p) != h]
    binary_stable = digest(executable) == binary_hash
    spread = None
    if len(trials) == 3 and all(t["result"] == "PASS" for t in trials):
        medians = [t["steadyMedianPrivateBytes"]["final"] for t in trials]
        spread = (max(medians)-min(medians)) / median(medians)
    passed = len(trials) == 3 and all(t["result"] == "PASS" for t in trials) and not changed and binary_stable and spread <= 0.1
    result = {"result":"PASS" if passed else "FAIL", "fixtureRevision":"animation-lifecycle/1",
        "trials":trials, "notRunRepetitions":3-len(trials), "sourceHashes":before, "changed":changed,
        "executable":str(executable), "executableHash":binary_hash, "executableUnchanged":binary_stable,
        "relativeSpreadOfFinalMedians":spread, "fullPerformanceQualification":"NOT_RUN"}
    write(OUTPUT / "result.json", result)
    write(OUTPUT / "progress.json", {"status":"COMPLETE", "result":result["result"]})
    print(json.dumps({"result":result["result"], "output":str(OUTPUT)}), flush=True)
    raise SystemExit(0 if passed else 1)

try:
    main()
except Exception as error:
    write(OUTPUT / "runner-error.json", {"result":"ERROR", "message":str(error)})
    write(OUTPUT / "progress.json", {"status":"ERROR", "message":str(error)})
    raise
