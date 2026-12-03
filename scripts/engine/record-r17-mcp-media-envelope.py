"""Audit media wire capacity separately from rendering, package execution and RSS."""
import base64
import copy
import hashlib
import json
from pathlib import Path
import tempfile
import zlib

ROOT = Path(__file__).resolve().parents[2]
paths = dict(
    baseline='artifacts/engine-functional/R17/P88-02-mcp-media-envelope/run-NtgYjS/result.json',
    admission='artifacts/engine-functional/R17/P88-02-mcp-media-envelope/run-5V8rjM/result.json',
    package='artifacts/engine-functional/R17/P88-02-mcp-package-media/run-GvAdcR/result.json',
    initialPackage='artifacts/engine-functional/R17/P88-02-mcp-package-media/run-Bm30iC/result.json',
    model='artifacts/engine-functional/R17/P88-02-mcp-observation-progress/run-Lsm8Ym/result.json',
    wire='artifacts/engine-functional/R17/P88-02-mcp-wire-boundary/run-6wbDTq/result.json',
    output='artifacts/engine-functional/R17/P88-02-mcp-output-owner/run-C09QDE/result.json',
    guard='artifacts/r10-architecture/P68-01/run-bPBNSi/result.json',
    static='artifacts/engine-functional/r17-mcp-media-verification/run-fs4pnbdi/result.json',
)


def read(p): return json.loads(Path(p).read_text(encoding='utf8'))
def sha(p): return hashlib.sha256(Path(p).read_bytes()).hexdigest()
def rows(p): return [json.loads(line) for line in Path(p).read_text(encoding='utf8').splitlines()]


data = {k: read(ROOT / p) for k, p in paths.items()}
for label, report in data.items():
    for p, h in report.get('hashes', {}).items():
        target = (ROOT / paths[label]).parent / report['sourceSnapshots'][p] if label == 'baseline' else Path(p)
        if label == 'initialPackage' and target.name == 'check-r17-mcp-package-media.mjs':
            target = (ROOT / paths[label]).parent / 'actor-before.mjs'
        assert sha(target) == h, (label, p)
    for p, h in report.get('artifactHashes', {}).items(): assert sha(p) == h, p
actor = 'scripts/engine/check-r17-mcp-media-envelope.ts'
baseline_actor = next(h for p, h in data['baseline']['hashes'].items() if Path(p).resolve() == ROOT / actor)
assert baseline_actor == sha(ROOT / actor)
prepared_path = next(p for p in data['package']['hashes'] if p.endswith('prepared.json'))
prepared = read(prepared_path)
for p, h in {**prepared['sources'], **prepared['copied'], **prepared['hashes']}.items(): assert sha(p) == h, p
for label in ['package', 'model']:
    data[label + 'Raw'] = []
    for case in data[label]['cases']:
        p = next(p for p in data[label]['artifactHashes'] if p.endswith(case['id'] + '.json'))
        raw = read(p); wire = rows(Path(p).with_name(case['id'] + '-wire.jsonl'))
        reply = wire[-1]; assert reply['id'] == 1
        images = [e for e in reply['result']['content'] if e['type'] == 'image']
        if label == 'package':
            assert raw == case['details'] and len(images) == raw['imageCount']
            if images:
                png = base64.b64decode(images[0]['data'], validate=True)
                assert hashlib.sha256(png).hexdigest() == raw['expectedHash'] == raw['returnedHash']
                assert len(png) == raw['expectedBytes'] == raw['returnedBytes'] == 32 * 1024 * 1024
                assert png.startswith(b'\x89PNG\r\n\x1a\n')
                cursor = 8; padding = 0
                while cursor < len(png):
                    size = int.from_bytes(png[cursor:cursor+4], 'big')
                    kind = png[cursor+4:cursor+8]; end = cursor + size + 12
                    assert end <= len(png)
                    assert zlib.crc32(png[cursor+4:end-4]) == int.from_bytes(png[end-4:end], 'big')
                    if kind == b'npAd': padding += 1
                    cursor = end
                assert cursor == len(png) and padding == 1 and kind == b'IEND'
                assert 'SYNTHETIC_RECEIPT_NOT_REAL_PACKAGE_EXECUTION' in reply['result']['structuredContent']['limitation']
                assert raw['wireBytes'] == Path(p).with_name(case['id'] + '-wire.jsonl').stat().st_size
        else:
            assert raw['progress'] == [e['params'] for e in wire if e.get('method') == 'notifications/progress']
            assert len(images) == len(raw['images'])
            for image, binding in zip(images, raw['images']):
                png = base64.b64decode(image['data'], validate=True)
                assert hashlib.sha256(png).hexdigest() == binding['sha256'] == binding['actualHash']
        data[label + 'Raw'].append(raw)


def audit(d):
    b = d['baseline']; assert b['status'] == 'FAIL' and len(b['cases']) == 7 and len(b['failures']) == 5
    assert not b['changedInputs'] and not b['skips']
    assert [c['status'] for c in b['cases']] == ['PASS', 'FAIL', 'FAIL', 'FAIL', 'FAIL', 'FAIL', 'PASS']
    assert all('Missing expected exception' in c['error'] for c in b['failures'])
    for label, count in [('admission', 7), ('package', 2), ('model', 4), ('wire', 5), ('output', 5), ('guard', 4)]:
        r = d[label]; assert r['status'] == 'PASS' and len(r['cases']) == count
        assert r['failures'] == r['skips'] == r['changedInputs'] == [] and all(c['status'] == 'PASS' for c in r['cases'])
    a = d['admission']['cases']
    assert a[0]['details']['modelRawBytes'] == 104857600 and a[0]['details']['packageRawBytes'] == 33554432 and a[0]['details']['noTruncation']
    assert a[1]['details']['plusOneRawByteRejected'] and a[2]['details']['countAndShapeRejected']
    assert a[3]['details'] == dict(invalidVariants=13, validVariants=6)
    assert a[4]['details'] == dict(exactBytesIncludingLf=3153920, plusOneRejected=True)
    assert a[5]['details']['escapedBytesCounted'] and a[5]['details']['nonPlainAndCycleRejected']
    assert a[6]['details']['existingExceptionEnvelopeRetained']
    for i, r in enumerate(d['packageRaw']):
        assert r['exitCode'] == 0 and r['signal'] is None
        assert r['code'] == (None if i == 0 else 'PACKAGE_FILE_BUDGET') and r['toolError'] == (i == 1)
        assert r['expectedBytes'] == 33554432 + i and r['imageCount'] == (1 if i == 0 else 0)
        assert not r['killed'] and r['sourceUnchanged'] and r['artifactUnchanged']
        assert r['packageExecution'] == r['qualification'] == 'NOT_RUN'
        if i == 0: assert r['returnedBytes'] == 33554432 and r['returnedHash'] == r['expectedHash'] and r['wireBytes'] > 16 * 1024 * 1024
        else: assert r['returnedBytes'] == 0 and r['wireBytes'] < 4096
    for i, r in enumerate(d['modelRaw']):
        total = [6, 4, 8, 4][i]
        assert r['code'] == 0 and not r['killed'] and r['sourceUnchanged'] and r['finalReplyLast']
        assert len(r['images']) == total - 3 and [m['view'] for m in r['images']] == r['expectedViews']
        assert all(m['sourceHash'] == r['sourceHash'] and m['sha256'] == m['actualHash'] for m in r['images'])
        assert [p['progress'] for p in r['progress']] == list(range(1, total + 1)) and all(p['total'] == total for p in r['progress'])
        assert r['qualification'] == 'NOT_RUN'
    assert len(d['static']['checks']) == 2 and all(c['exitCode'] == 0 for c in d['static']['checks'])


audit(data)
controls = []
mutations = {
    'shrunk-model-capacity': lambda d: d['admission']['cases'][0]['details'].update(modelRawBytes=20971520),
    'plus-one-accepted': lambda d: d['admission']['cases'][1]['details'].update(plusOneRawByteRejected=False),
    'malformed-base64-not-tested': lambda d: d['admission']['cases'][3]['details'].update(invalidVariants=0),
    'missing-lf-accounting': lambda d: d['admission']['cases'][4]['details'].update(exactBytesIncludingLf=3153919),
    'archive-image-truncated': lambda d: d['packageRaw'][0].update(returnedBytes=1),
    'process-failed': lambda d: d['packageRaw'][0].update(exitCode=1),
    'archive-overflow-accepted': lambda d: d['packageRaw'][1].update(imageCount=1),
    'fake-package-execution': lambda d: d['packageRaw'][0].update(packageExecution='PASS'),
    'native-image-source-mismatch': lambda d: d['modelRaw'][2]['images'][0].update(sourceHash='0' * 64),
    'image-counter-only-qualification': lambda d: d['modelRaw'][0].update(qualification='PASS'),
}
for name, mutate in mutations.items():
    damaged = copy.deepcopy(data); mutate(damaged)
    try: audit(damaged)
    except AssertionError: controls.append(dict(id=name, rejected=True))
    else: raise AssertionError(name)
base = ROOT / 'artifacts/engine-functional/r17-mcp-media-record'; base.mkdir(exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='record-', dir=base))
record = dict(identity='r17-mcp-media-envelope/1', status='PASS_SCOPED_MEDIA_ENVELOPE', reports=paths, prepared=prepared_path,
              baseline='Original2PASS5FAIL, complete source snapshots and identical actor retained. Missing wire admission, not lack of all domain image limits.',
              productChange='Selected media success families check image count, PNG MIME, canonical Base64, per-image decoded capacity and3MiB+8192 non-image wire bytes including LF before final serialization. Existing exception rule unchanged.',
              observationCorrection='Initial2/2 archive gate asserted exit0 but its raw code field was overwritten by the tool error code. Original actor/results and initial record-yh9tx65u retained; only observation now separates exitCode from code. Same2assertion cases rerun and current auditor requires exitCode0. No product/assertion change.',
              checks=dict(admission=7, syntheticArchiveRealWire=2, actualNativeModelViews=4, originalWire=5, originalOutput=5, dependencyGuard=4, total=27, lint='PASS', targetedTypecheck='PASS'), negativeControls=controls,
              qualification='NOT_RUN', formalAdmission=False, formalProgress='33/48; R16 3/6; R17 0/6',
              limitations=['Private ordinary bundle only, no installed release', 'Maximum model DTOs are admission fixtures; ordinary native images separately verified', '32MiB PNG carries an ancillary padding chunk and synthetic hash-bound archived receipt; no package execution success asserted', 'No pre-allocation, repeated-file-read, decoded-image, image-quality, RSS or latency qualification', 'Generic progress payloads and other return families remain separate'],
              hashes={str(ROOT / p): sha(ROOT / p) for p in [*paths.values(), prepared_path, str(Path(__file__).resolve()), 'docs/design/R17-MCP-MEDIA-ENVELOPE-v1.json', 'artifacts/engine-functional/r17-mcp-media-record/record-yh9tx65u/record.json', 'artifacts/engine-functional/R17/P88-02-mcp-package-media/run-Bm30iC/actor-before.mjs']})
target = out / 'record.json'; target.write_text(json.dumps(record, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
print(json.dumps(dict(record=str(target), sha256=sha(target), checks=27, negativeControls=len(controls))))
