import copy
import difflib
import hashlib
import json
from pathlib import Path
import tempfile

ROOT=Path(__file__).resolve().parents[2]
read=lambda p:json.loads(Path(p).read_text(encoding='utf-8'))
bindings={}
def bind(p,expected=None):
    p=(ROOT/Path(p)).resolve(); h=hashlib.sha256(p.read_bytes()).hexdigest()
    assert expected is None or h==expected,str(p)
    assert str(p) not in bindings or bindings[str(p)]==h
    bindings[str(p)]=h
    return h

base=ROOT/'artifacts/engine-functional/r17-build-resource-diagnostics'
out=Path(tempfile.mkdtemp(prefix='record-',dir=base))
before_path=ROOT/'artifacts/engine-functional/R17/build-resource-diagnostics/run-fUMD25/result.json'
after_path=ROOT/'artifacts/engine-functional/R17/build-resource-diagnostics/run-FvZxJz/result.json'
before=read(before_path);after=read(after_path)
bind(before_path);bind(after_path)
assert before['status']=='FAIL' and len(before['failures'])==9
assert after['status']=='PASS' and after['failures']==[]
for report,path in [(before,before_path),(after,after_path)]:
    assert report['skips']==[] and report['changedInputs']==[] and len(report['cases'])==9
    for p,h in report['hashes'].items():
        bind(path.parent/report['sourceSnapshots'][p],h)
        if report is after:
            bind(p,h)
    for p,h in report['artifactHashes'].items():bind(p,h)
assert [c['id'] for c in before['cases']]==[c['id'] for c in after['cases']]
actor='scripts/engine/check-r17-build-resource-diagnostics.mjs'
assert before['hashes'][actor]==after['hashes'][actor]
raw=lambda r:read(next(p for p in r['artifactHashes'] if p.endswith('observations.json')))
old_rows=raw(before);rows=raw(after)
assert len(old_rows)==len(rows)==9

def validate(row):
    assert row['status']=='PASS' and row['sourceRestored'] is True and row['noOutput'] is True
    assert row['recoveredDiagnostics']==[]
    assert [c['label'] for c in row['calls']]==['invalid-config','missing-config','source-hash','derived-hash']
    invalid,missing,source,derived=[c['error'] for c in row['calls']]
    for error,code,path,cause in [(invalid,'BUILD_CONFIG_INVALID','build/windows.development.json','SyntaxError'),(missing,'BUILD_CONFIG_READ_FAILED','build/windows.release.json','ENOENT')]:
        assert error['code']==code and error['details']['path']==path
        assert error['details']['operation']=='build.windows' and error['details']['profile']=='development'
        assert error['details']['cause']['code']==cause and error['details']['cause']['message']
    for error,field in [(source,'sourceHash'),(derived,'derivedHash')]:
        assert error['code']=='NATIVE_RESOURCE_HASH_MISMATCH'
        assert error['details']==dict(resourceId='clip:neutral-tone',path='assets/neutral-tone.wav',catalogPath='assets/native-resources.json',field=field,expectedHash=row['expectedHash'],actualHash=row['actualHash'])
    root=Path(row['root'])
    audio=(root/'assets/neutral-tone.wav').read_bytes(); changed=bytearray(audio);changed[44]^=1
    assert hashlib.sha256(audio).hexdigest()==row['expectedHash']
    assert hashlib.sha256(changed).hexdigest()==row['actualHash']

wire_replies=0
for old,row in zip(old_rows,rows):
    validate(row)
    assert (old['preset'],old['entry'])==(row['preset'],row['entry'])
    assert old['sourceRestored'] is True and old['noOutput'] is True and len(old['calls'])==4
    assert all('details' not in c['error'] or not c['error']['details'] for c in old['calls'])
    assert all(c['error']['code']=='NATIVE_RESOURCE_HASH_MISMATCH' for c in old['calls'][2:])
    if row['entry']!='human-service':
        wire=Path(row['root'])/'wire.jsonl'
        replies=[json.loads(line)['result'] for line in wire.read_text(encoding='utf-8').splitlines()]
        assert len(replies)==5
        for result,call in zip(replies[:4],row['calls']):
            assert result['isError'] is True and result['structuredContent']==call['error']
        assert not replies[4].get('isError',False) and replies[4]['structuredContent']==[]
        wire_replies+=len(replies)
assert wire_replies==30

profile=read(ROOT/'docs/testing/R17-BUILD-RESOURCE-DIAGNOSTICS-v1.json')
product_diffs={}
for p in profile['productPaths']:
    snapshot=before_path.parent/before['sourceSnapshots'][p]
    current=(ROOT/p).read_text(encoding='utf-8');old=snapshot.read_text(encoding='utf-8')
    assert current!=old
    diff=''.join(difflib.unified_diff(old.splitlines(True),current.splitlines(True),fromfile=p+' before',tofile=p))
    diff_path=out/(Path(p).name+'.diff');diff_path.write_text(diff,encoding='utf-8');bind(diff_path)
    product_diffs[p]=dict(before=before['hashes'][p],after=bind(p),diff=str(diff_path))
prior=read(ROOT/profile['baselineDelivery'])
drift=[p for p,h in prior['sources'].items() if (ROOT/p).is_file() and hashlib.sha256((ROOT/p).read_bytes()).hexdigest()!=h]
assert sorted(drift)==sorted(profile['productPaths']),drift
prepared_path=ROOT/'artifacts/engine-functional/r17-mcp-output-native/prepared-irKaof/prepared.json'
prepared=read(prepared_path);bind(prepared_path)
for p,h in {**prepared['sources'],**prepared['copied'],**prepared['hashes']}.items():bind(p,h)
assert prepared['installed'] is False and prepared['activeClientReplaced'] is False

build_path=ROOT/'artifacts/engine-functional/R17/P88-02-build-return/run-r59y6O/result.json'
build=read(build_path);bind(build_path)
assert build['status']=='PASS' and build['skips']==[] and build['failures']==[] and build['changedInputs']==[]
assert len(build['cases'])==8 and all(c['status']=='PASS' for c in build['cases'])
for p,h in {**build['hashes'],**build['artifactHashes']}.items():bind(p,h)
for name,path in [('catalog','artifacts/r10-native-resource-catalog-v2/run-YPLIus/result.json'),('audio','artifacts/r10-native-audio-resources-v1/run-mQx7gH/result.json')]:
    result=read(ROOT/path);bind(path);assert result['status']=='PASS'
    for p,h in result['hashes'].items():bind(p,h)
    if name=='audio':assert len(result['cases'])==3 and all(c['status']=='PASS' for c in result['cases'])
    else:assert result['hashesVerified'] is True and result['firstRevision']!=result['nextRevision'] and result['budgets']==[67108864]*4+[0]

controls=[]
for name,mutate in [
    ('wrong-config-path',lambda x:x['calls'][0]['error']['details'].update(path='')),
    ('lost-io-cause',lambda x:x['calls'][1]['error']['details']['cause'].update(code='UNKNOWN')),
    ('wrong-resource-id',lambda x:x['calls'][2]['error']['details'].update(resourceId='clip:other')),
    ('wrong-hash-field',lambda x:x['calls'][3]['error']['details'].update(field='sourceHash')),
    ('fabricated-hash',lambda x:x['calls'][2]['error']['details'].update(actualHash='0'*64)),
    ('published-on-failure',lambda x:x.update(noOutput=False)),
]:
    row=copy.deepcopy(rows[0]);mutate(row)
    try:validate(row)
    except AssertionError:controls.append(name)
    else:raise AssertionError('Accepted corrupt evidence: '+name)
bind(__file__)
bind(base/'verification/tsconfig.json')
bind('artifacts/engine-functional/r17-mcp-output-native/prepared-yVX2D6/preparation-failure.json')
record=dict(identity='r17-build-resource-diagnostics-record/1',status='SCOPED_DIAGNOSTIC_REPAIR_VERIFIED',
    baseline=str(before_path),current=str(after_path),baselineFailures=9,currentCases=9,structuredFailures=36,completeMcpReplies=wire_replies,
    preparedDelivery=str(prepared_path),productChanges=product_diffs,originalBuildRegression=str(build_path),buildCases=8,
    originalResourceCatalog='artifacts/r10-native-resource-catalog-v2/run-YPLIus/result.json',originalAudioResources='artifacts/r10-native-audio-resources-v1/run-mQx7gH/result.json',
    staticVerification=dict(lint=dict(exitCode=0,toolChunk='d1df7d'),targetedTypecheck=dict(exitCode=0,toolChunk='4f0a02')),
    corruptionControls=controls,bindings=bindings,qualification='NOT_RUN',formalAdmission=False,formalProgress='33/48',
    scope='Three source/5 presets through direct human build service, source MCP and current private ordinary packaged MCP. Invalid/missing config and source/derived resource hash mismatch preserve structured project-relative addresses and causes, publish no output, restore exact source and allow subsequent diagnostics. Original successful builds, return budget, catalog/cache and audio metadata admission checks pass.',
    limitations=['Only these selected config/resource failure paths; not every compiler diagnostic or complete P88-02 acceptance.',
                'No GUI flows, renderer, physical audio, gameplay execution or performance/memory qualification.',
                'Earlier evidence that bound either changed product source keeps its historical epoch; diagnostic-only edits do not silently refresh its full closure.',
                'Preparation initially failed on an incomplete source-hash lookup, before bundling; preserved and corrected to verify prior sources/copied/hashes.'])
path=out/'record.json';path.write_text(json.dumps(record,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(json.dumps(dict(path=str(path),sha256=hashlib.sha256(path.read_bytes()).hexdigest(),bindings=len(bindings),controls=len(controls))))
