"""Name only the adapters actually recorded in the existing GPU trace."""
import base64
from collections import Counter
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import time
import traceback

ROOT=Path(__file__).resolve().parents[2]
CONTRACT=ROOT/'docs/testing/R16-GPU-ADAPTER-IDENTITIES.json'
contract=json.loads(CONTRACT.read_text(encoding='utf8'))
base=ROOT/'artifacts/engine-functional/r16-gpu-adapter-identities';base.mkdir(exist_ok=True)
out=Path(tempfile.mkdtemp(prefix='run-',dir=base));bindings={};cases=[]


def sha(path):
    with Path(path).open('rb') as stream:return hashlib.file_digest(stream,'sha256').hexdigest()


def bind(path,expected=None):
    path=Path(path).resolve();digest=sha(path)
    assert expected is None or digest==expected,str(path)
    bindings[str(path)]=digest;return path


def read(path):return json.loads(bind(path).read_text(encoding='utf8'))


def save(name,value):
    (out/name).write_text(json.dumps(value,ensure_ascii=False,indent=2)+'\n',encoding='utf8')


try:
    inventory_path=ROOT/contract['inventory'];inventory=read(inventory_path)
    assert inventory['status']=='PASS'
    for path,digest in {**inventory['hashes'],**inventory['artifactHashes']}.items():bind(path,digest)
    coverage=read(ROOT/contract['allocationAnalysis']);assert coverage['status']=='PASS'
    for path,digest in coverage['bindings'].items():bind(path,digest)
    host=read(ROOT/contract['host']);assert host['status']=='PASS'
    for path in [CONTRACT,Path(__file__),Path(sys.executable)]:bind(path)
    pwsh=bind(shutil.which('pwsh'));trace=bind(ROOT/contract['trace'])
    counts=read(inventory_path.parent/'native/native-result.json')['groups']
    expected={k:v for k,v in counts.items() if k.startswith('802ec45a-') and k.split(':')[-1]=='71'}
    assert sum(expected.values())==5 and len(expected)==1
    original_path=bind(ROOT/'scripts/engine/r16-native-gpu-etl.cs');original=original_path.read_bytes().decode('utf8');candidate=original;edits=[]
    for before,after in [
        ('var tasks=new HashSet<ushort>{6,8,9,18,19,20,108,141,255};','var tasks=new HashSet<ushort>{71};'),
        ('if(record.Provider!=dxgi && (record.Provider!=dxg || !tasks.Contains(record.Task))) return;','if(record.Provider!=dxg || !tasks.Contains(record.Task)) return;'),
        ('identity="r16-native-gpu-etl/1"','identity="r16-gpu-adapter-identities/1"')]:
        assert candidate.count(before)==1;candidate=candidate.replace(before,after);edits.append({'before':before,'after':after})
    restored=candidate
    for edit in reversed(edits):
        assert restored.count(edit['after'])==1;restored=restored.replace(edit['after'],edit['before'])
    assert restored==original
    source=out/'reader.cs';source.write_text(candidate,encoding='utf8',newline='')
    save('specialization.json',{'original':str(original_path),'originalSha256':sha(original_path),'candidate':str(source),'candidateSha256':sha(source),'edits':edits,'productChanged':False})
    script=out/'run.ps1';script.write_text("param([string]$Source,[string]$Trace,[string]$Output)\n$ErrorActionPreference='Stop'\nAdd-Type -Path $Source\n$json=[R16NativeGpuEtl]::Run($Trace,$Output,$true)\nWrite-Output $json\nif(($json|ConvertFrom-Json).status-eq'FAIL'){exit 1}\n",encoding='utf8')
    cases.append({'id':'bound-inputs-and-exact-reader-specialization','status':'PASS'})
    args=[str(pwsh),'-NoProfile','-File',str(script),'-Source',str(source),'-Trace',str(trace),'-Output',str(out/'native')]
    started=time.time_ns();process=subprocess.run(args,capture_output=True,text=True,encoding='utf8',timeout=120)
    save('command.json',{'args':args,'startedUnixNs':str(started),'endedUnixNs':str(time.time_ns()),'exit':process.returncode,'stdout':process.stdout,'stderr':process.stderr})
    assert process.returncode==0,process.stderr
    native=read(out/'native/native-result.json')
    assert native['complete'] and native['failure'] is None and native['totalEvents']==13471627 and native['buffers']==823
    assert native['groups']==expected and native['playbackStatus']==native['closeTraceStatus']==0
    cases.append({'id':'complete-replay-and-independent-cardinality','status':'PASS','selected':5,'seconds':native['seconds']})
    events=[json.loads(line) for line in (out/'native/gpu-events.json-lines').read_text(encoding='utf8').splitlines()]
    assert len(events)==5
    adapters=[];actual=Counter()
    for e in events:
        key=':'.join(str(e[k]) for k in ['provider','id','version','opcode','task']);actual[key]+=1
        values={};raw=[]
        for field in e['properties']:
            value=base64.b64decode(field['rawBase64'],validate=True)
            assert len(value)==field['bytes'];raw.append(value)
            if field['name']=='ConfigSpace':
                assert field['flags']==4 and field['inType']==4 and len(value)==values['ConfigSpaceSize']
                values['ConfigSpaceSha256']=hashlib.sha256(value).hexdigest()
            else:
                assert field['flags']==0 and (field['inType'],field['bytes']) in [(8,4),(10,8),(13,4),(16,8)]
                values[field['name']]=int.from_bytes(value,'little')
                if field['inType']==13:assert values[field['name']] in [0,1]
        assert b''.join(raw)==base64.b64decode(e['rawBase64'],validate=True)
        matches=[d for d in host['gpuInfo']['gpuDevice'] if (d['vendorId'],d['deviceId'],d['revision'])==(values['VendorID'],values['DeviceID'],values['RevisionID'])]
        names=sorted({d['deviceString'] for d in matches})
        adapters.append({'index':e['index'],'timestamp':e['timestamp'],'values':values,'matchedHostInventoryEntries':matches,'names':names,'nameUnambiguous':len(names)==1})
    assert actual==Counter(expected)
    assert len({a['values']['pDxgAdapter'] for a in adapters})==len(adapters)
    cases.append({'id':'exact-scalar-array-payloads-and-unique-recorded-adapter-handles','status':'PASS','adapters':len(adapters)})
    joined=[]
    for chain in coverage['counterChains']:
        matches=[a for a in adapters if str(a['values']['pDxgAdapter'])==chain['adapter']]
        assert len(matches)==1
        a=matches[0];joined.append({**chain,'identity':{k:a['values'][k] for k in ['VendorID','DeviceID','RevisionID','AdapterLuid']},'names':a['names'],'nameUnambiguous':a['nameUnambiguous']})
    cases.append({'id':'all-prior-counter-chains-map-to-recorded-identities','status':'PASS','chains':len(joined),'namedUnambiguously':sum(r['nameUnambiguous'] for r in joined)})
    save('adapter-map.json',{'identity':contract['identity'],'adapters':adapters,'counterChains':joined,'target':coverage['target'],'qualification':'NOT_RUN','limits':contract['limits']})
except Exception as error:
    cases.append({'id':'adapter-identity-review','status':'FAIL','error':repr(error),'traceback':traceback.format_exc()})
finally:
    artifacts={str(p):sha(p) for p in out.rglob('*') if p.is_file()}
    result={'identity':contract['identity'],'status':'PASS' if len(cases)==4 and all(r['status']=='PASS' for r in cases) else 'FAIL','cases':cases,'hashes':bindings,'artifactHashes':artifacts,'qualification':'NOT_RUN','scope':contract['limits']}
    save('result.json',result);print(json.dumps({'status':result['status'],'cases':cases,'output':str(out)},ensure_ascii=False))
sys.exit(0 if result['status']=='PASS' else 1)
