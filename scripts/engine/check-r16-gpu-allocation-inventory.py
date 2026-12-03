"""All recorded GPU schema/count inventory; no new recording or owner inference."""
import base64
from collections import Counter
import hashlib
import json
from pathlib import Path
import re
import shutil
import struct
import subprocess
import sys
import tempfile
import time

ROOT = Path(__file__).resolve().parents[2]
CONTRACT = ROOT / 'docs/testing/R16-GPU-ALLOCATION-INVENTORY.json'
contract = json.loads(CONTRACT.read_text(encoding='utf8'))
base = ROOT / 'artifacts/engine-functional/r16-gpu-allocation-inventory'
base.mkdir(exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='run-', dir=base))
bindings, artifacts, cases = {}, {}, []


def sha(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def bind(path, expected=None):
    path = Path(path).resolve()
    actual = sha(path)
    assert expected is None or expected == actual, str(path)
    bindings[str(path)] = actual
    return path


def read(path):
    return json.loads(Path(path).read_text(encoding='utf-8-sig'))


def save(name, value):
    path = out / name
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
    return path


try:
    baseline = bind(ROOT / contract['baseline'])
    prior = read(baseline)
    assert prior['status'] == 'PASS'
    recorded = {**prior['hashes'], **prior['artifactHashes']}
    trace = (ROOT / contract['trace']).resolve()
    summary = (baseline.parent / 'summary.txt').resolve()
    bind(trace, recorded[str(trace)])
    bind(summary, recorded[str(summary)])
    source_path = bind(ROOT / 'scripts/engine/r16-native-gpu-etl.cs')
    for path in [CONTRACT, Path(__file__), Path(sys.executable), Path('C:/Windows/System32/tdh.dll'), Path('C:/Windows/System32/sechost.dll')]:
        bind(path)
    pwsh = bind(shutil.which('pwsh'))
    cases.append({'id': contract['cases'][0], 'status': 'PASS', 'traceBytes': trace.stat().st_size})
    original = source_path.read_bytes().decode('utf8')
    candidate = original
    edits = []

    def edit(before, after):
        global candidate
        assert candidate.count(before) == 1, before
        candidate = candidate.replace(before, after)
        edits.append({'before': before, 'after': after})

    edit('public static class R16NativeGpuEtl', 'public static class R16GpuSchemaInventory')
    edit('if(record.Provider!=dxgi && (record.Provider!=dxg || !tasks.Contains(record.Task))) return;', 'if(record.Provider!=dxgi && record.Provider!=dxg) return;')
    count_line = 'groups[key]=groups.ContainsKey(key)?groups[key]+1:1;'
    edit(count_line, count_line+'\n                    if(schemas.ContainsKey(key)) return;\n                    if(schemas.Count>=2048) throw new Exception("SCHEMA_COUNT_LIMIT");')
    start = candidate.index('                        for(uint index=0;index<top;index++) {')
    end = candidate.index('                        if(!schemas.ContainsKey(key))', start)
    edit(candidate[start:end], '')
    edit('identity="r16-native-gpu-etl/1"', 'identity="r16-gpu-schema-inventory/1"')
    edit('scope="Retained native GPU event bytes and clock only;no causal frame/mainpass qualification."', 'scope="All GPU identity counts;first raw event and metadata per identity only. No per-event payload or allocation ownership claim."')
    restored = candidate
    for row in reversed(edits):
        assert restored.count(row['after']) == 1 if row['after'] else True
        # The deleted property loop is restored at its unique following anchor.
        if row['after']:
            restored = restored.replace(row['after'], row['before'])
        else:
            anchor = '                        if(!schemas.ContainsKey(key))'
            assert restored.count(anchor) == 1
            restored = restored.replace(anchor, row['before']+anchor)
    assert restored == original
    source = out / 'inventory.cs'
    source.write_text(candidate, encoding='utf8', newline='')
    save('specialization.json', {'original': str(source_path), 'originalSha256': sha(source_path), 'candidate': str(source), 'candidateSha256': sha(source), 'edits': edits, 'productChanged': False})
    script = out / 'run.ps1'
    script.write_text("param([string]$Source,[string]$Trace,[string]$Output)\n$ErrorActionPreference='Stop'\nAdd-Type -Path $Source\n$json=[R16GpuSchemaInventory]::Run($Trace,$Output,$true)\nWrite-Output $json\nif(($json|ConvertFrom-Json).status-eq'FAIL'){exit 1}\n", encoding='utf8')
    args = [str(pwsh), '-NoProfile', '-File', str(script), '-Source', str(source), '-Trace', str(trace), '-Output', str(out/'native')]
    started = time.time_ns()
    completed = subprocess.run(args, capture_output=True, text=True, encoding='utf8', timeout=120)
    save('command.json', {'args': args, 'startedUnixNs': str(started), 'endedUnixNs': str(time.time_ns()), 'exit': completed.returncode, 'stdout': completed.stdout, 'stderr': completed.stderr})
    assert completed.returncode == 0, completed.stderr
    native = read(out/'native/native-result.json')
    assert native['complete'] and native['failure'] is None
    assert native['totalEvents'] == 13471627 and native['buffers'] == 823
    assert native['playbackStatus'] == native['closeTraceStatus'] == 0
    cases.append({'id': contract['cases'][1], 'status': 'PASS', 'events': native['totalEvents'], 'selected': native['selectedEvents'], 'seconds': native['seconds']})
    opcodes = {'Info': 0, 'Start': 1, 'Stop': 2, 'DCStart': 3, 'DCEnd': 4, 'DCStop': 4}
    expected, actual = Counter(), Counter()
    pattern = r'\|\s*(\d+)\s+(Microsoft-Windows-(?:DXGI|DxgKrnl))\s+(\d+)\s+(\w+)\s+(\d+)\s+\{([\da-f-]+)\}\|'
    for count, provider, task, opcode, version, guid in re.findall(pattern, summary.read_text(encoding='utf-8-sig'), re.I):
        opcode_number = opcodes[opcode] if opcode in opcodes else int(opcode)
        expected[(guid.lower(),int(task),opcode_number,int(version))] += int(count)
    for key, count in native['groups'].items():
        guid, event_id, version, opcode, task = key.split(':')
        actual[(guid,int(task),int(opcode),int(version))] += count
    assert expected and actual == expected, {'missing':list((expected-actual).items()),'extra':list((actual-expected).items())}
    assert sum(actual.values()) == native['selectedEvents']
    cases.append({'id': contract['cases'][2], 'status': 'PASS', 'groups': len(actual), 'eventIdentities':len(native['groups']), 'events':sum(actual.values())})
    schemas = read(out/'native/schemas.json')
    assert schemas.keys() == native['groups'].keys()
    samples = [json.loads(line) for line in (out/'native/gpu-events.json-lines').read_text(encoding='utf8').splitlines()]
    assert len(samples) == len(schemas) <= 2048
    inventory = []
    for sample in samples:
        key = ':'.join(str(sample[k]) for k in ['provider','id','version','opcode','task'])
        schema = schemas[key]
        assert schema['infoBase64'] == sample['metadataBase64'] and len(base64.b64decode(sample['rawBase64'])) == sample['dataBytes']
        metadata = base64.b64decode(schema['infoBase64'])

        def name(offset):
            if offset == 0:
                return None
            assert offset % 2 == 0 and offset < len(metadata)
            end = offset
            while end+1 < len(metadata) and metadata[end:end+2] != b'\0\0':
                end += 2
            assert end+1 < len(metadata)
            return metadata[offset:end].decode('utf-16-le')

        names = {label:name(struct.unpack_from('<I',metadata,offset)[0]) for label,offset in [('provider',52),('task',68),('opcode',72),('event',92)]}
        properties = []
        for index in range(schema['propertyCount']):
            at = 112+index*24
            flags, name_offset = struct.unpack_from('<II',metadata,at)
            properties.append({'name':name(name_offset),'flags':flags,'inType':None if flags&1 else struct.unpack_from('<H',metadata,at+8)[0],'topLevel':index < schema['topLevelPropertyCount']})
        text = json.dumps([names,properties],ensure_ascii=False)
        inventory.append({'key':key,'count':native['groups'][key],'names':names,'properties':properties,'candidate':bool(re.search('alloc|resid|evict|budget|resource|segment',text,re.I))})
    assert len({r['key'] for r in inventory}) == len(schemas)
    save('inventory.json', {'identity':'r16-gpu-named-schema-inventory/1','qualification':'NOT_RUN','events':inventory,'candidateSemantics':'Name search only; payload interpretation,process ownership and lifetimes unproven.'})
    candidates = [r for r in inventory if r['candidate']]
    cases.append({'id':contract['cases'][3],'status':'PASS','schemas':len(inventory),'candidateSchemas':len(candidates),'candidateEvents':sum(r['count'] for r in candidates)})
except Exception as error:
    cases.append({'id':contract['cases'][min(len(cases),len(contract['cases'])-1)],'status':'FAIL','error':repr(error)})
finally:
    for path in out.rglob('*'):
        if path.is_file():
            artifacts[str(path)] = sha(path)
    result = {'identity':contract['identity'],'status':'PASS' if len(cases)==4 and all(c['status']=='PASS' for c in cases) else 'FAIL','cases':cases,'hashes':bindings,'artifactHashes':artifacts,'qualification':'NOT_RUN','scope':'Historical ETL all-GPU schema/count inventory only; original frame/RSS failures retained.'}
    save('result.json',result)
    print(json.dumps({'status':result['status'],'cases':cases,'output':str(out)},ensure_ascii=False))
sys.exit(0 if result['status']=='PASS' else 1)
