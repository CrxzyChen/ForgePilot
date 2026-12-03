"""One category-only retry after the preserved per-command trace overflow."""
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[2]
CONFIG = 'docs/testing/R16-CANVAS-GPU-DEVICE-TRACE-FOCUSED.json'


def main():
    def read(path): return json.loads((ROOT / path).read_text(encoding='utf8'))
    policy = read(CONFIG)
    hashes, cache = {}, {}
    def bind(path, expected=None):
        path = (ROOT / path).resolve()
        if path not in cache:
            with path.open('rb') as stream: cache[path] = hashlib.file_digest(stream, 'sha256').hexdigest()
        assert expected is None or cache[path] == expected, str(path)
        hashes[str(path)] = cache[path]
    for path, expected in policy['inputs'].items(): bind(path, expected)
    bind(CONFIG)
    parent = read(policy['parent'])
    assert parent['status'] == 'FAIL' and [c['status'] for c in parent['cases']] == ['PASS','PASS','FAIL','FAIL']
    assert not parent['skips'] and not parent['changedInputs']
    for field in ('hashes', 'artifactHashes'):
        for path, expected in parent[field].items(): bind(path, expected)
    original_result = read(policy['parentRaw'] + '/result.json')
    assert original_result['status'] == 'FAIL' and original_result['errors'] == ['AssertionError [ERR_ASSERTION]: GPU_DEVICE_TRACE_SIZE_LIMIT']
    assert len(original_result['actions']) == 20 and original_result['retiredAudio'] == dict(starts=32,stops=32,decodes=4,contexts=[],liveCursors=0)
    assert original_result['p95UpperBoundMs'] <= 100
    base = ROOT / 'artifacts/engine-functional/r16-canvas-gpu-device-trace'
    out = Path(tempfile.mkdtemp(prefix='focused-', dir=base))
    root = out / 'project'; shutil.copytree(Path(policy['fixturePackage']).parent, root)
    source = (ROOT / policy['parentRaw'] / 'probe.mjs').read_text(encoding='utf8')
    old = 'const categories = ' + json.dumps(policy['originalCategories'], separators=(',', ':')) + ';'
    new = 'const categories = ' + json.dumps(policy['categories'], separators=(',', ':')) + ';'
    assert source.count(old) == 1
    probe = source.replace(old, new)
    assert probe.count(new) == 1 and probe.replace(new, old) == source
    entry = out / 'probe.mjs'; entry.write_text(probe, encoding='utf8')
    config = read(policy['parentRaw'] + '/config.json')
    config.update(out=str(out), root=str(root))
    assert config['dpi'] == 1.5 and config['appRoot'] == str((ROOT / policy['parentRaw'] / 'app').resolve())
    config_path = out / 'config.json'; config_path.write_text(json.dumps(config, indent=2), encoding='utf8')
    (out / 'specialization.json').write_text(json.dumps(dict(original=policy['parentRaw']+'/probe.mjs',
        categoryEdit=dict(before=old,after=new), exactReverse=True, originalAssertionsUnchanged=True,
        sameCurrentDefaultBuild=True, traceByteCap=67108864, buildParent=policy['parent']),indent=2),encoding='utf8')
    syntax = subprocess.run(['node','--check',str(entry)],capture_output=True,cwd=ROOT,
        creationflags=subprocess.CREATE_NO_WINDOW,timeout=15)
    assert syntax.returncode == 0, syntax.stderr
    environment = dict(__import__('os').environ)
    environment.pop('ELECTRON_RUN_AS_NODE',None)
    for key in list(environment):
        if key.startswith('AIGAME_STUDIO_') and 'GATE' in key: environment.pop(key)
    command=[str(ROOT/policy['electron']),str(entry),str(config_path)]
    run=subprocess.run(command,env=environment,cwd=ROOT,capture_output=True,timeout=90,
        creationflags=subprocess.CREATE_NO_WINDOW)
    (out/'process.json').write_text(json.dumps(dict(command=command,exit=run.returncode,
        stdout=run.stdout.decode('utf8',errors='replace'),stderr=run.stderr.decode('utf8',errors='replace')),indent=2),encoding='utf8')
    raw=read(out/'result.json')
    cases=[]
    def case(name, check):
        try: cases.append(dict(id=name,status='PASS',details=check()))
        except Exception as error: cases.append(dict(id=name,status='FAIL',error=repr(error)))
    def original():
        assert run.returncode == 0 and raw['status']=='PASS' and not raw['errors']
        assert len(raw['actions'])==20 and raw['p95UpperBoundMs']<=100
        assert raw['retiredAudio']==dict(starts=32,stops=32,decodes=4,contexts=[],liveCursors=0)
        assert raw['versions']['electron']=='44.1.1' and raw['versions']['chrome']=='152.0.7977.65'
        return dict(actions=20,p95Ms=raw['p95UpperBoundMs'],audioPairs=32,
            ownedProcessGenerationRetirementPreserved=True,currentOrdinaryStudioBuild=True)
    case('original20-actual-composed-inputs-audio-and-retirement-assertions',original)
    def inventory():
        receipt=read(out/'gpu-device-trace-result.json');assert receipt['status']=='COLLECTED' and not receipt['dataLossOccurred']
        assert 0 < receipt['bytes'] <= policy['maxTraceBytes']
        trace=read(out/'gpu-device-trace.json');assert isinstance(trace['traceEvents'],list)
        categories={}; groups={}
        for event in trace['traceEvents']:
            for category in event.get('cat','').split(','):
                if category: categories[category]=categories.get(category,0)+1
            if 'disabled-by-default-gpu.device' in event.get('cat','').split(','):
                key=json.dumps([event.get('name'),event.get('ph'),event.get('args')],sort_keys=True)
                groups[key]=groups.get(key,0)+1
        value=dict(status='DEVICE_EVENTS_OBSERVED_UNQUALIFIED' if groups else 'NO_DEVICE_TIMESTAMP_EVENTS_OBSERVED',
            bytes=receipt['bytes'],dataLossOccurred=False,totalEvents=len(trace['traceEvents']),categories=categories,
            deviceEvents=categories.get('disabled-by-default-gpu.device',0),
            deviceInventory=[dict(shape=json.loads(key),count=count) for key,count in groups.items()],
            gpuMainPassP95Ms=None,completeGpuFramesQualified=0,qualification='NOT_RUN',
            sourceVersionMatchesRuntime=True,upstreamBinaryBuildAttestation=False,
            interpretation='Real GPU-device category emission inventory only; no complete-pass, all-frame or context/semantic association is inferred. Zero records is missing measurement, never GPU zero work.')
        (out/'timestamp-inventory.json').write_text(json.dumps(value,indent=2),encoding='utf8')
        return value
    case('complete-focused-device-category-emission-inventory',inventory)
    for path,expected in hashes.items():
        with Path(path).open('rb') as stream: assert hashlib.file_digest(stream,'sha256').hexdigest()==expected,path
    artifacts=[p for p in out.iterdir() if p.is_file()]
    artifact_hashes={}
    for p in artifacts:
        with p.open('rb') as stream:artifact_hashes[str(p)]=hashlib.file_digest(stream,'sha256').hexdigest()
    failures=[c for c in cases if c['status']=='FAIL']
    report=dict(identity=policy['identity'],status='FAIL' if failures else 'PASS_SCOPED_CAPABILITY_COLLECTION',
        cases=cases,failures=failures,skips=[],changedInputs=[],hashes=hashes,artifactHashes=artifact_hashes,
        originalFailedParent=policy['parent'],byteCapPreserved=True,onlyCategoriesChanged=True,
        gpuMainPassP95Ms=None,completeGpuFramesQualified=0,formalAdmission=False,qualification='NOT_RUN',scope=policy['scope'])
    path=out/'focused-result.json';path.write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
    print(json.dumps(dict(status=report['status'],path=str(path),cases=[(c['id'],c['status']) for c in cases],
        failures=failures,deviceEvents=cases[-1].get('details',{}).get('deviceEvents')),ensure_ascii=False),flush=True)
    if failures: raise SystemExit(1)


if __name__=='__main__':main()
