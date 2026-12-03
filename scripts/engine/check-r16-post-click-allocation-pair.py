"""Compare current full/compact observer samples without claiming RSS causality."""
import hashlib
import json
from pathlib import Path
import tempfile

ROOT = Path(__file__).resolve().parents[2]
OUT = Path(tempfile.mkdtemp(prefix='pair-', dir=ROOT/'artifacts/engine-functional/r16-post-click-allocation-sampling'))
bindings = {}


def read(path):
    path = ROOT/path
    raw = path.read_bytes()
    bindings[str(path)] = hashlib.sha256(raw).hexdigest()
    return json.loads(raw)


parents = [
    ('artifacts/engine-functional/R16/post-click-allocation-sampling/run-eiqNys/result.json',
     'artifacts/engine-functional/r16-post-click-allocation-sampling/evidence-1eqzbbk8/result.json'),
    ('artifacts/engine-functional/R16/post-click-compact-allocation-sampling/run-diD560/result.json',
     'artifacts/engine-functional/r16-post-click-compact-allocation-sampling/evidence-shc2h9oh/result.json'),
]
analyses = []
specs = []
results = []
for gate_path, audit_path in parents:
    gate = read(gate_path)
    audit = read(audit_path)
    assert gate['status'] == audit['status'] == 'PASS' and len(audit['cases']) == 3
    for path, expected in audit['bindings'].items():
        with Path(path).open('rb') as stream:
            actual = hashlib.file_digest(stream, 'sha256').hexdigest()
        assert actual == expected, path
        bindings[path] = actual
    spec = read(gate['cases'][0]['details']['specialization'])
    specs.append(spec)
    analysis = read(Path(gate['cases'][0]['details']['output'])/'current-allocation-analysis.json')
    analyses.append(analysis)
    results.append({'gate': gate_path, 'audit': audit_path, 'ticks': audit['cases'][1]['details']['ticks']})
assert specs[0]['source'] == specs[1]['source']
assert specs[0]['appRoot'] == specs[1]['appRoot']
assert specs[0]['originalSha256'] == specs[1]['originalSha256']
assert len(specs[0]['edits']) == 7 and len(specs[1]['edits']) == 8
assert specs[0]['edits'][1:] == specs[1]['edits'][1:-1]
assert specs[1]['edits'][-1] == {
    'before': 'onRuntimeState(s=>{window.lifecycleRuntime={tick:s.tick,status:s.status,sessionId:s.sessionId,generation:s.generation}})',
    'after': 'onRuntimePublication(p=>{const s=p.runtime;window.lifecycleRuntime={tick:s.tick,status:s.status,sessionId:s.sessionId,generation:s.generation}})',
}
source = 'studio/workspace/runtime-publication-subscription.ts'
for analysis, result in zip(analyses, results):
    renderer, main = analysis['summaries'][5:]
    observed = [r for r in renderer['bySource'] if r['source'].replace('\\', '/').endswith(source)]
    result.update({'rendererEstimatedMiB': renderer['estimatedSelfBytes']/1048576,
                   'mainEstimatedMiB': main['estimatedSelfBytes']/1048576,
                   'subscriptionEstimatedBytes': sum(r['estimatedBytes'] for r in observed),
                   'rendererTopSources': renderer['bySource'][:12], 'mainTopSources': main['bySource'][:12]})
assert results[0]['subscriptionEstimatedBytes'] == 207512840
assert results[1]['subscriptionEstimatedBytes'] == 0
node = next(n for n in analyses[0]['summaries'][5]['topCallsites'] if n['estimatedSelfBytes'] == 207512840)
assert node['location']['generated']['url'].replace('\\','/').endswith('/preload/preload.cjs')
assert node['location']['source']['line'] == 29
path = Path(__file__).resolve()
bindings[str(path)] = hashlib.sha256(path.read_bytes()).hexdigest()
result = {'identity':'r16-post-click-allocation-pair/1', 'status':'PASS',
          'cases': [
              {'id':'same-current-build-and-one-observer-substitution','status':'PASS'},
              {'id':'both-original-workloads-and-three-dpr-static-pixels','status':'PASS'},
              {'id':'preload-observer-callsite-present-only-with-full-state-subscription','status':'PASS'},
          ],
          'profiles':results, 'bindings':bindings,
          'finding':'The isolated-world full-state observer callback accounts for207512840sampled cumulative bytes in this full profile and no sampled bytes at that source in the compact profile. Product Workbench consumes publications in both runs.',
          'limits':'Sampling/tick counts differ. No exact causal subtraction, retained-byte conclusion or RSS qualification. Earlier compact long failure and current original122.89453125MiB failure remain. Unknown/native/V8 API allocations stay unattributed.',
          'qualification':'NOT_RUN'}
path = OUT/'result.json'
path.write_text(json.dumps(result, ensure_ascii=False, indent=2)+'\n', encoding='utf-8')
print(json.dumps({'status':result['status'], 'cases':len(result['cases']), 'profiles':[{k:r[k] for k in ['ticks','rendererEstimatedMiB','mainEstimatedMiB','subscriptionEstimatedBytes']} for r in results]}))
print(path)
