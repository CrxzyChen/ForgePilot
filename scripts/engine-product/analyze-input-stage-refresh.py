"""Preserve original validation; attribute callback work on the renderer clock."""
import hashlib
import json
import math
import pathlib
import subprocess
import sys
import tempfile

root = pathlib.Path.cwd()
read = lambda p: json.loads(pathlib.Path(p).read_text(encoding='utf8'))
sha = lambda p: hashlib.sha256(pathlib.Path(p).read_bytes()).hexdigest()
raw_path = pathlib.Path(sys.argv[1]).resolve()
raw = read(raw_path)
source = root / 'scripts/engine-product/analyze-input-latency.py'
code = source.read_text(encoding='utf8')
before = "assert trace['overflow']==0 and len(trace['rows'])<=16384"
assert code.count(before) == 1
code = code.replace(before, "assert trace['overflow']==0 and len(trace['rows'])<=32768")
out = pathlib.Path(tempfile.mkdtemp(prefix='input-stage-validation-', dir=root/'artifacts/engine-product/N08'))
generated = out / 'analyze.py'; generated.write_text(code, encoding='utf8')
(out/'derivation.json').write_text(json.dumps(dict(source=str(source), sha256=sha(source), generated=str(generated), generatedSha256=sha(generated), change='Optional trace bound matches frozen32768 queue capacity; original120input/PNG/sequence/budget/retirement assertions unchanged.'), indent=2)+'\n', encoding='utf8')
if not (raw_path.parent/'input-latency-analysis.json').exists():
    subprocess.run(['python', str(generated), str(raw_path)], check=True, capture_output=True)
analysis = read(raw_path.parent/'current-presentation-queue-analysis.json')
host = read(raw_path.parent/'input-host-stages-analysis.json')
events = raw['presentationInputTrace']['rows']
assert raw['presentationInputTrace']['overflow'] == 0 and len(events) <= 32768
starts, spans = {}, []
for kind, at, *_ in events:
    if kind in [5, 7]:
        assert not starts
        starts[kind] = at
    if kind in [6, 8]:
        assert kind-1 in starts
        spans.append((starts.pop(kind-1), at, kind))
assert not starts
rows = []
for i, row in enumerate(analysis['cohort']):
    begin = raw['inputRendererTimes'][i]['started']
    commit = begin + row['commandToCommitMs']; end = begin + row['commandToPublicationMs']
    callback = sum(max(0, min(end, t)-max(commit, s)) for s,t,_ in spans)
    assert 0 <= callback <= end-commit+1e-6
    rows.append(dict(**row, renderCallbackMs=callback, outsideRenderCallbacksMs=end-commit-callback))


def stats(values):
    v = sorted(values)
    return dict(samples=len(v), p50=v[math.ceil(.5*len(v))-1], p95=v[math.ceil(.95*len(v))-1], maximum=v[-1]) if v else None


cpu = raw['presentationInputTrace'].get('cpu')
cpu_summary = None
if cpu is not None:
    assert 0 < len(cpu) <= 128
    assert all(math.isfinite(r['elapsedMs']) and r['elapsedMs'] >= 0 for r in cpu)
    cpu_summary = dict(samples=len(cpu), scope=raw['presentationInputTrace']['cpuScope'],
        elapsedMs=stats([r['elapsedMs'] for r in cpu]),
        phases={k:stats([r['phases'].get(k,0) for r in cpu]) for k in sorted({k for r in cpu for k in r['phases']})},
        subcosts={k:stats([r['subcosts'].get(k,0) for r in cpu]) for k in sorted({k for r in cpu for k in r['subcosts']})})
record = dict(identity='n08-input-stage-refresh-analysis/1', status='FULL120_SAME_CLOCK_STAGES_VALIDATED', qualification='NOT_RUN',
    renderer=analysis['summary'], host=host['summary'],
    callbackSplit={k:stats([r[k] for r in rows]) for k in ['renderCallbackMs','outsideRenderCallbacksMs']},
    acceptedCaptureMs=stats([r['accepted']['observerMs'] for r in raw['inputs']]),
    cpu=cpu_summary, cohort=rows,
    negativeControls=analysis['negativeControls']+analysis['queueNegativeControls']+host['negativeControls']+read(raw_path.parent/'input-latency-analysis.json')['negativeControls'],
    limits=['Percentiles are not additive. Host and renderer durations use independent clocks; no absolute cross-clock subtraction.',
        'Callback wall time includes synchronous driver calls and diagnostics; it is not pure CPU execution. Outside callbacks includes other renderer work and scheduling.',
        'Accepted capture time includes IPC/compositor/readback/PNG and overlaps rendering. Do not subtract it from input upper bound to claim physical latency.',
        'Optional CPU observer preserves its last128completed transaction bound and excludes generator suspension; that subset does not cover all120inputs.'],
    hashes={str(p):sha(p) for p in [raw_path, pathlib.Path(__file__),raw_path.parent/'current-presentation-queue-analysis.json',raw_path.parent/'input-host-stages-analysis.json',raw_path.parent/'input-latency-analysis.json']})
target=raw_path.parent/'input-stage-refresh-analysis.json'; assert not target.exists()
target.write_text(json.dumps(record,indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(path=str(target),callbackSplit=record['callbackSplit'],cpu=cpu_summary,negativeControls=len(record['negativeControls']))))
