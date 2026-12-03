"""Compare reported GPU counters with observation intervals, never with RSS as equal bytes."""
import base64
from bisect import bisect_left, bisect_right
from collections import Counter, defaultdict
import hashlib
import json
from pathlib import Path
import shutil
import struct
import subprocess
import sys
import tempfile
import traceback

ROOT = Path(__file__).resolve().parents[2]
inspection_path = Path(sys.argv[1]).resolve()
capture = inspection_path.parent.parent
out = Path(tempfile.mkdtemp(prefix='counter-review-', dir=capture))
bindings, cases = {}, []


def sha(path):
    with Path(path).open('rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()


def bind(path, expected=None):
    p = Path(path).resolve(); digest = sha(p)
    assert expected is None or digest == expected, str(p)
    bindings[str(p)] = digest
    return p


def read(path):
    return json.loads(bind(path).read_text(encoding='utf-8-sig'))


def save(name, value):
    (out / name).write_text(json.dumps(value, indent=2) + '\n', encoding='utf8')


def schema_fields(schema):
    b = base64.b64decode(schema['infoBase64'])
    result = []
    for i in range(schema['topLevelPropertyCount']):
        at = 112 + i * 24
        flags, offset = struct.unpack_from('<II', b, at)
        end = offset
        while b[end:end+2] != b'\0\0':
            end += 2
            assert end + 1 < len(b)
        result.append((b[offset:end].decode('utf-16-le'), flags, struct.unpack_from('<H', b, at+8)[0]))
    return result


try:
    inspection = read(inspection_path)
    assert inspection['status'] == 'PASS' and len(inspection['cases']) == 4
    for path, digest in inspection['hashes'].items():
        bind(path, digest)
    for path, digest in inspection['artifactHashes'].items():
        bind(path, digest)
    recorder = read(capture / 'control/result.json')
    target = recorder['target']
    pid = target['gpuPid']; assert isinstance(pid, int) and 0 < pid < 2**32
    inventory = read(inspection_path.parent / 'native/native-result.json')
    schemas = read(inspection_path.parent / 'native/schemas.json')
    expected = {k:v for k,v in inventory['groups'].items() if int(k.split(':')[-1]) in [71,219,223]}
    for key in expected:
        task = int(key.split(':')[-1])
        if task in [219,223]:
            first = [('NewUsage',0,10),('OldUsage',0,10)] if task == 219 else [('Commitment',0,10),('OldCommitment',0,10)]
            assert schema_fields(schemas[key]) == first + [('pDxgAdapter',0,16),('ProcessId',0,8),('PhysicalAdapterIndex',0,6),('MemorySegmentGroup',0,4)]
    # Current TDH schemas prove that counter ProcessId is at byte24 in a31byte packed payload.
    original_path = bind(ROOT / 'scripts/engine/r16-native-gpu-etl.cs')
    original = original_path.read_bytes().decode('utf8'); candidate = original; edits = []

    def edit(before, after):
        global candidate
        assert candidate.count(before) == 1, before
        candidate = candidate.replace(before, after); edits.append(dict(before=before, after=after))

    edit('var tasks=new HashSet<ushort>{6,8,9,18,19,20,108,141,255};','var tasks=new HashSet<ushort>{71,219,223};')
    edit('if(record.Provider!=dxgi && (record.Provider!=dxg || !tasks.Contains(record.Task))) return;', 'if(record.Provider!=dxg || !tasks.Contains(record.Task)) return;')
    line = 'groups[key]=groups.ContainsKey(key)?groups[key]+1:1;'
    edit(line, line + '\n                    if(record.Task!=71) { if(record.DataSize!=31) throw new Exception("COUNTER_LAYOUT_CHANGED"); if(unchecked((uint)Marshal.ReadInt32(record.Data,24))!='+str(pid)+'u) return; }\n                    if(stream.Length>512L*1024*1024) throw new Exception("OUTPUT_LIMIT");')
    edit('rawBase64=Convert.ToBase64String(Bytes(record.Data,record.DataSize)),metadataBase64=encodedInfo,properties','rawBase64=Convert.ToBase64String(Bytes(record.Data,record.DataSize)),properties')
    restored = candidate
    for e in reversed(edits):
        assert restored.count(e['after']) == 1
        restored = restored.replace(e['after'], e['before'])
    assert restored == original
    source = out / 'reader.cs'; source.write_text(candidate, encoding='utf8', newline='')
    save('specialization.json', dict(original=str(original_path), edits=edits, targetPid=pid, schemaProvenCounterPidOffset=24, productChanged=False))
    script = out / 'run.ps1'
    script.write_text("param([string]$Source,[string]$Trace,[string]$Output)\n$ErrorActionPreference='Stop'\nAdd-Type -Path $Source\n$json=[R16NativeGpuEtl]::Run($Trace,$Output,$false)\nWrite-Output $json\nif(($json|ConvertFrom-Json).status-eq'FAIL'){exit 1}\n", encoding='utf8')
    for p in [Path(__file__), Path(sys.executable), source, script]: bind(p)
    args = [str(bind(shutil.which('pwsh'))), '-NoProfile', '-File', str(script), '-Source', str(source), '-Trace', str(capture / 'control/gpu-lifecycle.etl'), '-Output', str(out/'native')]
    process = subprocess.run(args, capture_output=True, timeout=210, creationflags=subprocess.CREATE_NO_WINDOW)
    save('command.json', dict(command=args, exitCode=process.returncode, stdout=process.stdout.decode('utf8','replace'), stderr=process.stderr.decode('utf8','replace')))
    assert process.returncode == 0
    native = read(out / 'native/native-result.json')
    assert native['complete'] and native['failure'] is None and native['timestampMode'] == 'CONVERTED_FILETIME'
    assert native['groups'] == expected and native['totalEvents'] == inventory['totalEvents'] and native['buffers'] == inventory['buffers']
    cases.append(dict(id='current-schema-proven-pid-filter-and-complete-counted-replay', status='PASS', globallyCounted=sum(expected.values())))
    chains = defaultdict(list); adapters = defaultdict(list); actual = Counter(); fields_count = 0
    with (out/'native/gpu-events.json-lines').open() as stream:
        for line in stream:
            event = json.loads(line); parts = []; values = {}; actual[str(event['task'])] += 1
            for field in event['properties']:
                data = base64.b64decode(field['rawBase64'], validate=True)
                assert len(data) == field['bytes']; parts.append(data); fields_count += 1
                if field['name'] == 'ConfigSpace':
                    assert field['flags'] == 4 and field['inType'] == 4 and len(data) == values['ConfigSpaceSize']
                    values['ConfigSpaceSha256'] = hashlib.sha256(data).hexdigest()
                else:
                    assert field['flags'] == 0 and (field['inType'],field['bytes']) in [(4,1),(6,2),(8,4),(10,8),(13,4),(16,8)]
                    values[field['name']] = int.from_bytes(data,'little')
                    if field['inType'] == 13: assert values[field['name']] in [0,1]
            assert b''.join(parts) == base64.b64decode(event['rawBase64'],validate=True)
            if event['task'] == 71:
                adapters[str(values['pDxgAdapter'])].append(dict(timestamp=event['timestamp'],values=values))
            else:
                assert values['ProcessId'] == pid
                old,new = ('OldUsage','NewUsage') if event['task'] == 219 else ('OldCommitment','Commitment')
                key = (event['task'],str(values['pDxgAdapter']),values['PhysicalAdapterIndex'],values['MemorySegmentGroup'])
                chains[key].append(dict(timestamp=int(event['timestamp']),index=event['index'],old=values[old],new=values[new]))
    assert chains and adapters
    cases.append(dict(id='all-emitted-typed-fields-reconstruct-exact-raw-bytes', status='PASS', records=dict(actual), fields=fields_count))
    cycles = read(capture / 'cycles.json'); report = []
    for key,rows in sorted(chains.items()):
        rows.sort(key=lambda r:(r['timestamp'],r['index']))
        times = [r['timestamp'] for r in rows]
        breaks = [dict(previous=a,current=b) for a,b in zip(rows,rows[1:]) if a['new'] != b['old']]
        identities = [{k:a['values'][k] for k in ['VendorID','DeviceID','RevisionID','AdapterLuid']} for a in adapters.get(key[1],[])]
        assert identities and all(a == identities[0] for a in identities), 'Missing or reused adapter identity'
        boundaries = []
        for c in cycles:
            tree = c['afterCloseTree']; lo = int(tree['beforeUnixNs'])//100+116444736000000000; hi = (int(tree['afterUnixNs'])+99)//100+116444736000000000
            left,right = bisect_left(times,lo),bisect_right(times,hi)
            boundaries.append(dict(cycle=c['cycle']+1,observationFileTimeInterval=[lo,hi],lastReportedBefore=None if left==0 else rows[left-1]['new'],
                                   changesInsideObservation=right-left,lastReportedByEnd=None if right==0 else rows[right-1]['new']))
        report.append(dict(task=key[0],adapter=key[1],physicalAdapterIndex=key[2],segmentGroup=key[3],identity=identities[0],
                           records=len(rows),firstOld=rows[0]['old'],lastNew=rows[-1]['new'],peak=max(r['new'] for r in rows),continuityBreaks=breaks,boundaries=boundaries))
    save('counter-chains.json',dict(target=target,chains=report,adapters=adapters,qualification='NOT_RUN',scope='Last reported values around non-atomic OS observation intervals. Counter classes are distinct from process RSS/private bytes. No retaining-owner claim.'))
    summaries=[]
    warm=cycles[0]['afterCloseTree']['rssBytes']
    first_roles={p['pid']:p for p in cycles[0]['afterCloseTree']['processes']}
    for c in cycles:
        roles={p['pid']:p['type'] for p in c['afterClose']};rows=[]
        for p in c['afterCloseTree']['processes']:
            initial=first_roles.get(p['pid'])
            if initial and p['birthFileTime100ns']==initial['birthFileTime100ns']:
                rows.append(dict(role=roles.get(p['pid'],'UNMAPPED'),pid=p['pid'],rssGrowthMiB=(p['rssBytes']-initial['rssBytes'])/1048576,privateGrowthMiB=(p['privateBytes']-initial['privateBytes'])/1048576))
        summaries.append(dict(cycle=c['cycle']+1,rssGrowthMiB=(c['afterCloseTree']['rssBytes']-warm)/1048576,roles=rows))
    save('process-growth.json',dict(cycles=summaries,scope='Traced diagnostic only; original untraced84.30859375MiB failure remains authoritative.'))
    cases.append(dict(id='per-adapter-continuity-and-conservative-thirty-observation-brackets',status='PASS',chains=len(report),continuityBreaks=sum(len(r['continuityBreaks']) for r in report),
                      diagnosticPeakRssMiB=max(c['rssGrowthMiB'] for c in summaries),diagnosticFinalRssMiB=summaries[-1]['rssGrowthMiB']))
except Exception as error:
    cases.append(dict(id='counter-analysis',status='FAIL',error=repr(error),traceback=traceback.format_exc()))
result=dict(identity='r16-gpu-lifecycle-counters/1',status='PASS' if len(cases)==3 and all(c['status']=='PASS' for c in cases) else 'FAIL',cases=cases,hashes=bindings,
            artifactHashes={str(p):sha(p) for p in out.rglob('*') if p.is_file()},qualification='NOT_RUN',scope='Counter integrity and observation brackets only; no driver leak, allocation owner or RSS acceptance inferred.')
save('result.json',result)
print(json.dumps(dict(status=result['status'],cases=cases,output=str(out))),flush=True)
raise SystemExit(result['status']!='PASS')
