"""Correlate retained boundary events without promoting proxies to GPU timings."""
from collections import Counter
from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
import re
import tempfile
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parents[2]
RAW = ROOT / 'artifacts/engine-functional/r16-controlled-gpu-decoder/run-t1kmpwaq'
NATIVE = ROOT / 'artifacts/engine-functional/r16-native-process-etl/run-34etll95'
NS = {'e': 'http://schemas.microsoft.com/win/2004/08/events/event'}


def read(path):
    return json.loads(path.read_text(encoding='utf-8-sig'))


def sha(path):
    h = hashlib.sha256()
    with path.open('rb') as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b''):
            h.update(block)
    return h.hexdigest()


def stamp(value):
    match = re.fullmatch(r'(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)\.(\d{7})Z', value)
    assert match, value
    dt = datetime.strptime(match[1], '%Y-%m-%dT%H:%M:%S').replace(tzinfo=timezone.utc)
    delta = dt - datetime(1970, 1, 1, tzinfo=timezone.utc)
    return (delta.days * 86400 + delta.seconds) * 10000000 + int(match[2])


def number(value):
    return int(value, 16) if value.startswith('0x') else int(value)


def pair(events):
    pending, poisoned, pairs, rejected = {}, set(), [], []
    for event in sorted(events, key=lambda e: (e['time'], e['index'])):
        key, start = event['key'], event['start']
        if key in poisoned:
            rejected.append({'index': event['index'], 'reason': 'QUARANTINED_KEY'})
        elif start and key in pending:
            rejected.append({'index': event['index'], 'prior': pending.pop(key)['index'], 'reason': 'DUPLICATE_START'})
            poisoned.add(key)
        elif start:
            pending[key] = event
        elif key not in pending:
            rejected.append({'index': event['index'], 'reason': 'END_WITHOUT_START'})
        else:
            prior = pending.pop(key)
            pairs.append({'kind': key[0], 'key': key[1:], 'startIndex': prior['index'],
                          'endIndex': event['index'], 'startUnix100ns': prior['time'],
                          'endUnix100ns': event['time'], 'elapsed100ns': event['time'] - prior['time'],
                          'startPayload': prior['payload'], 'endPayload': event['payload']})
    rejected.extend({'index': e['index'], 'reason': 'START_WITHOUT_END'} for e in pending.values())
    return pairs, rejected


def run():
    base = ROOT / 'artifacts/engine-functional/r16-controlled-packet-correlation'
    base.mkdir(exist_ok=True)
    out = Path(tempfile.mkdtemp(prefix='run-', dir=base))
    rows, bindings, events, maps = [], {}, [], {}

    def bind(path):
        bindings[str(path.resolve())] = sha(path)

    def inputs():
        for folder in [RAW, NATIVE]:
            receipt = read(folder / 'result.json')
            assert receipt['status'] == 'PASS'
            bind(folder / 'result.json')
            for label, expected in receipt['artifactHashes'].items():
                path = Path(label)
                assert sha(path) == expected, label
                bind(path)
        # Raw inputs are tied to the prior full-read receipts. Do not silently
        # require unrelated current runtime revisions for historical analysis.
        assert read(RAW / 'decoder-result.json')['complete'] is True
        owned = read(NATIVE / 'owned-process-fields.json')['rows']
        assert any(e['pid'] == 39060 and e['commandLineRoleFlag'] == 'gpu-process' for e in owned)
        maps.update(read(RAW / 'context-maps.json'))
        host = ROOT / 'artifacts/engine-functional/r16-studio-wpr-window/retry-0tbdq6o4/result.json'
        bind(host)
        assert read(host)['status'] == 'FAIL'
        bind(Path(__file__))
        bind(ROOT / 'docs/testing/R16-CONTROLLED-PACKET-CORRELATION.json')
        return {'originalHost': 'FAIL', 'scope': 'retained artifact bytes; no current runtime acceptance'}

    def load():
        expected = Counter()
        for row in read(RAW / 'counts.json'):
            expected[(row['provider'], row['task'], row['opcode'], row['version'])] = row['actual']
        actual = Counter()
        for index, line in enumerate((RAW / 'events.xml-lines').open(encoding='utf8')):
            node = ET.fromstring(line)
            system = node.find('e:System', NS)
            provider = system.find('e:Provider', NS).get('Name')
            eid, version, task, opcode = [int(system.find('e:' + key, NS).text) for key in ['EventID', 'Version', 'Task', 'Opcode']]
            fields = {}
            for item in node.findall('e:EventData/e:Data', NS):
                fields.setdefault(item.get('Name'), []).append(item.text or '')
            execution = system.find('e:Execution', NS)
            events.append({'index': index, 'id': eid, 'provider': provider, 'payloadLists': fields,
                           'time': stamp(system.find('e:TimeCreated', NS).get('SystemTime')),
                           'pid': int(execution.get('ProcessID')), 'tid': int(execution.get('ThreadID'))})
            actual[(provider, task, opcode, version)] += 1
        assert actual == expected and len(events) == 69953
        return {'events': len(events), 'groups': len(actual), 'timestampResolutionNs': 100}

    def owner(context):
        # Conservative global correlation. Handle reuse conflicts remain gaps.
        contexts = maps['queue'].get(context, [context])
        if len(contexts) != 1:
            return {'status': 'AMBIGUOUS_QUEUE'}
        devices = maps['context'].get(contexts[0], [])
        if len(devices) != 1:
            return {'status': 'UNKNOWN_OR_CONFLICT_CONTEXT'}
        owners = maps['device'].get(devices[0], [])
        if len(owners) != 1:
            return {'status': 'UNKNOWN_OR_CONFLICT_DEVICE'}
        return {'status': 'STATIC_METADATA_LINK', 'pid': owners[0][0], 'continuousBirth': 'NOT_ATTESTED'}

    def correlate():
        selected, skipped = [], []
        for event in events:
            eid, fields = event['id'], event['payloadLists']
            if event['provider'] == 'Microsoft-Windows-DXGI':
                if eid not in [42, 43]:
                    continue
                key, start = ('PRESENT_CALL_WALL', event['pid'], event['tid']), eid == 42
            elif eid in [175, 177, 450, 451]:
                pass
            else:
                continue
            assert all(len(values) == 1 for values in fields.values()), event['index']
            d = {name: values[0] for name, values in fields.items()}
            if event['provider'] != 'Microsoft-Windows-DXGI':
                if eid in [175, 177]:
                    sequence = number(d['ulQueueSubmitSequence'])
                    if sequence == 0 or (eid == 177 and number(d['InterruptType']) != 1):
                        skipped.append({'index': event['index'], 'reason': 'ZERO_SEQUENCE_OR_NONCOMPLETION'})
                        continue
                    key = ('LEGACY_DMA_BOUNDARY_WALL', hex(number(d['hContext'])), sequence,
                           number(d['uliSubmissionId' if eid == 175 else 'uliCompletionId']))
                    start = eid == 175
                else:
                    key = ('HW_PROGRESS_WALL_PROXY', hex(number(d['hHwQueue'])), number(d['ProgressFenceValue']))
                    start = eid == 450
            selected.append({**event, 'payload': d, 'key': key, 'start': start})
        paired, boundaries = pair(selected)
        for p in paired:
            if p['kind'] == 'PRESENT_CALL_WALL':
                p['correlation'] = {'status': 'HEADER_PROCESS_THREAD', 'pid': p['key'][0], 'continuousBirth': 'NOT_ATTESTED'}
            else:
                p['correlation'] = owner(p['key'][0])
            p['gpuMainPass'] = 'NOT_RUN'
        (out / 'pairs.json').write_text(json.dumps({'pairs': paired, 'boundaries': boundaries, 'skipped': skipped}, indent=2), encoding='utf8')
        gpu = [p for p in paired if p['correlation'].get('pid') == 39060]
        return {'allPairs': dict(Counter(p['kind'] for p in paired)),
                'sampledGpuPidPairs': dict(Counter(p['kind'] for p in gpu)),
                'sampledGpuPresentResults': dict(Counter(p['endPayload']['Result'] for p in gpu if p['kind'] == 'PRESENT_CALL_WALL')),
                'boundaries': dict(Counter(p['reason'] for p in boundaries)), 'skipped': len(skipped),
                'qualifiedGpuFrames': 0, 'qualifiedDisplayFrames': 0}

    def negatives():
        def event(index, start, key=('test', 1)):
            return {'index': index, 'time': index, 'key': key, 'start': start, 'payload': {}}
        normal, _ = pair([event(0, True), event(1, False)])
        assert len(normal) == 1 and normal[0]['elapsed100ns'] == 1
        # Three starts must not make the third look valid after an ambiguity.
        result, rejected = pair([event(i, i < 3) for i in range(4)])
        assert not result and len(rejected) == 3
        result, rejected = pair([event(0, False), event(1, True)])
        assert not result and {r['reason'] for r in rejected} == {'END_WITHOUT_START', 'START_WITHOUT_END'}
        result, rejected = pair([event(0, True), event(1, False, ('test', 2))])
        assert not result and len(rejected) == 2
        assert stamp('2026-10-07T07:57:23.0000001Z') - stamp('2026-10-07T07:57:23.0000000Z') == 1
        return {'positivePair': 1, 'negativeSequences': 3, 'exact100nsDifference': True}

    for identity, action in [('retained-inputs', inputs), ('complete-event-read', load),
                             ('packet-and-present-pairs', correlate), ('ambiguous-boundary-rejections', negatives)]:
        try:
            assert all(r['status'] == 'PASS' for r in rows), 'PREREQUISITE_FAILED'
            rows.append({'id': identity, 'status': 'PASS', 'detail': action()})
        except Exception as error:
            rows.append({'id': identity, 'status': 'FAIL', 'error': str(error)})
    for label, digest in bindings.items():
        assert sha(Path(label)) == digest, label
    result = {'identity': 'r16-controlled-packet-correlation/1', 'status': 'PASS' if all(r['status'] == 'PASS' for r in rows) else 'FAIL',
              'cases': rows, 'qualification': 'NOT_RUN', 'hashes': bindings,
              'artifactHashes': {str(p): sha(p) for p in out.iterdir()},
              'limits': 'Completed API calls and packet boundary proxies only. No display/frame/mainpassGPU or continuousPID proof. Original hostFAIL retained.'}
    (out / 'result.json').write_text(json.dumps(result, indent=2), encoding='utf8')
    print(json.dumps({'result': str(out / 'result.json'), 'status': result['status'], 'cases': rows}))
    return result['status'] != 'PASS'


if __name__ == '__main__':
    raise SystemExit(run())
