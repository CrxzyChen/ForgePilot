import copy
import hashlib
import json
import tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT=Path(__file__).resolve().parents[2]
read=lambda p:json.loads((ROOT/p).read_text(encoding='utf-8-sig'))
bindings={}


def bind(path, expected=None):
    p=(ROOT/path).resolve()
    with p.open('rb') as stream: value=hashlib.file_digest(stream,'sha256').hexdigest()
    assert expected is None or value==expected, str(p)
    bindings[str(p)]=value
    return value


def many(items):
    with ThreadPoolExecutor(max_workers=4) as pool:list(pool.map(lambda item:bind(*item),items))


base=ROOT/'artifacts/engine-functional/r17-resource-cost-wiring'
executions=read(base/'executions.json');bind(base/'executions.json')
gates={}
for key in ['baseline','intermediateWiring','currentWiring','observer','originalCache','originalCatalog','originalAudio','guard']:
    path=ROOT/executions[key]['path']; g=read(path);bind(path)
    assert executions[key]['exitCode']==(1 if key=='baseline' else 0)
    if key in ['baseline','intermediateWiring']:
        many([(path.parent/g['sourceSnapshots'][p],h) for p,h in g['hashes'].items()])
    else: many(g['hashes'].items())
    many(g.get('artifactHashes',{}).items())
    gates[key]=g
    if key in ['baseline','intermediateWiring','currentWiring','observer','guard']:
        assert g['skips']==g['changedInputs']==[]
        assert g['status']==('FAIL' if key=='baseline' else 'PASS')
        assert len(g['failures'])==(3 if key=='baseline' else 0)


def raw(g):return read(next(p for p in g['artifactHashes'] if p.endswith('observations.json')))


assert [c['id'] for c in gates['baseline']['cases']]==[c['id'] for c in gates['currentWiring']['cases']]
assert len(gates['currentWiring']['cases'])==3 and len(gates['observer']['cases'])==5
actor=ROOT/'scripts/engine/check-r17-resource-cost-wiring.mjs'
before_hash=next(h for p,h in gates['baseline']['hashes'].items() if Path(p).resolve()==actor)
bind(actor,before_hash)
for row in raw(gates['baseline']):
    assert row['cold']==row['warm']==[] and row['status']=='FAIL'
    assert row['cacheIdentityPreserved'] is True and row['authorityEqual'] is True
for row in raw(gates['currentWiring']):
    assert row['status']=='PASS' and row['cacheIdentityPreserved'] is True and row['authorityEqual'] is True
    paths={r['projectPath'] for r in row['resources']}
    assert len(row['cold'])==len(row['warm'])==2*len(paths)

normalization=read(base/'contract-json-normalization.json');bind(base/'contract-json-normalization.json')
before_contract=base/'contract-before-json-normalization.json'
after_contract=ROOT/'docs/design/R17-RESOURCE-FINGERPRINT-COST-v1.json'
bind(before_contract,normalization['beforeSha256']);bind(after_contract,normalization['afterSha256'])
assert read(before_contract)==read(after_contract)
assert next(h for p,h in gates['baseline']['hashes'].items() if p.endswith('R17-RESOURCE-FINGERPRINT-COST-v1.json'))==normalization['beforeSha256']


def validate_report(report):
    assert report['format']=='native-resource-fingerprint-cost/1'
    assert report['maxRecords']==256 and report['maxReturnedBytes']==524288
    assert len(report['records'])<=256
    assert report['complete']==(report['droppedRecords']==0)
    assert len(json.dumps(report,ensure_ascii=False,separators=(',',':')).encode('utf-8'))<=524288
    for entry in report['records']:
        assert entry['path'] and entry['resources'] and entry['elapsedMs']>=0
        assert entry['phase'] in ['catalog-fingerprint','cold-revalidation','cache-revalidation']
        if not entry['operationSucceeded']:
            assert entry['hashedBytes'] is None and entry['contentHash'] is None


rows=raw(gates['observer']); presets=[r for r in rows if 'preset' in r]
assert {r['preset'] for r in presets}=={'2d','3d','mixed'}
resource_records=0
for row in presets:
    assert row['status']=='PASS'
    for name in ['cold','warm']:
        report=row[name];validate_report(report)
        assert report['complete'] is True
        assert all(e['operationSucceeded'] is True and e['errorCode'] is None for e in report['records'])
        for entry in report['records']:
            p=Path(row['root'])/entry['path'];assert entry['hashedBytes']==p.stat().st_size
            bind(p,entry['contentHash'])
        resource_records+=len(report['records'])
    assert all(e['phase']=='cache-revalidation' for e in row['warm']['records'])
    assert row['changed']['code']=='NATIVE_RESOURCE_HASH_MISMATCH'
    validate_report(row['changed']['report'])
    assert row['missing']['code']=='ENOENT';validate_report(row['missing']['report'])
    missing=[e for e in row['missing']['report']['records'] if not e['operationSucceeded']]
    assert len(missing)==1 and missing[0]['errorCode']=='ENOENT'
assert resource_records==20
aliases=next(r for r in rows if r.get('id')=='aliases')
assert aliases['reads']==1 and len(aliases['report']['records'])==1
assert len(aliases['report']['records'][0]['resources'])==2;validate_report(aliases['report'])
bounds=next(r for r in rows if r.get('id')=='bounds')
assert bounds['calls']==300 and bounds['nestedCalls']==280 and bounds['hugeCalls']==2
for name in ['countReport','hugeReport','failureReport','nestedReport']:validate_report(bounds[name])
assert len(bounds['countReport']['records'])==256 and bounds['countReport']['droppedRecords']==44
assert len(bounds['hugeReport']['records'])==0 and bounds['hugeReport']['droppedRecords']==2
assert len(bounds['nestedReport']['records'])==256 and bounds['nestedReport']['droppedRecords']==24
assert bounds['originalErrorPreserved'] is True
assert gates['originalCache']['correctness']=='PASS' and gates['originalCache']['cacheHitJsonParses']==0
assert len(gates['originalCache']['checks'])==9
assert gates['originalCatalog']['status']=='PASS' and gates['originalCatalog']['hashesVerified'] is True
assert gates['originalAudio']['status']=='PASS' and len(gates['originalAudio']['cases'])==3
assert all(c['status']=='PASS' for c in gates['originalAudio']['cases'])
assert len(gates['guard']['cases'])==4 and executions['static']['exitCode']==0
controls=[]
for name,source,mutate in [
    ('hide-drop',bounds['countReport'],lambda r:r.update(complete=True)),
    ('invent-failed-byte-count',bounds['failureReport'],lambda r:r['records'][0].update(hashedBytes=0)),
    ('invent-budget',presets[0]['cold'],lambda r:r.update(maxReturnedBytes=1048576)),
    ('remove-resource-address',presets[0]['cold'],lambda r:r['records'][0].update(path='')),
]:
    corrupt=copy.deepcopy(source);mutate(corrupt)
    try:validate_report(corrupt)
    except AssertionError:controls.append(name)
    else:raise AssertionError(name)
bind(__file__)
changes=['studio/compiler/native-resource-cost.ts','studio/compiler/native-resource-catalog.ts','studio/compiler/native-project-loader.ts','studio/compiler/native-definition-cache.ts']
out=Path(tempfile.mkdtemp(prefix='record-',dir=base))
result=dict(identity='r17-resource-fingerprint-cost-record/1',status='SCOPED_RESOURCE_FINGERPRINT_COST_IMPLEMENTED',executions=str(base/'executions.json'),baseline=executions['baseline']['path'],currentWiring=executions['currentWiring']['path'],observer=executions['observer']['path'],baselineFailures=3,wiringCases=3,observerCases=5,successfulResourceReads=20,aliasOwners=2,aliasPhysicalReads=1,continuedControlCalls=582,originalCacheChecks=9,originalAudioCases=3,dependencyGuardCases=4,contractNormalization=str(base/'contract-json-normalization.json'),productChanges={p:bind(p) for p in changes},bindings=bindings,corruptionControls=controls,scope='Optional caller-owned compiler resource fingerprint attribution, preserving actual cold/cache validation reads and shared-path owners. Default calls do not create collectors; cached validators receive the current observer through an independent metadata-only closure factory. Original source/cache/catalog/audio semantics and errors retained.',limitations=['Fingerprint elapsed wall time and successful hashed input bytes only; no audio/image/mesh decoding, GPU allocation/residency, backend Tick phases or overall resource cost qualification.', 'Compiler observer is not yet enabled through ordinary Studio/MCP or private packaged delivery; no user-client restart, install or publication.', 'Null byte/hash values on failed operations mean unknown partial work. Successful fingerprint rows do not imply a matching expected hash or valid project.', 'Observer snapshot and callback-isolation checks are not full memory/GC retirement or observer-overhead qualification.', 'Record limit/oversized-alias/reentrancy controls invoke controlled callbacks, not real large-media or hardware capacity workloads.'],qualification='NOT_RUN',formalAdmission=False,formalProgress='33/48')
path=out/'record.json';path.write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(json.dumps(dict(path=str(path),sha256=hashlib.sha256(path.read_bytes()).hexdigest(),bindings=len(bindings),controls=len(controls),wiringCases=3,observerCases=5)))
