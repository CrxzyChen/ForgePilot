"""Versioned partial audit: retain failed sound and missing owner observations."""
import copy
import hashlib
import importlib.util
import json
import sys
import tempfile
import traceback
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
bindings = {}


def sha(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def read(path, verify=True):
    path = (ROOT / path).resolve()
    bindings[str(path)] = sha(path)
    value = json.loads(path.read_text(encoding='utf8'))
    if verify:
        assert not value.get('changedInputs') and not value.get('skips'), path
        for field in ['hashes', 'artifactHashes']:
            for item, expected in value.get(field, {}).items():
                item = (ROOT / item).resolve()
                assert sha(item) == expected, item
                bindings[str(item)] = expected
    return value


original_path = ROOT / 'scripts/engine/check-r16-native-audio-work.py'
spec = importlib.util.spec_from_file_location('original_work_audit', original_path)
original = importlib.util.module_from_spec(spec)
spec.loader.exec_module(original)
bindings[str(original_path)] = sha(original_path)


def ordinary_work(raw):
    rows, summary = raw['audioWorkRows'], raw['audioWorkSummary']
    assert raw['workTraceEnabled'] and summary['retired'] and not summary['overflow']
    assert 0 < len(rows) == summary['records'] <= summary['recordLimit'] == 8192
    assert 0 < summary['bytes'] <= summary['byteLimit'] == 2097152
    assert [r['sequence'] for r in rows] == list(range(len(rows))), 'WORK_RECORD_SEQUENCE_GAP'
    ordinary = [r for r in rows if r['stage'] == 'after-audio-sync']
    assert [r['tick'] for r in ordinary] == list(range(1, raw['lastTick'] + 1)), 'MISSING_COMMITTED_TICK_WORK'
    assert len(rows) == len(ordinary), 'V1_PARTIAL_SCOPE_CHANGED'
    outputs = []
    for row in ordinary:
        assert int(row['unixAfterNs']) >= int(row['unixBeforeNs'])
        audio = row['audio']
        assert audio is not None and audio['fatal'] is None
        work = audio['work']
        assert work['diagnostic'] is None
        for key, limit in [('activeOperations', 1), ('queuedOperations', 4), ('pendingPresentations', 1)]:
            assert isinstance(work[key], int) and 0 <= work[key] <= limit, 'UNBOUNDED_NATIVE_QUEUE:' + key
        output = work['output']
        assert 0 <= output['voices'] <= 32 and 0 <= output['decodes'] <= 4
        assert 0 <= output['residentBytes'] <= 1536000
        original.meter(row['mixer'])
        outputs.append(output)
    assert max(v['voices'] for v in outputs) == 32
    assert max(v['decodes'] for v in outputs) == 4
    assert max(v['residentBytes'] for v in outputs) == 1536000
    hot = [r for r in ordinary if 100 <= r['tick'] <= 660]
    assert hot and all(r['audio']['work']['output']['decodes'] == 4 for r in hot), 'HOT_DECODE_COUNT_CHANGED'
    original.meter(summary['mixer'], terminal=True)
    return dict(records=len(rows), bytes=summary['bytes'], actualCommittedTicks=raw['lastTick'], decodes=4,
                hotRepeatedDecode=0, sharedPcmPeakBytes=1536000, activeVoicesPeak=32,
                queuePeak=max(r['audio']['work']['queuedOperations'] for r in rows),
                activeOperationPeak=max(r['audio']['work']['activeOperations'] for r in rows),
                pendingPresentationPeak=max(r['audio']['work']['pendingPresentations'] for r in rows),
                actualMixer=summary['mixer'], newMainObserverMicros=summary['observerMicros'],
                retiredNativePortOwner='NOT_OBSERVED', terminalNativePortPcm='NOT_OBSERVED',
                inputDuringPendingNativeIo='NOT_MEASURED', deviceCallbackCpu='NOT_MEASURED', qualification='NOT_RUN')


def main():
    pair_path, off_clock = map(lambda v: Path(v).resolve(), sys.argv[1:3])
    pair = read(pair_path)
    assert pair['status'] == 'FAIL' and len(pair['groups']) == 2
    build = read(pair_path.parent.parent / 'result.json')
    assert build['status'] == 'PASS'
    read(pair_path.parent / 'initial-audit-failure/result.json')
    out = Path(tempfile.mkdtemp(prefix='partial-audit-', dir=pair_path.parent))
    cases, groups, raw_groups = [], [], {}

    def case(identity, function):
        try:
            details = function()
            cases.append(dict(id=identity, status='PASS', details=details))
            return details
        except Exception:
            cases.append(dict(id=identity, status='FAIL', error=traceback.format_exc()))
            return None

    for description in pair['groups']:
        name = description['name']
        gate, raw = read(description['capture']), read(description['raw'])
        assert gate['status'] == 'PASS'
        assert raw['status'] == 'CAPTURED_NOT_QUALIFIED' and raw['lastTick'] == 700
        assert raw['playerExit'] == raw['observerExit'] == 0
        assert raw['workTraceEnabled'] == (name == 'on')
        signal = read(description['signal'])
        clock_path = off_clock if name == 'off' else Path(description['clocks'])
        clock = read(clock_path)
        assert len(clock['cases']) == 9 and all(c['status'] == 'PASS' for c in clock['cases'])
        raw_groups[name] = raw
        groups.append(dict(name=name, capture=description['capture'], raw=description['raw'],
                           signal=description['signal'], signalCases=signal['cases'],
                           clock=str(clock_path), clockCases=clock['cases'],
                           supplementalClock=name == 'off', originalSignalCasesNotRun=13 if name == 'off' else 0))
        case(name + '-original-nine-clock-cases', lambda: dict(path=str(clock_path), cases=9))

        def sound():
            assert signal['status'] == 'PASS' and len(signal['cases']) == 15, 'ORIGINAL_SIGNAL_FAILURE_AND_13_NOT_RUN' if name == 'off' else 'ORIGINAL_SIGNAL_FAILURE'
            assert all(c['status'] == 'PASS' for c in signal['cases'])
            return dict(path=description['signal'], cases=15)

        case(name + '-original-fifteen-sound-cases', sound)
        if name == 'off':
            assert [c['status'] for c in signal['cases']] == ['PASS', 'FAIL']

            def disabled():
                assert not raw['audioWorkRows'] and raw['audioWorkSummary'] is None
                return dict(records=0, snapshotReads='Disabled getter control PASS; not measured physical callbacks')

            case('disabled-work-records-and-summary-absent', disabled)
        else:
            detail = case('actual-ordinary-work-and-retired-mixer-sources', lambda: ordinary_work(raw))

            def wire():
                path = Path(description['raw']).parent / 'player-stderr.jsonl'
                bindings[str(path)] = sha(path)
                rows, total = [], 0
                for line in path.read_bytes().splitlines():
                    try:
                        row = json.loads(line)
                    except (ValueError, UnicodeError):
                        continue
                    if row.get('kind') == 'r16-native-audio-work/1':
                        rows.append(row)
                        total += len(line) + 1
                assert rows == raw['audioWorkRows'] and total == raw['audioWorkSummary']['bytes'], 'RAW_WORK_WIRE_MISMATCH'
                return dict(records=len(rows), bytes=total, raw=str(path))

            case('exact-bounded-work-wire', wire)

            def terminal():
                rows = [r for r in raw['audioWorkRows'] if r['stage'] == 'after-audio-owner-retirement']
                assert len(rows) == 1, 'NATIVE_PORT_TERMINAL_OBSERVATION_MISSING'
                work = rows[0]['audio']['work']
                assert work['ownerFinished'] and work['output']['residentBytes'] == 0
                return work

            case('actual-native-port-terminal-owner-and-pcm', terminal)
            if detail:

                def negatives():
                    changes = [
                        ('missing-work-tick', lambda v: v['audioWorkRows'].pop(5)),
                        ('overflow-hidden', lambda v: v['audioWorkSummary'].update(overflow=True)),
                        ('unbounded-native-queue', lambda v: v['audioWorkRows'][0]['audio']['work'].update(queuedOperations=5)),
                        ('extra-hot-decode', lambda v: v['audioWorkRows'][119]['audio']['work']['output'].update(decodes=5)),
                        ('silent-mixer-counter', lambda v: v['audioWorkSummary']['mixer'].update(successfulSamplesLowerBound=0)),
                        ('undropped-measured-source', lambda v: v['audioWorkSummary']['mixer'].update(measuredVoicesDropped=95)),
                        ('unflushed-sample-carry', lambda v: v['audioWorkSummary']['mixer'].update(unflushedSampleUpperBound=1)),
                    ]
                    results = []
                    for identity, change in changes:
                        value = copy.deepcopy(raw)
                        change(value)
                        try:
                            ordinary_work(value)
                        except (AssertionError, KeyError):
                            results.append(dict(id=identity, status='PASS', scope='Offline corrupted evidence rejected; not host execution'))
                        else:
                            raise AssertionError('NEGATIVE_ACCEPTED:' + identity)
                    return results

                case('seven-corrupted-partial-work-evidence-rejections', negatives)

    def mode_difference():
        off, on = raw_groups['off'], raw_groups['on']
        assert off['command'] + ['--r16-audio-work-trace'] == on['command']
        for key in ['endpoint', 'endpointCount', 'sampleRate', 'channels']:
            assert off['observerReady'][key] == on['observerReady'][key]
        assert off['inventory']['generation'] == on['inventory']['generation'] == 1
        return dict(sameExecutable=off['command'][0], onlyNewFlagDiffers=True, fullSignalNeutrality='UNESTABLISHED')

    case('same-ordinary-executable-and-endpoint-only-new-flag-differs', mode_difference)
    bindings[str(Path(__file__).resolve())] = sha(Path(__file__).resolve())
    assert not [p for p, expected in bindings.items() if sha(p) != expected]
    failures = [c for c in cases if c['status'] == 'FAIL']
    report = dict(identity='r16-native-ordinary-audio-work-partial-audit/1', status='FAIL' if failures else 'PASS',
                  cases=cases, failures=failures, skips=[], changedInputs=[], hashes=bindings, groups=groups,
                  qualification='NOT_RUN', rootProductChanged=False, originalPair=str(pair_path),
                  terminalGapCause='Normal close_native_window finishes and takes native_audio before post-event-loop observer. Meter Source drops do not prove port PCM or owner retirement.',
                  scope='Partial actual ordinary off/on pair. Original off sound clock failure and 13 unexecuted sound cases remain; supplemental off nine clocks pass. On fifteen sounds/nine clocks and 700 work records observed. No neutrality or complete native port retirement claim.',
                  formalProgress='33/48;R16accepted3/6;P85-02ACTIVE;fourAudioPlanCasesNOT_RUN')
    (out / 'result.json').write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
    print(json.dumps(dict(status=report['status'], path=str(out / 'result.json'), cases=[(c['id'], c['status']) for c in cases], bindings=len(bindings))))
    return 1 if failures else 0


if __name__ == '__main__':
    raise SystemExit(main())
