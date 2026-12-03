"""Independently check saved joins and register their diagnostic-only scope."""
import base64
import csv
import hashlib
import json
from pathlib import Path
import tempfile

ROOT = Path(__file__).resolve().parents[2]


def read(path):
    return json.loads(Path(path).read_text(encoding='utf-8'))


def ref(path):
    path = (ROOT / path).resolve()
    with path.open('rb') as f:
        return dict(path=str(path), sha256=hashlib.file_digest(f, 'sha256').hexdigest())


def main():
    report_path = ROOT / 'artifacts/engine-functional/r16-presentmon-v260-offline/association-c24n2xmq/result.json'
    report = read(report_path)
    assert report['status'] == 'SCOPED_EXACT_PRESENT_SCHEDULER_JOIN_VERIFIED'
    assert report['qualification'] == report['deviceTimestampQualification'] == 'NOT_RUN'
    assert not report['formalAdmission'] and report['qualifiedGpuFrames'] == 0
    assert report['originalFrameCountQualification'] == 'FAIL_597_OF_600'
    assert len(report['controls']) == 15 and all(c['status'] == 'PASS' for c in report['controls'])
    assert len(report['historicalPlatformDrift']) == 2
    for field in ['hashes', 'artifactHashes']:
        for path, expected in report[field].items():
            assert ref(path)['sha256'] == expected, path
    ledger = read(report_path.parent / 'associations.json')
    decoder = ROOT / 'artifacts/engine-functional/r16-presentmon-v260-offline/run-d225unol'
    with (decoder / 'frames.csv').open(encoding='utf-8-sig', newline='') as f:
        csv_rows = list(csv.DictReader(f))
    bridge = ROOT / 'artifacts/engine-functional/r16-display-present-bridge/run-c10s5jm4'
    pairs = read(bridge / 'owned-present-pairs.json')['pairs']
    all_starts = {s['index']: (s, e) for s, e in pairs}
    assert len(csv_rows) == len(ledger['allCsvRows']) == 627
    seen = set()
    for ordinal, row in enumerate(ledger['allCsvRows']):
        assert row['csvRow'] == ordinal + 2 and row['rawCsv'] == csv_rows[ordinal]
        start, end = all_starts[row['startEventIndex']]
        assert row['startEventIndex'] not in seen
        seen.add(row['startEventIndex'])
        swap = [p for p in start['properties'] if p['name'] == 'pIDXGISwapChain']
        assert len(swap) == 1 and len(base64.b64decode(swap[0]['rawBase64'])) == 8
        assert int(row['rawCsv']['SwapChainAddress'], 16) == int.from_bytes(base64.b64decode(swap[0]['rawBase64']), 'little')
        assert row['rawCsv']['ProcessID'] == str(start['headerPid']) == '33048'
        assert row['rawCsv']['TimeInQPC'] == row['startQpc'] == start['timestamp']
        assert row['endQpc'] == end['timestamp'] and row['endEventIndex'] == end['index']
    assert len(all_starts) == 642
    assert {r['startEventIndex'] for r in ledger['unexportedPairs']} == set(all_starts) - seen
    original_frames = read(bridge / 'frame-present-associations.json')['rows']
    assert len(original_frames) == len(ledger['selectedFrames']) == 597
    selected = set()
    for frame, row in zip(original_frames, ledger['selectedFrames']):
        assert all(frame[k] == row[k] for k in ['frameSequence', 'displayTraceId', 'surfaceTraceId'])
        assert frame['pairCandidates'][0]['startEventIndex'] == row['startEventIndex']
        assert row['startEventIndex'] in seen and row['startEventIndex'] not in selected
        selected.add(row['startEventIndex'])
    assert {r['startEventIndex'] for r in ledger['outsideSelectedFrames']} == seen - selected
    assert len(seen - selected) == 30
    protected = {
        'lib/roadmap.ts': '328db984ecd387281d00a7bc67c1ac61ab249c22df2dbbc2f111f1be552aad9e',
        'docs/design/ENGINE-FUNCTIONAL-PLAN.json': 'e0c5b07fae2c5dbe08a896b5996303077847919bf235e5fc299e107152cac8bd',
        'docs/design/ENGINE-ACCEPTANCE-POLICY-v2.json': '17235509eff96614c912684c8725bfc89ac75b45ba06132bd52a8b8ae0fe4669',
        'docs/testing/R16-MEMORY-ACCEPTANCE-AMENDMENT.json': '36808b6572cf7e908f9880e329fa0ce9cbd4cff53028d4b78e333b5c4f662b65',
    }
    for path, expected in protected.items():
        assert ref(path)['sha256'] == expected
    out = Path(tempfile.mkdtemp(prefix='record-', dir=report_path.parent.parent))
    record = dict(identity='r16-presentmon-frame-association-record/1', status='HISTORICAL_PRESENT_SCHEDULER_JOIN_VERIFIED',
        report=ref(report_path), decoder=ref(decoder / 'result.json'), registrar=ref(__file__),
        exactPresentJoins=627, completeFrameJoins=597, unexportedPairsRetained=15, outsideSelectedRowsRetained=30,
        independentRawRowChecks=627, independentFrameChecks=597, corruptionControls=15,
        presentIdAllZeroAndUnused=True, originalFrameCountQualification='FAIL_597_OF_600',
        sourceFacts=report['sourceFacts'], historicalPlatformDrift=report['historicalPlatformDrift'],
        preservedAuditFailure=report['preservedAuditFailure'],
        qualification='NOT_RUN', formalAdmission=False, qualifiedGpuFrames=0,
        formalProgress=dict(accepted=33, total=48), protectedSources=protected,
        scope='Offline current decoder of historical retained ETL; exact present-to-diagnostic association, not isolated main-pass device timing or current application performance.',
        next='Reuse decoder and exact associations. For full GPU qualification, obtain actual execution timestamp coverage and per-frame scope; do not use HWS queue proxies, zero PresentId, missing frames or historical OS identity as proof. No unchanged re-capture follows from this result.')
    path = out / 'record.json'
    path.write_text(json.dumps(record, indent=2) + '\n', encoding='utf-8')
    status_path = ROOT / 'docs/testing/R16-ACCEPTANCE-V2-STATUS.json'
    status = read(status_path)
    status['currentPresentSchedulerAssociation'] = dict(record=ref(path), status=record['status'],
        exactPresentJoins=627, completeFrameJoins=597, corruptionControls=15, qualifiedGpuFrames=0,
        qualification='NOT_RUN', formalAdmission=False, scope=record['scope'], next=record['next'])
    status['next'].insert(0, 'Official standalone PresentMon2.6.0 now decodes627rows from the retained ETL; all627 match rawPID/swapchain/PresentQPC and597 complete Chromium frames join injectively. Fifteen controls and independent raw joins pass. Scheduler metrics remain diagnostic: hardware queue proxies and frame splits are explicit, PresentId0 unused, raw task108timestamps absent, historical OS DLL drift retained. Original597/600FAIL and qualifiedGpuFrames0 remain; do not repeat unchanged captures or claim Studio GPU qualification.')
    status_path.write_text(json.dumps(status, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(json.dumps(dict(record=ref(path), status=record['status'], completeFrameJoins=597, qualifiedGpuFrames=0)))


if __name__ == '__main__':
    main()
