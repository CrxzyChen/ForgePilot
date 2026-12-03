"""Join retained presents exactly; scheduler metrics never become device queries."""
import base64
from collections import Counter
import copy
import csv
from decimal import Decimal
import hashlib
import json
import math
from pathlib import Path
import tempfile

ROOT = Path(__file__).resolve().parents[2]
CONTRACT = ROOT / 'docs/testing/R16-PRESENTMON-FRAME-ASSOCIATION-v2.json'


def read(path):
    return json.loads(Path(path).read_text(encoding='utf-8'))


def sha(path):
    with Path(path).open('rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()


def prop(event, name, kind, width):
    values = [p for p in event['properties'] if p['name'] == name]
    assert len(values) == 1 and values[0]['inType'] == kind and values[0]['bytes'] == width
    raw = base64.b64decode(values[0]['rawBase64'], validate=True)
    assert len(raw) == width
    return int.from_bytes(raw, 'little')


def index_pairs(pairs):
    indexed = {}
    for start, end in pairs:
        assert start['id'] == 42 and end['id'] == 43
        assert start['headerPid'] == end['headerPid'] == 33048
        assert start['threadId'] == end['threadId'] and int(end['timestamp']) >= int(start['timestamp'])
        assert prop(end, 'Result', 8, 4) == 0
        key = (start['headerPid'], prop(start, 'pIDXGISwapChain', 16, 8), int(start['timestamp']))
        assert key not in indexed
        indexed[key] = (start, end)
    return indexed


def associate_csv(rows, pairs):
    indexed = index_pairs(pairs)
    joined, used = [], set()
    for ordinal, row in enumerate(rows):
        assert row['TimeInQPC'].isdigit() and row['CPUStartQPC'].isdigit()
        key = (int(row['ProcessID']), int(row['SwapChainAddress'], 16), int(row['TimeInQPC']))
        assert key in indexed and key not in used, 'Missing or ambiguous exact present identity'
        used.add(key)
        start, end = indexed[key]
        assert int(row['PresentFlags']) == prop(start, 'Flags', 8, 4)
        assert int(row['SyncInterval']) == prop(start, 'SyncInterval', 8, 4)
        assert abs(Decimal(row['MsInPresentAPI']) - Decimal(int(end['timestamp']) - key[2]) / 10000) < Decimal('0.000000001')
        for name in ['MsGPUBusy', 'MsGPUTime', 'MsGPUWait', 'MsGPULatency']:
            value = Decimal(row[name])
            assert value.is_finite() and value >= 0
        assert abs(Decimal(row['MsGPUTime']) - Decimal(row['MsGPUBusy']) - Decimal(row['MsGPUWait'])) <= Decimal('0.0002')
        joined.append(dict(csvRow=ordinal + 2, startEventIndex=start['index'], endEventIndex=end['index'],
                           startQpc=start['timestamp'], endQpc=end['timestamp'], rawCsv=row))
    return joined, [dict(startEventIndex=s['index'], endEventIndex=e['index'], startQpc=s['timestamp'])
                    for key, (s, e) in indexed.items() if key not in used]


def historical_platform_drift(path, expected, actual, rules):
    return any(Path(rule['path']).resolve() == Path(path).resolve()
               and rule['expected'] == expected and rule['actual'] == actual for rule in rules)


def main():
    policy, hashes = read(CONTRACT), {}

    def bind(path, expected=None):
        path = (ROOT / path).resolve()
        value = sha(path)
        assert expected is None or value == expected, str(path)
        hashes[str(path)] = value
        return path

    def receipt(ref):
        return read(bind(ref['path'], ref['sha256']))

    bind(CONTRACT)
    bind(__file__)
    decoder, bridge, clock, ownership = [receipt(policy[k]) for k in ['decoder', 'bridge', 'clock', 'temporalOwnership']]
    receipt(policy['inherits'])
    failure = receipt(policy['preservedFailure'])
    bind(failure['script']['path'], failure['script']['sha256'])
    assert failure['status'] == 'FAIL_HISTORICAL_PLATFORM_CURRENCY'
    assert decoder['status'] == 'OFFLINE_ROWS_AVAILABLE_UNQUALIFIED'
    assert decoder['command']['exitCode'] == 0 and not decoder['command']['timedOut'] and not decoder['changedInputs']
    assert bridge['status'] == clock['status'] == ownership['status'] == 'PASS'
    platform_changes = []
    for report in [decoder, bridge, clock, ownership]:
        for field in ['hashes', 'artifactHashes']:
            for path, expected in report.get(field, {}).items():
                actual = sha(ROOT / path)
                if (report is clock and field == 'hashes' and actual != expected
                        and historical_platform_drift(path, expected, actual, policy['historicalPlatformDrift'])):
                    bind(path, actual)
                    platform_changes.append(dict(path=path, historicalSha256=expected, currentSha256=actual,
                                                 disposition='HISTORICAL_ENVIRONMENT_NOT_READMITTED'))
                    continue
                if str((ROOT / path).resolve()) not in hashes:
                    bind(path, expected)
                else:
                    assert hashes[str((ROOT / path).resolve())] == expected
    assert len(platform_changes) == 2
    for ref in policy['upstream']:
        bind(ref['path'], ref['sha256'])
    gpu_source = Path(policy['upstream'][1]['path']).read_text(encoding='utf-8')
    assert 'Use queue packet duration as a proxy for dma duration' in gpu_source
    assert 'Note this is incorrect' in gpu_source
    assert 'mProcessFrameInfo.find(pEvent->ProcessId)' in gpu_source
    assert ownership['cases'][1]['recordQueuePacketTimestamps'] == 0
    clock_dir = (ROOT / policy['clock']['path']).parent
    header = read(clock_dir / 'raw/native-result.json')
    data = base64.b64decode(header['headerBase64'])
    assert header['timestampMode'] == 'RAW_ORIGINAL_CLOCK'
    assert int.from_bytes(data[256:264], 'little') == 10000000
    assert int.from_bytes(data[272:276], 'little') == 1
    decoder_dir = (ROOT / policy['decoder']['path']).parent
    stderr = (decoder_dir / 'stderr.txt').read_text(encoding='utf-16')
    assert stderr.strip() == '', repr(stderr)
    stdout = (decoder_dir / 'stdout.txt').read_text(encoding='utf-16')
    assert stdout.strip() == 'Started recording.'
    # This generic console message is not a live-capture claim: the bound argv uses --etl_file.
    assert decoder['command']['argv'][1] == '--etl_file'
    with (decoder_dir / 'frames.csv').open(encoding='utf-8-sig', newline='') as f:
        rows = list(csv.DictReader(f))
    bridge_dir = (ROOT / policy['bridge']['path']).parent
    pair_data = read(bridge_dir / 'owned-present-pairs.json')
    assert not pair_data['rejected']
    pairs = pair_data['pairs']
    frames = read(bridge_dir / 'frame-present-associations.json')
    assert len(rows) == 627 and len(pairs) == 642 and len(frames['rows']) == 597
    joined, unexported = associate_csv(rows, pairs)
    by_index = {r['startEventIndex']: r for r in joined}
    selected, used = [], set()
    for frame in frames['rows']:
        assert frame['status'] == 'UNIQUE_CONSERVATIVE_CONTAINMENT' and len(frame['pairCandidates']) == 1
        p = frame['pairCandidates'][0]
        row = by_index[p['startEventIndex']]
        assert row['endEventIndex'] == p['endEventIndex'] and row['startQpc'] == p['startQpc'] and row['endQpc'] == p['endQpc']
        assert row['csvRow'] not in used
        used.add(row['csvRow'])
        selected.append(dict(frameSequence=frame['frameSequence'], displayTraceId=frame['displayTraceId'],
                             surfaceTraceId=frame['surfaceTraceId'], **row))
    assert len(unexported) == 15 and len(joined) - len(selected) == 30
    assert all(r['PresentId'] == '0' for r in rows)
    controls = []
    mutations = [
        ('wrong-pid', lambda r: r[0].update(ProcessID='1')),
        ('wrong-swapchain', lambda r: r[0].update(SwapChainAddress='0x1')),
        ('one-tick-nearest-match-rejected', lambda r: r[0].update(TimeInQPC=str(int(r[0]['TimeInQPC']) + 1))),
        ('cpu-start-is-not-present-start', lambda r: r[0].update(TimeInQPC=r[0]['CPUStartQPC'])),
        ('duplicate-present-row', lambda r: r.append(copy.deepcopy(r[0]))),
        ('wrong-api-duration', lambda r: r[0].update(MsInPresentAPI='999')),
        ('wrong-sync-interval', lambda r: r[0].update(SyncInterval='999')),
        ('missing-gpu-observation', lambda r: r[0].update(MsGPUBusy='NA')),
        ('nonfinite-gpu-observation', lambda r: r[0].update(MsGPUBusy='NaN')),
        ('negative-gpu-observation', lambda r: r[0].update(MsGPUBusy='-1')),
        ('inconsistent-busy-plus-wait', lambda r: r[0].update(MsGPUTime='0')),
    ]
    for name, mutate in mutations:
        detached = copy.deepcopy(rows)
        mutate(detached)
        try:
            associate_csv(detached, pairs)
        except (AssertionError, ArithmeticError, ValueError):
            controls.append(dict(id=name, status='PASS'))
        else:
            raise AssertionError('Corruption admitted: ' + name)
    reversed_rows, _ = associate_csv(list(reversed(rows)), pairs)
    assert {r['startEventIndex'] for r in reversed_rows} == set(by_index)
    controls.append(dict(id='row-order-does-not-define-identity', status='PASS'))
    known = policy['historicalPlatformDrift'][0]
    assert historical_platform_drift(known['path'], known['expected'], known['actual'], policy['historicalPlatformDrift'])
    for name, path, expected, actual in [
        ('unknown-module-not-exempt', 'C:/Windows/System32/unknown.dll', known['expected'], known['actual']),
        ('unknown-old-module-not-exempt', known['path'], '0' * 64, known['actual']),
        ('subsequent-module-change-not-exempt', known['path'], known['expected'], '0' * 64),
    ]:
        assert not historical_platform_drift(path, expected, actual, policy['historicalPlatformDrift'])
        controls.append(dict(id=name, status='PASS'))
    stats = {}
    for name in ['MsGPUBusy', 'MsGPUTime', 'MsGPUWait', 'MsGPULatency', 'MsUntilDisplayed']:
        values = sorted(Decimal(r['rawCsv'][name]) for r in selected)
        stats[name] = dict(n=len(values), p95=str(values[math.ceil(len(values) * .95) - 1]), max=str(values[-1]),
                           scope='SCHEDULER_DERIVED_DIAGNOSTIC_NOT_MAIN_PASS_DEVICE_QUERY')
    out = Path(tempfile.mkdtemp(prefix='association-', dir=ROOT / 'artifacts/engine-functional/r16-presentmon-v260-offline'))
    ledger = out / 'associations.json'
    ledger.write_text(json.dumps(dict(selectedFrames=selected, allCsvRows=joined, unexportedPairs=unexported,
        outsideSelectedFrames=[r for r in joined if r['csvRow'] not in used], originalFrameStates=frames['originalFrameStates'],
        originalFrameBoundaries=frames['originalFrameBoundaries']), indent=2) + '\n', encoding='utf-8')
    assert all(sha(p) == h for p, h in hashes.items())
    result = dict(identity=policy['identity'], status='SCOPED_EXACT_PRESENT_SCHEDULER_JOIN_VERIFIED',
        exportedRows=627, exactRawPresentJoins=627, selectedCompleteFrameJoins=597, unexportedPairs=15,
        outsideSelectedRows=30, controls=controls, diagnosticMetrics=stats, sourceFacts=dict(
            hardwareQueueDurationCanBeProxy=True, processLevelAccumulation=True, runningPacketSplitCanMisattribute=True,
            rawRecordQueuePacketTimestamps=0, presentIdAllZeroAndUnused=True),
        originalFrameCountQualification='FAIL_597_OF_600', deviceTimestampQualification='NOT_RUN', qualifiedGpuFrames=0,
        historicalPlatformDrift=platform_changes, preservedAuditFailure=policy['preservedFailure'],
        decoderPreExecutionOsIdentity='NOT_CAPTURED_NO_PERFORMANCE_ADMISSION',
        qualification='NOT_RUN', formalAdmission=False, hashes=hashes,
        artifactHashes={str(ledger): sha(ledger)}, limits=policy['limitations'])
    path = out / 'result.json'
    path.write_text(json.dumps(result, indent=2) + '\n', encoding='utf-8')
    print(json.dumps(dict(result=str(path), status=result['status'], selectedFrames=597,
                          controls=len(controls), diagnostics=stats)), flush=True)


if __name__ == '__main__':
    main()
