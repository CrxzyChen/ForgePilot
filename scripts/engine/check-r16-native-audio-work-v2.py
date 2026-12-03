"""Versioned full audit of corrected observation; preserve previous failed pair."""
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
    # Preserve every original full work/owner/mixer assertion.
    return original.validate_work(raw)


def main():
    pair_path = Path(sys.argv[1]).resolve()
    pair = read(pair_path)
    assert pair['status'] in ['PASS', 'FAIL'] and len(pair['groups']) == 2
    build = read(pair_path.parent.parent / 'result.json')
    assert build['status'] == 'PASS'
    baseline = read(ROOT / 'artifacts/engine-functional/r16-native-audio-work/prepared-tknn7fxw/pair-cffnaru2/partial-audit-9f3u3602/result.json')
    assert baseline['status'] == 'FAIL'
    method = read(build['method'])
    assert read(method['contract'])['identity'] == 'r16-native-ordinary-audio-work-observation/2'
    out = Path(tempfile.mkdtemp(prefix='audit-v2-', dir=pair_path.parent))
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
        assert raw['status'] == 'CAPTURED_NOT_QUALIFIED' and raw['lastTick'] >= 700
        assert raw['playerExit'] == raw['observerExit'] == 0
        assert raw['workTraceEnabled'] == (name == 'on')
        signal = read(description['signal'])
        clock_path = Path(description['clocks'])
        clock = read(clock_path)
        raw_groups[name] = raw
        groups.append(dict(name=name, capture=description['capture'], raw=description['raw'],
                           signal=description['signal'], signalCases=signal['cases'],
                           clock=str(clock_path), clockCases=clock['cases'],
                           supplementalClock=False, originalSignalCasesNotRun=15-len(signal['cases'])))
        def clocks():
            assert clock['status'] == 'PASS' and len(clock['cases']) == 9
            assert all(c['status'] == 'PASS' for c in clock['cases'])
            return dict(path=str(clock_path), cases=9)

        case(name + '-original-nine-clock-cases', clocks)

        def sound():
            assert signal['status'] == 'PASS' and len(signal['cases']) == 15, 'ORIGINAL_SIGNAL_FAILURE_OR_CASES_NOT_RUN'
            assert all(c['status'] == 'PASS' for c in signal['cases'])
            return dict(path=description['signal'], cases=15)

        case(name + '-original-fifteen-sound-cases', sound)
        if name == 'off':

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
                        ('incomplete-owner-retirement', lambda v: v['audioWorkRows'][-1]['audio']['work'].update(ownerFinished=False)),
                        ('retained-PCM', lambda v: v['audioWorkRows'][-1]['audio']['work']['output'].update(residentBytes=384000)),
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

                case('nine-corrupted-full-work-evidence-rejections', negatives)

    def mode_difference():
        off, on = raw_groups['off'], raw_groups['on']
        assert off['command'] + ['--r16-audio-work-trace'] == on['command']
        for key in ['endpoint', 'endpointCount', 'sampleRate', 'channels']:
            assert off['observerReady'][key] == on['observerReady'][key]
        assert off['inventory']['generation'] == on['inventory']['generation'] == 1
        return dict(sameExecutable=off['command'][0], onlyNewFlagDiffers=True, fullInstrumentationCpuOrRssNeutrality='UNESTABLISHED')

    case('same-ordinary-executable-and-endpoint-only-new-flag-differs', mode_difference)
    bindings[str(Path(__file__).resolve())] = sha(Path(__file__).resolve())
    assert not [p for p, expected in bindings.items() if sha(p) != expected]
    failures = [c for c in cases if c['status'] == 'FAIL']
    report = dict(identity='r16-native-ordinary-audio-work-audit/2', status='FAIL' if failures else 'PASS',
                  cases=cases, failures=failures, skips=[], changedInputs=[], hashes=bindings, groups=groups,
                  qualification='NOT_RUN', rootProductChanged=False, originalPair=str(pair_path),
                  previousMethodFailure=str(ROOT / 'artifacts/engine-functional/r16-native-audio-work/prepared-tknn7fxw/pair-cffnaru2/partial-audit-9f3u3602/result.json'), terminalCorrection='Existing normal close audio.finish then observe before native_audio.take; original close actions unchanged.',
                  scope='Version2 actual ordinary off/on pair after terminal observation correction. Original sound and clock results retained individually. Full original work/owner assertions apply; earlier v1 failed pair remains unchanged. No callback CPU, pending-native-I/O input or full formal acceptance claim.',
                  formalProgress='33/48;R16accepted3/6;P85-02ACTIVE;fourAudioPlanCasesNOT_RUN')
    (out / 'result.json').write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
    print(json.dumps(dict(status=report['status'], path=str(out / 'result.json'), cases=[(c['id'], c['status']) for c in cases], bindings=len(bindings))))
    return 1 if failures else 0


if __name__ == '__main__':
    raise SystemExit(main())
