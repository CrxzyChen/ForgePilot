"""Preserve the observed diagnostic-schema compile failure before its fix."""
from pathlib import Path
import json,hashlib,tempfile
root=Path(__file__).resolve().parents[2]
p=root/'crates/player/src/worker_cost_profile.rs'
assert 'assert_eq!(phases.units, [0; 9]);' in p.read_text(encoding='utf8')
out=Path(tempfile.mkdtemp(prefix='display-compile-baseline-',dir=root/'artifacts/engine-product/N08'))
(out/'worker_cost_profile.rs').write_bytes(p.read_bytes())
(out/'result.json').write_text(json.dumps(dict(status='FAIL_OBSERVED',command='cargo check -p ai-game-player --tests',exitCode=1,
    error='E0277 at worker_cost_profile.rs:167: cannot compare [usize; 10] with [integer; 9]',
    scope='Added displayCapture phase; disabled-timer zero-count assertion still expects nine phases. Original nine zero assertions must remain, plus the new phase.',
    sourceSha256=hashlib.sha256(p.read_bytes()).hexdigest()),indent=2),encoding='utf8')
print(out)
