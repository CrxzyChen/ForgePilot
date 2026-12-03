"""Bind the completed diagnostic and preserve renderer code before changing it."""
import hashlib
import json
import pathlib
import tempfile

root = pathlib.Path.cwd()
read = lambda p: json.loads(pathlib.Path(p).read_text(encoding='utf8'))
sha = lambda p: hashlib.sha256(pathlib.Path(p).read_bytes()).hexdigest()
capture = root/'artifacts/engine-product/N08/studio-engine-profile-prepared-nkQUkL/capture-uTpwQl'
gate_path = root/'artifacts/engine-functional/N08/studio-engine-profile-renderer-cpu/run-QzhZ7d/result.json'
gate, raw = read(gate_path), read(capture/'result.json')
counts = read(capture/'renderer-sample-counts.json')
assert gate['status'] == 'PASS' and gate['failures'] == gate['skips'] == gate['changedInputs'] == []
assert counts['samples'] == 11051 and counts['invalidTimeDeltas'] == [dict(index=1102,node=40,delta=-7)]
assert counts['timeAttribution'] == 'NOT_COMPUTED'
assert raw['measurement']['commits'] == 943 and raw['measurement']['draws'] == dict(attempts=926,pending=271,complete=655)
assert raw['profileRuntime']['status'] == 'running' and raw['measurement']['overload'] is None
assert raw['retirement'] == dict(checked=13,alive=[]) and raw['exit'] == dict(code=0,signal=None)
ledger = read(capture/'ledger.json')['report']
assert ledger['status'] == ledger['completionClock']['status'] == 'COMPLETE'
assert ledger['omitted'] == ledger['completionClock']['omitted'] == 0
assert len(ledger['commits']) == 943
hashes = {}
for mapping in [gate['hashes'], gate['artifactHashes'], counts['bindings']]:
    for p,h in mapping.items():
        assert sha(p) == h, p
        hashes[p] = h
failure = root/'artifacts/engine-product/N08/scalar-charge-renderer-analysis.log'
assert 'assert(row && Number.isFinite(delta) && delta >= 0)' in failure.read_text(encoding='utf8')
for p in [gate_path, capture/'renderer-sample-counts.json', failure, pathlib.Path(__file__)]:
    hashes[str(p)] = sha(p)
out = pathlib.Path(tempfile.mkdtemp(prefix='renderer-retention-before-',dir=root/'artifacts/engine-product/N08'))
source = root/'studio/electron/renderer/webgl3d-renderer.ts'
snapshot = out/'webgl3d-renderer.ts'
snapshot.write_bytes(source.read_bytes())
record = dict(identity='n08-renderer-retention-before/1',qualification='NOT_RUN',
    diagnostic=dict(measurement=raw['measurement'],graphics=raw['actualGraphics'],retirement=raw['retirement'],exit=raw['exit'],
        samples=counts['samples'],invalidTimeDeltas=counts['invalidTimeDeltas'],owners=counts['owners'],weightedAttribution='REJECTED',
        limitation=counts['limitation']),
    source=str(source),snapshot=str(snapshot),sha256=sha(source),hashes=hashes)
path=out/'result.json'
path.write_text(json.dumps(record,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
contract=dict(identity='n08-renderer-retention-loops/1',status='FROZEN_BEFORE_IMPLEMENTATION',before=path.relative_to(root).as_posix(),
    change='Replace temporary filter/flatMap/map arrays in per-draw OBJ, texture and animation retention collection with direct insertion into the existing Sets. Keep the three collection/release stages in their original order, including LOD validation before OBJ release. No inter-frame cache or public contract change.',
    ownership='All sets remain local to one draw transaction and are discarded with it. No persistent DTO, resource or device ownership is introduced; existing deletion, model/animation retention, context loss and pending transaction cancellation remain authoritative.',
    invariants=['Exact ordered resource keys and full LOD validation, visible/space/transform predicates and UV/blob/linear texture distinctions.', 'Same malformed-reference failures, original release-stage order and zero mutation of input snapshots.', 'No tick/cadence/budget/quality changes; ordinary Studio mixed entry with original geometry and lifecycle checks.'],
    verification='Differential execution of frozen original expressions over captured ordinary frames and neutral visibility/LOD/hash/texture mutations, temporary array work counts, type/lint/architecture checks, real ordinary window and visual inspection. Counts are not timing or GPU/OS/input qualification.')
contract_path=root/'docs/development/contracts/N08-RENDERER-RETENTION-LOOPS.json'
with contract_path.open('x',encoding='utf8') as f: json.dump(contract,f,ensure_ascii=False,indent=2);f.write('\n')
print(json.dumps(dict(before=str(path),boundFiles=len(hashes)),ensure_ascii=True))
