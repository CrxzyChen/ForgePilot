"""Audit actual I/O brackets and original accepted-input commit identities."""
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


def read(path):
    path = (ROOT / path).resolve()
    bindings[str(path)] = sha(path)
    value = json.loads(path.read_text(encoding='utf8'))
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


def trace(raw_path):
    path = Path(raw_path).parent / 'player-stderr.jsonl'
    bindings[str(path)] = sha(path)
    rows = []
    for line in path.read_bytes().splitlines():
        try:
            rows.append(json.loads(line))
        except (ValueError, UnicodeError):
            pass
    return rows


def io_work(raw):
    rows, summary = raw['audioIoRows'], raw['audioIoSummary']
    assert summary['retired'] and not summary['overflow']
    assert 0 < len(rows) == summary['records'] <= summary['recordLimit'] == 128
    assert 0 < summary['bytes'] <= summary['byteLimit'] == 65536
    assert [r['sequence'] for r in rows] == list(range(len(rows))), 'IO_SEQUENCE_GAP'
    for row in rows:
        assert row['ok'] is True and row['error'] is None, 'REAL_AUDIO_IO_FAILED'
        assert int(row['unixAfterNs']) >= int(row['unixBeforeNs']), 'IO_CLOCK_ORDER'
        assert row['identity']['operation'] in ['inventory', 'read-decode']
    reads = [r for r in rows if r['identity']['operation'] == 'read-decode']
    assert len(reads) == 4 and len({r['identity']['contentHash'] for r in reads}) == 4
    for row in reads:
        assert row['identity']['projectPath'] and len(row['identity']['contentHash']) == 64
    inventory = [r for r in rows if r['identity']['operation'] == 'inventory']
    assert len(inventory) >= 6
    assert all(r['identity']['hostSession'] == raw['inventory']['hostSession'] for r in inventory), 'IO_HOST_CHANGED'
    return dict(records=len(rows), bytes=summary['bytes'], realReadDecodeSpans=4,
                realInventorySpans=len(inventory), durationsNs=[int(r['unixAfterNs']) - int(r['unixBeforeNs']) for r in rows],
                rootProductChanged=False, qualification='NOT_RUN')


def input_proof(raw, rows):
    io_work(raw)
    assert len(raw['postedIoInput']) == 18 and len(raw['ioInputReplies']) == 3
    assert raw['birthFiletime100ns'] and raw['ownedTitle']
    requests = [r for r in raw['requests'] if r['request']['requestId'].startswith('io-input:')]
    assert len(requests) == 3
    # The frozen helper waits for tick >= each target, then records its actual
    # enqueue tick. Preserve scheduler overshoot; never rewrite it to the target.
    assert all(target <= request['tick'] < next_action for request, target, next_action in
               zip(requests, [90, 210, 330], [120, 240, 360])), 'INPUT_SCHEDULE_CHANGED'
    assert [r['requestId'] for r in raw['ioInputReplies']] == [r['request']['requestId'] for r in requests]
    for reply in raw['ioInputReplies']:
        assert reply['error'] is None and reply['status'] == 'ready'
        assert reply['hostSession'] == raw['inventory']['hostSession'] and reply['generation'] == 1
    keys = [r for r in rows if r.get('stage') == 'key-received' and r['details']['physicalKey'] == 'Enter']
    assert len(keys) == 18 and [r['details']['pressed'] for r in keys] == [True, False] * 9
    decisions = [r for r in rows if r.get('stage') == 'input-decision' and r['details']['action'] == 'ui:activate']
    assert len(decisions) == 18 and [r['details']['value'] for r in decisions] == [1.0, 0.0] * 9
    spans = [r for r in raw['audioIoRows'] if r['identity']['operation'] == 'inventory'
             and r['identity']['hostSession'] == raw['inventory']['hostSession'] and r['identity']['generation'] == 1]
    committed = [r for r in rows if r.get('stage') == 'inputs-committed']
    observations, overlap = [], []
    sequences = []
    for decision in decisions:
        details = decision['details']
        assert details['accepted'] is True and details['receipt']['accepted'] is True, 'GAMEPLAY_INPUT_REJECTED'
        sequence = details['receipt']['sequence']
        sequences.append(sequence)
        commits = [r for r in committed if sequence in r['details']['sequences']]
        assert len(commits) == 1 and commits[0]['tick'] > decision['tick'], 'INPUT_COMMIT_MISSING_DUPLICATED_OR_OUT_OF_ORDER'
        bracket = decision['clockBridge']
        before, after = int(bracket['unixBeforeNs']), int(bracket['unixAfterNs'])
        assert before <= after
        enclosed = [r['sequence'] for r in spans if int(r['unixBeforeNs']) <= before <= after <= int(r['unixAfterNs'])]
        item = dict(sequence=sequence, value=details['value'], acceptedAtTick=decision['tick'],
                    committedTick=commits[0]['tick'], inputUnixBeforeNs=str(before), inputUnixAfterNs=str(after),
                    enclosedActualIoSpans=enclosed)
        observations.append(item)
        if details['value'] == 1.0 and enclosed:
            overlap.append(item)
    assert len(set(sequences)) == 18
    assert overlap, 'NO_ACCEPTED_GAMEPLAY_INPUT_FULLY_ENCLOSED_IN_ONE_REAL_IO_SPAN'
    return dict(actualPostedKeyEvents=18, acceptedInputs=18, committedExactlyOnce=18,
                enclosedPressInputs=len(overlap), overlaps=overlap, allInputs=observations,
                hostSession=raw['inventory']['hostSession'], physicalInput='NOT_MEASURED',
                guestReadInputToVisible='NOT_MEASURED', numericPerformanceQualification='NOT_RUN')


def main():
    pair_path = Path(sys.argv[1]).resolve()
    pair = read(pair_path)
    assert len(pair['groups']) == 2
    build = read(pair_path.parent.parent / 'result.json')
    assert build['status'] == 'PASS'
    method = read(build['method'])
    contract = read(method['contract'])
    assert contract['identity'] == 'r16-native-audio-io-input-observation/1'
    baseline = read(contract['failureBaseline'])
    assert baseline['status'] == 'PASS'
    out = Path(tempfile.mkdtemp(prefix='io-audit-', dir=pair_path.parent))
    cases, groups, raws, unexecuted = [], [], {}, []

    def case(identity, function):
        try:
            value = function()
            cases.append(dict(id=identity, status='PASS', details=value))
            return value
        except Exception:
            cases.append(dict(id=identity, status='FAIL', error=traceback.format_exc()))
            return None

    for group in pair['groups']:
        name = group['name']
        gate, raw = read(group['capture']), read(group['raw'])
        assert gate['status'] == 'PASS' and raw['status'] == 'CAPTURED_NOT_QUALIFIED'
        assert raw['playerExit'] == raw['observerExit'] == 0 and raw['lastTick'] >= 700
        signal, clocks = read(group['signal']), read(group['clocks'])
        rows = trace(group['raw'])
        raws[name] = raw
        groups.append(dict(name=name, capture=group['capture'], raw=group['raw'], signal=group['signal'],
                           signalCases=signal['cases'], originalSignalCasesNotRun=15-len(signal['cases']),
                           clocks=group['clocks'], clockCases=clocks['cases']))

        def original_checks():
            assert signal['status'] == clocks['status'] == 'PASS'
            assert len(signal['cases']) == 15 and len(clocks['cases']) == 9
            assert all(c['status'] == 'PASS' for c in signal['cases'] + clocks['cases'])
            return dict(originalSignalCases=15, originalClockCases=9)

        case(name + '-original-sound-and-clock-cases', original_checks)
        case(name + '-actual-io-spans-and-real-four-decodes', lambda: io_work(raw))

        def wire():
            actual = [r for r in rows if r.get('kind') == 'r16-native-audio-io/1']
            path = Path(group['raw']).parent / 'player-stderr.jsonl'
            size = 0
            for line in path.read_bytes().splitlines():
                try:
                    row = json.loads(line)
                except (ValueError, UnicodeError):
                    continue
                if row.get('kind') == 'r16-native-audio-io/1':
                    size += len(line) + 1
            assert actual == raw['audioIoRows'] and size == raw['audioIoSummary']['bytes'], 'IO_WIRE_MISMATCH'
            return dict(records=len(actual), bytes=size)

        case(name + '-exact-bounded-io-wire', wire)
        proof = case(name + '-actual-pending-io-input-and-authoritative-commit', lambda: input_proof(raw, rows))
        if name == 'on':
            case('original-full-work-owner-and-mixer-assertions', lambda: original.validate_work(raw))
        else:
            def disabled():
                assert not raw['audioWorkRows'] and raw['audioWorkSummary'] is None
                return dict(richWorkRecords=0, actualIoTraceEnabled=True)

            case('disabled-rich-work-remains-absent', disabled)
        if proof:
            def negatives():
                changes = [
                    ('missing-io-record', lambda v, t: v['audioIoRows'].pop()),
                    ('io-overflow', lambda v, t: v['audioIoSummary'].update(overflow=True)),
                    ('wrong-host', lambda v, t: [r['identity'].update(hostSession='session:wrong') for r in v['audioIoRows'] if r['identity']['operation'] == 'inventory']),
                    ('no-single-io-enclosure', lambda v, t: [r.update(unixAfterNs=r['unixBeforeNs']) for r in v['audioIoRows'] if r['identity']['operation'] == 'inventory']),
                    ('input-rejected', lambda v, t: [r['details'].update(accepted=False) for r in t if r.get('stage') == 'input-decision']),
                    ('input-never-committed', lambda v, t: [r['details'].update(sequences=[]) for r in t if r.get('stage') == 'inputs-committed']),
                ]
                results = []
                for identity, mutate in changes:
                    value, altered = copy.deepcopy(raw), copy.deepcopy(rows)
                    mutate(value, altered)
                    try:
                        input_proof(value, altered)
                    except (AssertionError, KeyError):
                        results.append(dict(id=identity, status='PASS', scope='Offline corrupted evidence rejected; not host execution'))
                    else:
                        raise AssertionError('NEGATIVE_ACCEPTED:' + identity)
                return results

            case(name + '-six-corrupted-io-input-evidence-rejections', negatives)
        else:
            unexecuted.append(dict(id=name + '-six-corrupted-io-input-evidence-rejections',
                                   status='NOT_RUN', reason='Actual input enclosure baseline failed; do not claim corruptions of an invalid baseline as rejections.'))
    def same_mode():
        off, on = raws['off'], raws['on']
        assert '--r16-native-audio-io-trace' in off['command']
        assert off['command'][:-1] + ['--r16-audio-work-trace', off['command'][-1]] == on['command']
        for key in ['endpoint', 'endpointCount', 'sampleRate', 'channels']:
            assert off['observerReady'][key] == on['observerReady'][key]
        return dict(sameBinary=off['command'][0], sameEndpoint=True, richFlagOnlyDifference=True)

    case('same-executable-device-and-io-observer-only-rich-flag-differs', same_mode)
    bindings[str(Path(__file__).resolve())] = sha(Path(__file__).resolve())
    assert all(sha(p) == expected for p, expected in bindings.items())
    failures = [c for c in cases if c['status'] == 'FAIL']
    report = dict(identity='r16-native-audio-io-input-audit/1', status='FAIL' if failures else 'PASS',
                  cases=cases, failures=failures, skips=[], changedInputs=[], hashes=bindings, groups=groups,
                  checksNotRun=unexecuted,
                  actualPair=str(pair_path), qualification='NOT_RUN', rootProductChanged=False,
                  scope='Actual inventory/read-decode spans and accepted ordinary posted input committed by original audit sequence. All sampled outcomes retained. Physical/guest-to-visible input, callback CPU, distinct devices and whole P85 remain outside this scope.',
                  formalProgress='33/48;R16accepted3/6;P85-02ACTIVE;fourAudioPlanCasesNOT_RUN')
    (out / 'result.json').write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
    print(json.dumps(dict(status=report['status'], path=str(out / 'result.json'), cases=[(c['id'], c['status']) for c in cases], bindings=len(bindings))))
    return 1 if failures else 0


if __name__ == '__main__':
    raise SystemExit(main())
