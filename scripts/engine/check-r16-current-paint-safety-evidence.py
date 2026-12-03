"""Verify unchanged native paint-failure assertions and the current host binding."""
import copy
import hashlib
import json
from pathlib import Path
import sys
import tempfile


def read(path):
    return json.loads(Path(path).read_text(encoding='utf-8'))


def sha(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def inspect(raw, failure):
    # The original JS recorder omits an undefined failure field on success.
    assert raw['status'] == 'PASS' and raw.get('failure') is None, 'RAW_FAILURE'
    assert [(c['id'], c['status']) for c in raw['cases']] == [
        ('real-preload-ui2-reset-delivery', 'PASS'),
        ('real-preload-ui2-sequential-ack', 'PASS'),
        ('throwing-consumer-is-not-acknowledged-and-host-retires', 'PASS')], 'ORIGINAL_CASES'
    assert raw['cases'][0]['retained'] == 24, 'RETAINED_NODES'
    assert failure['atomic'] == {'sameMarkup': True, 'samePixels': True, 'prepared': 2}, 'ATOMIC_PAINT'
    sent, acks = failure['sent'], failure['acks']
    assert len(sent) == 3 and len(acks) == 2, 'ACK_COUNTS'
    assert acks == sent[:2] and sent[-1] not in acks, 'FAILED_FRAME_ACK'
    assert len({p['token'] for p in sent}) == 1, 'SESSION_IDENTITY'
    first = sent[0]['sequence']
    assert type(first) is int and first >= 0, 'FIRST_SEQUENCE'
    assert [p['sequence'] for p in sent] == [first, first+1, first+2], 'ORDERED_PUBLICATIONS'
    assert raw['sent'][0]['reset'] is True and raw['sent'][0]['baseSequence'] is None, 'RESET_PUBLICATION'
    for previous, current in zip(raw['sent'], raw['sent'][1:]):
        assert current['reset'] is False and current['baseSequence'] == previous['sequence'], 'DELTA_CHAIN'
    assert [{'token': p['token'], 'sequence': p['sequence']} for p in raw['sent']] == sent, 'RAW_PUBLICATIONS'
    assert raw['acks'] == acks, 'RAW_ACKS'
    warm, closed = failure['warm'], failure['closed']
    assert warm['nodes'] == 24 and 0 < warm['spareNodes'] <= 24 and warm['created'] <= 48, 'LIVE_PAINT'
    assert closed['nodes'] == 0 and closed['spareNodes'] == 0, 'CLOSED_PAINT'
    for key in ['entries', 'bytes', 'leases', 'metricContexts', 'metricPairs', 'measurementPixels']:
        assert closed['glyphs'][key] == 0, 'CLOSED_GLYPHS'
    assert len(failure['retired']) > 24, 'MISSING_CANVASES'
    assert all(c == {'width': 0, 'height': 0, 'connected': False} for c in failure['retired']), 'CLOSED_CANVASES'


def main():
    method_path, report_path = map(Path, sys.argv[1:3])
    method, report = read(method_path), read(report_path)
    assert method['identity'] == 'r16-current-paint-safety/1'
    for key in ['original', 'collector', 'hostBinding']:
        assert sha(method[key]) == method[key+'Sha256'], key
    code = Path(method['collector']).read_bytes().decode('utf-8')
    for edit in reversed(method['patches']):
        for index in reversed(range(len(edit['positions']))):
            offset = edit['positions'][index] + index * (len(edit['after']) - len(edit['before']))
            assert code[offset:offset+len(edit['after'])] == edit['after'], 'PATCH_SPAN'
            code = code[:offset] + edit['before'] + code[offset+len(edit['after']):]
    assert code == Path(method['original']).read_bytes().decode('utf-8'), 'ORIGINAL_CODE_NOT_PRESERVED'
    host = read(method['hostBinding'])
    assert host['status'] == 'PASS_EXACT_HOST_BINDINGS'
    bindings = {}
    for group in [host['hashes'], report['hashes'], report['artifactHashes']]:
        for p, h in group.items():
            assert sha(p) == h, p
            key = str(Path(p).resolve())
            assert key not in bindings or bindings[key] == h, key
            bindings[key] = h
    assert report['status'] == 'PASS' and not report['failures'] and not report['skips'] and not report['changedInputs']
    assert len(report['cases']) == 1 and report['cases'][0]['id'] == 'real-electron-preload-ui2-reset-delta-and-failed-consumer'
    raw_path = Path(report['cases'][0]['details']['receipt'])
    raw, failure = read(raw_path), read(raw_path.parent/'paint-failure.json')
    inspect(raw, failure)
    controls = []
    for name in ['changed-case', 'partial-markup', 'failed-frame-ack', 'retained-glyph', 'retained-canvas', 'foreign-session', 'broken-delta-chain']:
        a, b = copy.deepcopy(raw), copy.deepcopy(failure)
        if name == 'changed-case': a['cases'][0]['id'] = 'replacement'
        elif name == 'partial-markup': b['atomic']['sameMarkup'] = False
        elif name == 'failed-frame-ack': b['acks'].append(b['sent'][-1])
        elif name == 'retained-glyph': b['closed']['glyphs']['leases'] = 1
        elif name == 'retained-canvas': b['retired'][0]['width'] = 1
        elif name == 'foreign-session': b['sent'][-1]['token'] = 'foreign'
        else: a['sent'][1]['baseSequence'] += 1
        try:
            inspect(a, b)
        except AssertionError as error:
            controls.append({'id': name, 'status': 'REJECTED', 'reason': str(error)})
        else:
            raise AssertionError('Control accepted: '+name)
    for p in [Path(__file__), method_path, report_path, Path(method['original']), Path(method['collector']), Path(method['hostBinding'])]:
        bindings[str(p.resolve())] = sha(p)
    out = Path(tempfile.mkdtemp(prefix='verified-', dir='artifacts/engine-functional/r16-current-paint-safety'))
    record = {'identity': 'r16-current-paint-safety-evidence/1', 'status': 'PASS_SCOPED_CURRENT_NATIVE_PAINT_SAFETY',
              'cases': 3, 'originalWrapperCases': 1, 'controls': controls, 'method': str(method_path.resolve()),
              'report': str(report_path.resolve()), 'retiredCanvases': len(failure['retired']),
              'atomic': failure['atomic'], 'publications': 3, 'acknowledgements': 2,
              'bindings': bindings, 'failures': [], 'skips': [], 'qualification': 'NOT_RUN', 'formalAdmission': False,
              'scope': 'Original3real Electron preload/native UI reset, ordered ack and consumer failure retirement checks preserved byte-exactly, admitted with current private host bindings. No full native Rust regression, GPU timings, physical output, memory trend or performance qualification.'}
    target = out/'record.json'
    target.write_text(json.dumps(record, indent=2)+'\n', encoding='utf-8')
    print(json.dumps({'path': str(target.resolve()), 'sha256': sha(target), 'cases': 3, 'controls': len(controls), 'bindings': len(bindings)}))


if __name__ == '__main__':
    main()
