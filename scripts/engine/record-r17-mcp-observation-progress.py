"""Validate progress against actual native images and preserve the failing baseline."""
import base64
import copy
import hashlib
import json
from pathlib import Path
import tempfile

ROOT = Path(__file__).resolve().parents[2]
paths = dict(
    baseline='artifacts/engine-functional/R17/P88-02-mcp-observation-progress/run-KPSsgb/result.json',
    current='artifacts/engine-functional/R17/P88-02-mcp-observation-progress/run-22fwZ0/result.json',
    regression='artifacts/engine-functional/R17/P88-02-mcp-observation-progress-regression/run-uLhE0o/result.json',
    static='artifacts/engine-functional/r17-mcp-progress-verification/run-526cxo8o/result.json',
)


def read(p): return json.loads(Path(p).read_text(encoding='utf8'))
def sha(p): return hashlib.sha256(Path(p).read_bytes()).hexdigest()
def rows(p): return [json.loads(line) for line in Path(p).read_text(encoding='utf8').splitlines()]


data = {k: read(ROOT / p) for k, p in paths.items()}
old_server = (ROOT / paths['baseline']).parent / 'engine-mcp-server-before.ts'
for label, report in data.items():
    for p, h in report.get('hashes', {}).items():
        target = Path(p)
        if label == 'baseline' and target.resolve() == ROOT / 'studio/server/engine-mcp-server.ts': target = old_server
        assert sha(target) == h, (label, p)
    for p, h in report.get('artifactHashes', {}).items(): assert sha(p) == h, p
actor = str(ROOT / 'scripts/engine/check-r17-mcp-observation-progress.mjs')
assert data['baseline']['hashes'][actor] == data['current']['hashes'][actor]
prepared_path = next(p for p in data['current']['hashes'] if p.endswith('prepared.json'))
prepared = read(prepared_path)
for p, h in {**prepared['sources'], **prepared['copied'], **prepared['hashes']}.items(): assert sha(p) == h, p
server = (ROOT / 'studio/server/engine-mcp-server.ts').read_text(encoding='utf8')
assert server.replace("          // callTool has validated this selection before emitting any progress.\n          // Versioned preview settings select one view; inline/default selections\n          // select 1–5. Preparation has two stages, followed by final verification.\n          const selection = params.arguments as { previewSettingsHash?: string; views?: unknown } | undefined;\n", '').replace("                ...(params.name === 'model.observe' ? {\n                  total: 3 + (selection?.previewSettingsHash ? 1 : modelObservationSelection(selection?.views).length),\n                } : {}),", "                ...(params.name === 'model.observe' ? { total: 6 } : {}),") == old_server.read_text(encoding='utf8')
for label in ['baseline', 'current', 'regression']:
    data[label + 'Raw'] = []
    for case in data[label]['cases']:
        p = next(p for p in data[label]['artifactHashes'] if p.endswith(case['id'] + '.json'))
        raw = read(p); wire = rows(Path(p).with_name(case['id'] + '-wire.jsonl'))
        if label != 'regression':
            assert raw['progress'] == [e['params'] for e in wire if e.get('method') == 'notifications/progress']
            reply = wire[-1]; assert reply['id'] == 1 and not reply['result']['isError']
            assert reply['result']['structuredContent']['images'] == [{k: v for k, v in image.items() if k not in ['actualHash', 'bytes']} for image in raw['images']]
            images = [e for e in reply['result']['content'] if e['type'] == 'image']
            assert len(images) == len(raw['images'])
            for image, metadata in zip(images, raw['images']):
                png = base64.b64decode(image['data'], validate=True)
                assert png.startswith(b'\x89PNG\r\n\x1a\n') and len(png) == metadata['bytes']
                assert hashlib.sha256(png).hexdigest() == metadata['sha256'] == metadata['actualHash']
        else:
            assert len(wire) == raw['events'] == 1
            assert raw['progressCount'] == len([e for e in wire if e.get('method') == 'notifications/progress'])
        data[label + 'Raw'].append(raw)


def audit(d):
    b = d['baseline']; assert b['status'] == 'FAIL' and len(b['cases']) == 4 and len(b['failures']) == 3
    assert b['cases'][0]['status'] == 'PASS' and all('Progress total does not match selected views' in c['error'] for c in b['cases'][1:])
    assert not b['changedInputs'] and not b['skips']
    for label, count in [('current', 4), ('regression', 3)]:
        r = d[label]; assert r['status'] == 'PASS' and len(r['cases']) == count
        assert r['failures'] == r['skips'] == r['changedInputs'] == [] and all(c['status'] == 'PASS' for c in r['cases'])
    for label in ['baseline', 'current']:
        for i, r in enumerate(d[label + 'Raw']):
            total = [6, 4, 8, 4][i]
            assert r['code'] == 0 and not r['killed'] and r['sourceUnchanged'] and r['finalReplyLast']
            assert r['expectedTotal'] == total and len(r['images']) == len(r['expectedViews']) == total - 3
            assert [m['view'] for m in r['images']] == r['expectedViews']
            assert all(m['sourceHash'] == r['sourceHash'] and m['sha256'] == m['actualHash'] for m in r['images'])
            assert [p['progress'] for p in r['progress']] == list(range(1, total + 1))
            assert all(p['progressToken'] == r['token'] and len(p['message'].encode()) <= 128 for p in r['progress'])
            assert all(p['total'] == (6 if label == 'baseline' else total) for p in r['progress'])
            assert r['qualification'] == 'NOT_RUN'
    for i, r in enumerate(d['regressionRaw']):
        assert r['code'] == 0 and not r['killed'] and r['sourceUnchanged'] and r['events'] == 1 and r['progressCount'] == 0
        assert r['imageCount'] == (1 if i == 0 else 0)
        assert r['errorCode'] == [None, 'MODEL_OBSERVATION_VIEWS', -32600][i]
    assert len(d['static']['checks']) == 2 and all(c['exitCode'] == 0 for c in d['static']['checks'])


audit(data)
controls = []
mutations = {
    'five-views-still-total-six': lambda d: d['currentRaw'][2]['progress'][0].update(total=6),
    'single-view-still-total-six': lambda d: d['currentRaw'][1]['progress'][0].update(total=6),
    'missing-stage': lambda d: d['currentRaw'][0]['progress'].pop(),
    'wrong-token': lambda d: d['currentRaw'][1]['progress'][0].update(progressToken='wrong'),
    'notification-after-response': lambda d: d['currentRaw'][0].update(finalReplyLast=False),
    'wrong-image-source': lambda d: d['currentRaw'][2]['images'][0].update(sourceHash='0' * 64),
    'no-token-notification': lambda d: d['regressionRaw'][0].update(progressCount=1),
    'invalid-selection-success': lambda d: d['regressionRaw'][1].update(errorCode=None),
    'false-qualification': lambda d: d['currentRaw'][0].update(qualification='PASS'),
}
for name, mutate in mutations.items():
    damaged = copy.deepcopy(data); mutate(damaged)
    try: audit(damaged)
    except AssertionError: controls.append(dict(id=name, rejected=True))
    else: raise AssertionError(name)
base = ROOT / 'artifacts/engine-functional/r17-mcp-progress-record'; base.mkdir(exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='record-', dir=base))
record = dict(identity='r17-mcp-observation-progress/1', status='PASS_SCOPED_PROGRESS_TOTAL', reports=paths, prepared=prepared_path,
              baseline='Real native renders returned correct views/images but fixed total6 failed1-view/5-view/preview1-view cases. Original1PASS3FAIL and unchanged actor retained.',
              productChange='Only model.observe progress.total now uses validated selection length plus3; versioned preview settings select1. Default remains6. No render, lifecycle or other command change.',
              checks=dict(actualViewSelections=4, noTokenAndFailureRegression=3, total=7, lint='PASS', targetedTypecheck='PASS'), negativeControls=controls,
              qualification='NOT_RUN', formalAdmission=False, formalProgress='33/48; R16 3/6; R17 0/6',
              limitations=['Current fixed messages fit128bytes in these cases; no new generic progress-message admission budget is claimed', 'Images verified by view/source/hash/PNG bytes, not image-quality or full media-capacity qualification', 'No latency, cancellation timing, RSS or full round qualification; private build only'],
              hashes={str(ROOT / p): sha(ROOT / p) for p in [*paths.values(), prepared_path, str(old_server), str(Path(__file__).resolve()), 'docs/design/R17-MCP-OBSERVATION-PROGRESS-v1.json']})
target = out / 'record.json'; target.write_text(json.dumps(record, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
print(json.dumps(dict(record=str(target), sha256=sha(target), checks=7, negativeControls=len(controls))))
