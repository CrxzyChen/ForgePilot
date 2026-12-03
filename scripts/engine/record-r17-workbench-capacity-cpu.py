import argparse
import hashlib
import json
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
parser = argparse.ArgumentParser()
for key in ['capacity', 'cpu', 'analysis']:
    parser.add_argument('--' + key, required=True)
args = vars(parser.parse_args())

def read(path):
    return json.loads((ROOT / path).read_text(encoding='utf8'))

def sha(path):
    return hashlib.sha256((ROOT / path).read_bytes()).hexdigest()

def ref(path):
    return dict(path=str((ROOT / path).resolve()), sha256=sha(path))

receipts = {key: read(path) for key, path in args.items()}
bindings = {}
for key, r in receipts.items():
    assert r['status'] == 'PASS'
    if key == 'analysis':
        values = r['bindings']
        assert r['samples'] > 0 and r['qualification'] == 'DIAGNOSTIC_ONLY'
    else:
        assert r['failures'] == r['skips'] == r['changedInputs'] == []
        assert len(r['cases']) == 1 and r['cases'][0]['status'] == 'PASS'
        ui = r['cases'][0]['details']
        assert ui['sourceRestored'] and ui['errors'] == [] and len(ui['cases']) == 3
        assert all(c['status'] == 'PASS' for c in ui['cases'])
        assert [c['id'] for c in ui['cases']] == ['one-inline-boundary', 'sixteen-medium-files', 'two-large-complete-files']
        values = {**r['hashes'], **r['artifactHashes']}
    for path, digest in values.items():
        resolved = str((ROOT / path).resolve())
        assert resolved not in bindings or bindings[resolved] == digest
        bindings[resolved] = digest
for path, digest in bindings.items():
    assert sha(path) == digest, path

capacity = receipts['capacity']['cases'][0]['details']
observation = read(capacity['observations'])
analysis = receipts['analysis']
parent = ROOT / 'artifacts/engine-functional/r17-workbench-capacity-cpu-record'
parent.mkdir(parents=True, exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='record-', dir=parent))
record = dict(
    identity='r17-workbench-capacity-cpu-record/1',
    status='SCOPED_CAPACITY_VERIFIED_MAIN_CPU_ATTRIBUTED_FULL_PERFORMANCE_PENDING',
    receipts={key: ref(Path(path)) for key, path in args.items()}, recorder=ref(Path(__file__)),
    profiles=[ref(Path('docs/testing/R17-WORKBENCH-CAPACITY-PROFILE-v2.json')), ref(Path('docs/testing/R17-WORKBENCH-CAPACITY-CPU-DIAGNOSTIC-v1.json'))],
    priorCapacity=ref(Path('artifacts/engine-functional/r17-workbench-capacity-record/record-hhlsmyj8/record.json')),
    priorCpuDiagnostic=dict(receipt=ref(Path('artifacts/engine-functional/R17/P88-01-workbench-capacity-cpu/run-9kFfdu/result.json')),
                            analysis=ref(Path('artifacts/engine-functional/r17-workbench-capacity-cpu/run-Q5VTKC/analysis-v2.json')),
                            checker=ref(Path('artifacts/engine-functional/r17-workbench-capacity-cpu/run-Q5VTKC/profile-checker-source.mjs')),
                            analyzer=ref(Path('artifacts/engine-functional/r17-workbench-capacity-cpu/run-Q5VTKC/analysis-source-v2.mjs')),
                            reason='Retain the first diagnostic. The later run follows observer-only lint corrections (unused capture/import) and explicit baseline selection; no product optimization or favorable-sample selection.'),
    capacityCases=capacity['cases'], sampledMainRssPeak=capacity['sampledMainRssPeak'],
    eventLoop=observation['eventLoop'], cpuSamples=analysis['samples'], owners=analysis['owners'],
    findings=[
        'All three ordinary Electron capacity journeys deliver complete metadata and every exact text file, apply atomically and restore through a fully reviewed addressed inverse. No product implementation changed after the revision-control increment.',
        'Repeated full durable-byte hashing remains measurable CPU work despite removal of recurring DTO parsing/cloning/serialization. It is split into bounded asynchronous I/O chunks, so total sampled hash CPU is not a single blocking interval.',
        'Mapped main-process stacks also include synchronous Git commands, history capture and transaction persistence, plus native worker startup. Their presence does not by itself attribute the longest event-loop stall to one stack. Observer sampling/getAppMetrics cost, idle, GC and unknown/native frames remain explicit.',
    ],
    limitations=[
        'Fixed capacity baselines only, one journey per profile per run; not the original eight warm plus twenty-four measured semantic-operation qualification.',
        'Event-loop delay is diagnostic and not user input-to-visible latency. V8 sampling includes profiler overhead and estimates observed time; inclusive stacks overlap.',
        'Sampled RSS is not peak RSS qualification. Electron process working-set observations do not cover all task-service/native children. No complete memory-lifetime qualification.',
        'R16 dependencies, deferred second physical audio output and existing historical glTF assertion failures remain unchanged. No installation/publication or active-client replacement.',
    ],
    next='Freeze and exercise a targeted failure baseline for ordinary desktop main-thread blocking (including read-only Git command dispatch and transaction/approval work), then implement measured isolation without weakening source, approval, audit or atomic recovery guards. Continue full R17/R18 qualification separately.',
    formalAdmission=False, qualification='DIAGNOSTIC_AND_SCOPED_CAPACITY_ONLY', formalProgress=dict(accepted=33, total=48),
)
target = out / 'record.json'
target.write_text(json.dumps(record, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
status_path = ROOT / 'docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json'
before = status_path.read_bytes(); (out / 'status-before.json').write_bytes(before)
status = json.loads(before)
status['currentWorkbenchCapacity'] = status['currentWorkbenchCapacityCpu'] = ref(target)
status_path.write_text(json.dumps(status, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
print(json.dumps(dict(record=str(target), capacityCases=3, cpuSamples=analysis['samples'], formalProgress='33/48')))
