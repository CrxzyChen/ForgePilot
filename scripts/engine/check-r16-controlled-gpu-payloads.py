"""Validate actual installed payload cardinalities for both selected providers."""
import argparse
from collections import Counter, defaultdict
import hashlib
import json
from pathlib import Path
import tempfile
import xml.etree.ElementTree as ET

parser = argparse.ArgumentParser()
parser.add_argument('audit', type=Path)
args = parser.parse_args()
root = Path(__file__).resolve().parents[2]
base = root / 'artifacts/engine-functional/r16-controlled-gpu-payloads'
base.mkdir(exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='run-', dir=base))
raw = args.audit.resolve().parent
rows, bindings = [], {}
ns = {'e': 'http://schemas.microsoft.com/win/2004/08/events/event',
      'm': 'http://schemas.microsoft.com/win/2004/08/events'}


def sha(path):
    digest = hashlib.sha256()
    with Path(path).open('rb') as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b''):
            digest.update(block)
    return digest.hexdigest()


def bind(path):
    bindings[str(Path(path).resolve())] = sha(path)


def read(path):
    return json.loads(Path(path).read_text(encoding='utf-8-sig'))


def check(identity, callback):
    try:
        rows.append({'id': identity, 'status': 'PASS', 'detail': callback()})
    except Exception as error:
        rows.append({'id': identity, 'status': 'FAIL', 'error': str(error)})


def validate(template, payload):
    fields = {}
    for item in ET.fromstring(template).findall('m:data', ns):
        name = item.attrib['name']
        assert name not in fields, f'DUPLICATE_TEMPLATE_FIELD:{name}'
        count = item.attrib.get('count', '1')
        if count.isdecimal():
            expected = int(count)
        else:
            values = payload.get(count, [])
            assert len(values) == 1, f'COUNT_FIELD_CARDINALITY:{count}'
            value = values[0]
            expected = int(value, 16) if value.startswith('0x') else int(value)
        assert expected >= 0, f'NEGATIVE_FIELD_COUNT:{name}'
        fields[name] = expected
    assert set(payload).issubset(fields), f'UNKNOWN_FIELDS:{set(payload) - set(fields)}'
    for name, expected in fields.items():
        values = payload.get(name, [])
        assert len(values) == expected or (expected == 0 and values == ['']), f'FIELD_CARDINALITY:{name}:{len(values)}:{expected}'


def integrity():
    audit = read(args.audit)
    assert audit['identity'] == 'r16-controlled-gpu-decoder/2'
    assert audit['qualification'] == 'NOT_RUN'
    case = next(r for r in audit['cases'] if r['id'] == 'complete-selected-event-counts')
    assert case['status'] == 'PASS' and case['detail']['events'] == 69953
    decoder = read(raw / 'decoder-result.json')
    assert decoder['status'] == 'PASS' and decoder['complete'] and decoder['events'] == 69953
    assert decoder['failure'] is None and decoder['changedInputs'] == []
    for receipt in [audit, decoder]:
        for path, expected in {**receipt['hashes'], **receipt['artifactHashes']}.items():
            bind(path)
            assert bindings[str(Path(path).resolve())] == expected, path
    bind(args.audit)
    return {'completeSelectedEvents': 69953, 'decoder': 'PASS', 'parentAuditStatus': audit['status']}


def actual():
    assert rows[0]['status'] == 'PASS', 'COMPLETE_DECODER_REQUIRED'
    metadata = {}
    for item in read(raw / 'metadata.json'):
        key = (item['provider'], item['id'], item['version'])
        assert key not in metadata, f'DUPLICATE_SCHEMA:{key}'
        metadata[key] = item
    counts = Counter()
    identities = Counter()
    with (raw / 'events.xml-lines').open(encoding='utf8') as stream:
        for index, line in enumerate(stream):
            event = ET.fromstring(line)
            system = event.find('e:System', ns)
            provider = system.find('e:Provider', ns).attrib['Name']
            key = (provider, int(system.findtext('e:EventID', namespaces=ns)),
                   int(system.findtext('e:Version', namespaces=ns)))
            assert key in metadata, f'UNKNOWN_SCHEMA:{index}:{key}'
            schema = metadata[key]
            assert (schema['task'], schema['opcode']) == (
                int(system.findtext('e:Task', namespaces=ns)), int(system.findtext('e:Opcode', namespaces=ns)))
            payload = defaultdict(list)
            for item in event.findall('e:EventData/e:Data', ns):
                payload[item.attrib.get('Name')].append(item.text or '')
            try:
                validate(schema['template'], dict(payload))
            except Exception as error:
                raise AssertionError(f'EVENT:{index}:{key}:{error}') from error
            counts[provider] += 1
            identities[key] += 1
    assert sum(counts.values()) == 69953
    assert set(counts) == {'Microsoft-Windows-DxgKrnl', 'Microsoft-Windows-DXGI'}
    report = {'providers': dict(counts), 'identities': [{'provider': k[0], 'id': k[1], 'version': k[2],
                                                       'events': value} for k, value in sorted(identities.items())]}
    (out / 'all-provider-cardinalities.json').write_text(json.dumps(report, indent=2), encoding='utf8')
    return {'events': sum(counts.values()), 'providers': dict(counts), 'schemaIdentities': len(identities)}


def negatives():
    template = '<template xmlns="http://schemas.microsoft.com/win/2004/08/events"><data name="Count"/><data name="Scalar"/><data name="Values" count="Count"/></template>'
    validate(template, {'Count': ['2'], 'Scalar': ['x'], 'Values': ['a', 'b']})
    validate(template, {'Count': ['0'], 'Scalar': ['x'], 'Values': ['']})
    validate(template, {'Count': ['0'], 'Scalar': ['x']})
    vectors = [
        {'Count': ['1'], 'Scalar': ['x', 'y'], 'Values': ['a']},
        {'Count': ['1'], 'Values': ['a']},
        {'Count': ['1'], 'Scalar': ['x'], 'Values': ['a', 'b']},
        {'Count': ['0'], 'Scalar': ['x'], 'Values': ['', '']},
        {'Count': ['-1'], 'Scalar': ['x']},
        {'Count': ['0', '1'], 'Scalar': ['x']},
        {'Count': ['0'], 'Scalar': ['x'], 'Unknown': ['y']},
    ]
    rejected = 0
    for vector in vectors:
        try:
            validate(template, vector)
        except (AssertionError, ValueError):
            rejected += 1
    assert rejected == len(vectors)
    return {'modeledPositiveVectors': 3, 'modeledRejectedVectors': rejected, 'scope': 'Cardinality helper only.'}


bind(__file__)
bind(root / 'docs/testing/R16-CONTROLLED-GPU-PAYLOADS.json')
check('complete-decoder-and-raw-bindings', integrity)
check('all-selected-provider-payload-cardinalities', actual)
check('scalar-array-and-zero-count-rejection-boundaries', negatives)
for path, expected in bindings.items():
    assert sha(path) == expected, f'CHANGED_INPUT:{path}'
result = {'identity': 'r16-controlled-gpu-payloads/1', 'status': 'PASS' if all(r['status'] == 'PASS' for r in rows) else 'FAIL',
          'cases': rows, 'passed': sum(r['status'] == 'PASS' for r in rows),
          'failed': sum(r['status'] == 'FAIL' for r in rows), 'qualification': 'NOT_RUN',
          'hashes': bindings, 'artifactHashes': {str(p): sha(p) for p in out.iterdir() if p.is_file()},
          'scope': 'All selected actual DxgKrnl/DXGI payload field/cardinality identities plus modeled rejection boundaries. No arbitrary inType/lifetime/GPU-frame/session-loss or formal acceptance claim.'}
(out / 'result.json').write_text(json.dumps(result, indent=2), encoding='utf8')
print(json.dumps({'result': str(out / 'result.json'), 'status': result['status'], 'passed': result['passed'], 'failed': result['failed']}))
raise SystemExit(result['status'] != 'PASS')
