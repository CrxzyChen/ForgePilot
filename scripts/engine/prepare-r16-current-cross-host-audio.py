"""Rebind the original five-tick cross-host comparison to current recorded hosts."""
import hashlib
import json
from pathlib import Path
import tempfile

ROOT = Path(__file__).resolve().parents[2]
original = ROOT/'scripts/engine/check-r16-p86-cross-host-audio-states.py'
text = original.read_text(encoding='utf-8')
body = text.split('    def oracle():', 1)[1].split('    bind(__file__)', 1)[0]
body = '    def oracle():' + body
patches = [
    ("active=value['enabled']", "active=component.get('enabled',True) and observation['checkpoint']['object_metadata'][key['object']]['effective']['enabled']"),
    ("            assert a is not None and b is not None", "            assert (a is None) == (b is None), 'OBSERVATION_CHANGED_NO_AUDIO_PUBLICATION'\n            if a is None:\n                pairs.append(off['tick'])\n                continue"),
    ("        assert pairs == list(range(1,701))", "        assert pairs == list(range(1,701))\n        assert sum(r.get('audio') is not None for r in studio['off']['final']['publications'][:700]) == 13\n        assert sum(r.get('audio') is not None for r in studio['on']['final']['publications'][:700]) == 13"),
]
for before,after in patches:
    assert body.count(before)==1, before
    body=body.replace(before,after)
base=ROOT/'artifacts/engine-functional/r16-current-cross-host-audio';base.mkdir(exist_ok=True)
out=Path(tempfile.mkdtemp(prefix='prepared-',dir=base))
prefix='''import copy, hashlib, json, subprocess, tempfile, traceback
from pathlib import Path
ROOT = Path(ROOT_PATH)
hashes = {}
def bind(path, expected=None):
    p=(ROOT/path).resolve()
    if str(p) not in hashes:
        with p.open('rb') as f: hashes[str(p)]=hashlib.file_digest(f,'sha256').hexdigest()
    assert expected is None or hashes[str(p)]==expected,str(p)
    return p
def read(path): return json.loads(bind(path).read_text(encoding='utf-8'))
def receipt(path,status='PASS'):
    d=read(path);assert d['status']==status,path
    assert not d.get('changedInputs')
    for field in ['hashes','artifactHashes','sourceHashes','protectedHashes','binaries']:
        for p,h in d.get(field,{}).items():bind(p,h)
    return d
def main():
    receipt(METHOD_PATH,'FROZEN_BEFORE_EXECUTION')
    host=receipt('artifacts/engine-functional/r16-current-public-audio/prepared-4SIzYA/host-build-binding.json','PASS_CURRENT_PRIVATE_HOST_BINARIES')
    current=receipt('artifacts/engine-functional/r16-current-studio-audio-work/prepared-s68qwvd0/current-functional-record.json','CURRENT_P85_02_C4_FUNCTIONAL_WORK_EVIDENCE_VERIFIED')
    fixture=receipt('artifacts/engine-functional/R16/public-audio-journey-source/run-hUtRyG/result.json')
    pair=receipt('artifacts/engine-functional/r16-native-audio-work/prepared-io-9kn67vz5/pair-io-sqtgsvy5/result.json')
    proof=receipt('artifacts/engine-functional/r16-current-studio-audio-work/prepared-xqo3f5wc/audit-g5vtngle/result.json','FAIL')
    assert len(pair['groups'])==len(proof['groups'])==2
    assert [g['name'] for g in pair['groups']]==[g['name'] for g in proof['groups']]==['off','on']
    binary=Path(host['player']); package_path=Path(fixture['cases'][0]['details']['package'])
    package=read(package_path);program=package['runtime']['native']['program']
    assert program['seed']==1601 and len(program['audio']['voices'])==32 and len(program['audio']['clips'])==4
    studio={g['name']:read(g['raw']) for g in proof['groups']}
    native={g['name']:read(g['raw']) for g in pair['groups']}
    for g in proof['groups']+pair['groups']:receipt(g['capture'])
    for raw in native.values():assert Path(raw['command'][2]).resolve()==package_path.resolve()
    ticks=[1,481,511,541,661]
    ids=[v['id'] for v in program['audio']['voices']];assert len(set(ids))==32
    expected_by_key={(v['key']['object'],v['key']['component']):v['id'] for v in program['audio']['voices']}
    references={};cases=[];failures=[]
    base=ROOT/'artifacts/engine-functional/r16-current-cross-host-audio'
    out=Path(tempfile.mkdtemp(prefix='run-',dir=base))
    def case(name,function):
        try:cases.append(dict(id=name,status='PASS',details=function()))
        except Exception:
            cases.append(dict(id=name,status='FAIL',error=traceback.format_exc()));failures.append(name)
'''
prefix=prefix.replace('ROOT_PATH',repr(str(ROOT))).replace('METHOD_PATH',repr(str(out/'method.json')))
suffix='''    bind(__file__)
    result=dict(identity='r16-current-cross-host-audio/1',status='FAIL' if failures else 'PASS',
        cases=cases,failures=failures,changedInputs=[],skips=[],hashes=hashes,
        artifactHashes={str(p):hashlib.sha256(p.read_bytes()).hexdigest() for p in out.iterdir() if p.is_file()},
        retainedObservationFailures=current['retainedObservationFailures'],
        scope='Original five fixed action ticks:160 reference states and320 real states per host;700 actual Studio publications compared. Reuses current recorded windows; headless oracle supplements them.',
        actualDistinctDeviceSwitch='DEFERRED_NOT_RUN',qualification='NOT_RUN',formalAdmission=False,
        limitations=['Not UI pixel/input parity or complete timing neutrality.','Original observation failures retained; no whole-pair PASS.'])
    path=out/'result.json';path.write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\\n',encoding='utf-8')
    print(json.dumps({'path':str(path),'status':result['status'],'cases':len(cases),'failures':failures,'bindings':len(hashes)}))
    return 1 if failures else 0
if __name__=='__main__':raise SystemExit(main())
'''
generated=out/'check.py';generated.write_text(prefix+body+suffix,encoding='utf-8')
digest=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
method=dict(identity='r16-current-cross-host-audio-method/1',status='FROZEN_BEFORE_EXECUTION',
    original=str(original),generated=str(generated),fixedTicks=[1,481,511,541,661],voices=32,
    scope='Current source and actual recorded hosts replace historical bindings. Original comparison functions unchanged except the already accepted v2 DTO enabled/no-change fixes. No new host capture.',
    patches=[dict(before=a,after=b) for a,b in patches],
    hashes={str(p):digest(p) for p in [Path(__file__),original,generated,ROOT/'docs/testing/R16-P86-CROSS-HOST-AUDIO-STATES-V2.json']},
    qualification='NOT_RUN',formalAdmission=False)
(out/'method.json').write_text(json.dumps(method,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(json.dumps({'script':str(generated),'method':str(out/'method.json')}))
