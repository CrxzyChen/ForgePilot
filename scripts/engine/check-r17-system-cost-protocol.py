"""Actual JSON-lines native protocol baseline / implementation probe."""
import hashlib
import json
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
binary = ROOT / 'target/debug/game-runtime.exe'
base = ROOT / 'artifacts/engine-functional/r17-system-cost-protocol'
base.mkdir(exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='run-', dir=base))
program = dict(op='open', input_actions={}, project_revision='0'*64, seed=1701,
    registry=dict(schemaVersion='2.0.0-alpha.1', components=[]), objects=[], components=[],
    modules=[dict(id='fixture:module', source='scripts/cost.ts', code='module.exports.first={onFixedUpdate(ctx){ctx.random();}};module.exports.second={onFixedUpdate(ctx){ctx.random();}};')],
    systems=[dict(id='system:'+name, module='fixture:module', export=name, writable=[], object_namespace=None) for name in ['first','second']],
    observe_system_cost=True)
# Opening itself is the admission probe; subsequent runtime assertions live in
# the targeted native tests. A reject is a real FAIL, never a synthetic PASS.
request = dict(protocol='native-session/6', command=program)
text = json.dumps(request, separators=(',', ':'))+'\n'
before = hashlib.sha256(binary.read_bytes()).hexdigest()
process = subprocess.run([str(binary)], input=text, text=True, encoding='utf-8', capture_output=True, timeout=20)
reply = json.loads(process.stdout)
passed = process.returncode == 0 and reply.get('ok') is True
result = dict(identity='r17-system-cost-protocol-probe/1', status='PASS' if passed else 'FAIL',
    command=str(binary), binarySha256=before, request=request, reply=reply,
    exitCode=process.returncode, stderr=process.stderr,
    scope='Actual native open selection admission only; not completed system attribution or whole original case.',
    qualification='NOT_RUN', formalAdmission=False)
assert hashlib.sha256(binary.read_bytes()).hexdigest() == before
for p in ['docs/design/R17-SYSTEM-COST-OBSERVATION-v1.json', 'crates/engine-runtime/src/native_execution.rs',
          'crates/engine-runtime/src/native_session.rs', 'crates/engine-runtime/src/bin/game-runtime.rs']:
    source = ROOT/p
    snapshot = out / (p.replace('/', '__'))
    snapshot.write_bytes(source.read_bytes())
result['sourceSnapshots'] = {str(p): hashlib.sha256(p.read_bytes()).hexdigest() for p in out.iterdir()}
(out/'request.jsonl').write_text(text, encoding='utf-8')
(out/'stdout.txt').write_text(process.stdout, encoding='utf-8')
(out/'result.json').write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n', encoding='utf-8')
print(json.dumps(dict(path=str(out/'result.json'), status=result['status'], error=reply.get('error'))))
sys.exit(0 if passed else 1)
