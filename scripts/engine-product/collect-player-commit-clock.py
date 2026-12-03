"""Ordinary windows with unchanged cost assertions plus fixed commit clock windows."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]
sha = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()
base = ROOT/'scripts/engine/check-r16-player-window-performance.ts'
review = ROOT/'scripts/engine-product/review-host-player-window-baseline.mjs'
clock = ROOT/'scripts/engine-product/check-player-commit-clock.mjs'
contract = ROOT/'docs/development/contracts/N08-COMMIT-CLOCK.json'
build_path = Path(sys.argv[1]).resolve()
receipt = json.loads(build_path.read_text(encoding='utf8'))
assert receipt['identity'] == 'n08-targeted-player-build/1' and receipt['status'] == 'PASS'
assert receipt['changedInputs'] == [] and len(receipt['runs']) == 2
assert receipt['runs'][0]['coverage'] == dict(passed=5, required=5, failedAndIgnoredZero=True)
for p, h in {**receipt['hashes'], **receipt['binaries']}.items():
    assert sha(ROOT/p) == h, p
logs = {}
for run in receipt['runs']:
    assert run['status'] == 'PASS' and sha(run['log']) == run['logHash']
    logs[run['log']] = run['logHash']
out = Path(tempfile.mkdtemp(prefix='player-commit-clock-method-', dir=ROOT/'artifacts/engine-product/N08'))
adapter = out/'build.json'
adapter.write_text(json.dumps(dict(status='PASS', changedInputs=[], hashes=receipt['hashes'], artifactHashes={**receipt['binaries'], **logs, str(build_path):sha(build_path)}), indent=2), encoding='utf8')
# Reuse the strict full-identity adapter already validated against eleven corrupt controls.
review_source = review.read_text(encoding='utf8')
begin, end = 'function compatibleOutput(raw) {', '\nconst originalPath ='
assert review_source.count(begin) == review_source.count(end) == 1
helper = out/'gpu-identity.mjs'
helper.write_text("import assert from 'node:assert/strict';\nexport "+begin+review_source.split(begin)[1].split(end)[0], encoding='utf8')
source = original = base.read_text(encoding='utf8')
edits = []


def change(before, after):
    global source
    assert source.count(before) == 1, before
    source = source.replace(before, after)
    edits.append(dict(before=before, after=after))


for module in ['./audio2-public-fixture.ts', '../../studio/workspace/player-build-service.ts', './window-process-observation.ts', '../r10/native-runtime-sources.ts', './reference-machine.ts', './evidence.ts', '../../docs/design/R16-MEASUREMENT-CONTRACT.json']:
    change("from '"+module+"'", 'from '+json.dumps((base.parent/module).resolve().as_uri()))
change("const base = 'artifacts/engine-functional/r16-player-window-performance';", "const base = 'artifacts/engine-product/N08/player-commit-clock-window';")
change("await runEngineGate('R16', 'r16-game-ui-audio/1', 'player-window-performance',", "await runEngineGate('N08', 'engine-product-development/1', 'player-commit-clock-window',")
change('entryPoints: [process.argv[1]!]', 'entryPoints: ['+json.dumps(str(base))+']')
change("import assert from 'node:assert/strict';", "import assert from 'node:assert/strict';\nimport {compatibleOutput} from "+json.dumps(helper.as_uri())+";\nimport {measureCommitClock,rejectCorruptClocks} from "+json.dumps(clock.as_uri())+";")
change("save('raw-' + repetition, { binary, args, identity, end, stdout, stderr, traces, observations });", "const captureElapsedMs = performance.now() - started;\n        save('raw-' + repetition, { binary, args, identity, end, stdout, stderr, traces, observations, startedUnixMs, captureElapsedMs });")
change("const output = stdout.trim().split('\\n').map(line => JSON.parse(line));", "const output = compatibleOutput({stdout}).trim().split('\\n').map(line => JSON.parse(line));")
change("const audio = output.find(row => row.kind === 'native-audio-cursor-trace/1');", "const audio = output.find(row => row.kind === 'native-audio-cursor-trace/1');\n        const commitClock = measureCommitClock(r, captureElapsedMs);\n        const negativeControls = rejectCorruptClocks(r, captureElapsedMs);\n        save('commit-clock-' + repetition, { ...commitClock, negativeControls });\n        console.log(JSON.stringify({repetition, commitClock}));")
change('const measurement = { repetition, dpi:', 'const measurement = { commitClock, negativeControls, repetition, dpi:')
bound = [Path(__file__).resolve(), base, review, clock, helper, contract, out/'method.json', build_path]
change('[process.argv[1]!, buildPath,', '['+','.join(json.dumps(str(p)) for p in bound)+',process.argv[1]!, buildPath,')
reverse = source
for edit in reversed(edits):
    assert reverse.count(edit['after']) == 1
    reverse = reverse.replace(edit['after'], edit['before'])
assert reverse == original
assert [s.strip() for s in source.splitlines() if s.strip().startswith('assert')] == [s.strip() for s in original.splitlines() if s.strip().startswith('assert')]
entry = out/'driver.mts'
entry.write_text(source, encoding='utf8')
(out/'method.json').write_text(json.dumps(dict(identity='player-commit-clock-method/1', original=str(base), originalSha256=sha(base), generatedSha256=sha(entry), edits=edits, gpuAdapterSource=str(review), gpuAdapterSha256=sha(review), assertionsUnchanged=True, qualification='NOT_RUN'), indent=2), encoding='utf8')
run = subprocess.Popen(['node', str(entry), str(adapter)], cwd=ROOT, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, encoding='utf8', creationflags=subprocess.CREATE_NO_WINDOW)
with (out/'output.txt').open('w', encoding='utf8') as log:
    for line in run.stdout:
        log.write(line); log.flush(); print(line, end='', flush=True)
code = run.wait()
(out/'process.json').write_text(json.dumps(dict(exit=code, qualification='NOT_RUN')), encoding='utf8')
sys.exit(code)
