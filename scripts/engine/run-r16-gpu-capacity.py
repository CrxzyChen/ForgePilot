"""Reuse the bound isolated probe compiler, with a separately frozen capacity workload."""
from pathlib import Path
import sys

assert len(sys.argv) == 1
sys.argv.append('--current-gpu-module')
driver = Path('scripts/engine/run-r16-gpu-readback-fault-probe.py')
text = driver.read_text(encoding='utf8')
changes = {
    'scripts/engine/probe-r16-player-gpu-profile.rs': ('scripts/engine/probe-r16-player-gpu-capacity.rs', 2),
    'docs/testing/R16-GPU-READBACK-FAULT-PROBE-v1.json': ('docs/testing/R16-GPU-CAPACITY-RECOVERY-v1.json', 1),
    "ROOT/'artifacts/engine-functional/r16-gpu-readback-fault-probe'": ("ROOT/'artifacts/engine-functional/r16-gpu-capacity'", 1),
    'gpu-readback-fault-probe.exe': ('gpu-capacity-probe.exe', 1),
    'r16-gpu-readback-owned-fault-probe/1': ('r16-gpu-capacity-probe/1', 1),
    "['empty', 'deadline', 'device-lost']": ("['1', '2048', '3600']", 1),
    'print(json.dumps(case), flush=True)': ("print(json.dumps(dict(mode=mode,status=case['status'],exit=case['exit'])), flush=True)", 1),
    'PASS_SCOPED_GPU_FAULT_BOUNDARY': ('PASS_SCOPED_GPU_CAPACITY', 2),
    'FAIL_GPU_FAULT_BOUNDARY': ('FAIL_GPU_CAPACITY', 1),
    "Path(__file__), ROOT/'scripts/engine/probe-r16-player-gpu-capacity.rs'": ("Path(__file__), ROOT/'scripts/engine/run-r16-gpu-readback-fault-probe.py', ROOT/'scripts/engine/probe-r16-player-gpu-capacity.rs'", 1),
}
for old, (new, count) in changes.items():
    assert text.count(old) == count, old
    text = text.replace(old, new)
exec(compile(text, str(driver), 'exec'))
