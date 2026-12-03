"""Audit scoped native target accounting, preserving baseline and old protocol evidence."""
import argparse, ast, hashlib, json, re, tempfile
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
BASE=ROOT/'artifacts/engine-functional/r17-player-frame-targets'
def sha(path):
    with Path(path).open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
def read(path):return json.loads(Path(path).read_text(encoding='utf-8'))
def require(ok, message):
    if not ok:raise ValueError(message)
def target_equations(data):
    require(data['format']=='native-player-renderer-resources/3','resource schema')
    targets=data['frameTargets'];require([r['role'] for r in targets]==['multisample-color','multisample-depth','shadow-depth'],'target roles')
    for row in targets:
        require(row['mipLevels']==1 and row['layers']==1 and row['bytesPerTexel']==4,'selected actual format')
        require(row['payloadBytes']==row['width']*row['height']*row['samples']*4,'target payload')
    require(data['frameTargetPayloadBytes']==sum(r['payloadBytes'] for r in targets),'target sum')
    require(data['staticAssetPayloadBytes']+sum(data['dynamicPayloadBytes'].values())==data['ownedResourcePayloadBytes'],'old resource sum')
    require(data['observedResourceAndTargetPayloadBytes']==data['ownedResourcePayloadBytes']+data['frameTargetPayloadBytes'],'combined sum')
    require('frame-targets' not in data['unaccountedCategories'] and 'surface-swapchain-and-compositor' in data['unaccountedCategories'],'exclusions')
    require(data['qualification']=='NOT_EVALUATED','no promotion')
def main():
    parser=argparse.ArgumentParser();parser.add_argument('--current',required=True);parser.add_argument('--legacy',required=True);args=parser.parse_args()
    bindings={}
    def bind(path,expected=None):
        path=Path(path).resolve();value=sha(path);require(expected is None or value==expected,'binding: '+str(path));bindings[str(path)]=value;return value
    def receipt(path,current=False):
        path=Path(path).resolve();bind(path);value=read(path)
        for name,digest in value.get('hashes',{}).items():
            if current:bind(ROOT/name,digest)
            snapshot=value.get('sourceSnapshots',{}).get(name)
            if snapshot:bind(path.parent/snapshot,digest)
        for name,digest in value.get('artifacts',value.get('artifactHashes',{})).items():bind(ROOT/name,digest)
        require(not value.get('changedInputs') and not value.get('skips'),'changed/skipped')
        return value
    baseline=receipt(BASE/'run-agaizbtg/result.json')
    require(baseline['status']=='FAIL' and len(baseline['cases'])==2,'baseline identity')
    for row in baseline['cases']:
        require(row['status']=='FAIL' and row['exitCode']==1,'baseline rejection')
        require('PLAYER_CONTROL_SELECTION' in (BASE/'run-agaizbtg'/row['id']/'stderr.jsonl').read_text(),'baseline selection error')
    current=receipt(args.current,True);legacy=receipt(args.legacy,True)
    for value,version in [(current,'native-player-renderer-resources/3'),(legacy,'native-player-renderer-resources/2')]:
        require(value['status']=='PASS' and len(value['cases'])==2,'ordinary windows')
        for row in value['cases']:
            require(row['status']=='PASS' and row['exitCode']==0 and not row['readerErrors'],'window exit')
            require(row['close']['status']=='CLOSED' and row['close']['data']['teardownComplete'],'normal close')
            require(row['terminal']['outstandingContexts']==0,'context retirement')
            require(len(row['rendererSnapshots'])==2 and len(row['gpuSnapshots'])==2,'original observations')
            for data in row['rendererSnapshots']:
                require(data['format']==version,'version isolation')
                if version.endswith('/3'):target_equations(data)
                else:require('frameTargets' not in data and 'frame-targets' in data['unaccountedCategories'],'legacy unchanged')
    checks=receipt(BASE/'checks-qiu7a7at/result.json',True)
    require(checks['status']=='PASS' and [r['passed'] for r in checks['cases']]==[2,13,6],'21 native tests')
    test_binaries=set()
    for case in checks['cases']:
        log=Path(case['log']).read_text()
        match=re.search(r'Running unittests .* \((target[^\n]+\.exe)\)',log)
        require(match is not None,'native test binary identity')
        executable=ROOT/match[1];bind(executable);test_binaries.add(str(executable))
    require(len(test_binaries)==1,'selected test executable changed')
    raw=read(BASE/'checks-qiu7a7at/gpu/result.json')
    for key in ['initial','resized','observed','shadow']:target_equations(raw[key])
    require(raw['initial']['frameTargetPayloadBytes']==1143328,'odd size')
    require(raw['resized']['frameTargetPayloadBytes']==1234016,'resized target')
    require(raw['shadow']['frameTargets'][2]['payloadBytes']==4194304,'actual resized shadow')
    guard=receipt(ROOT/'artifacts/r10-architecture/P68-01/run-Zt7ZXn/result.json',True)
    require(guard['status']=='PASS' and len(guard['cases'])==4 and all(c['status']=='PASS' for c in guard['cases']),'dependency guard')
    original=ROOT/'scripts/engine/check-r17-controller-gpu-diagnostics-v3.py';new=ROOT/'scripts/engine/check-r17-player-frame-targets.py'
    bind(original);bind(new)
    def assertions(text):return [ast.dump(n,include_attributes=False) for n in ast.walk(ast.parse(text)) if isinstance(n,ast.Assert)]
    old=assertions(original.read_text());new_text=new.read_text().replace('native-player-control/7','native-player-control/6').replace('native-player-renderer-resources/3','native-player-renderer-resources/2')
    retained=assertions(new_text)
    require(all(old.count(v)<=retained.count(v) for v in set(old)),'original assertions removed')
    negative=[]
    import copy
    for label,mutate in [('target-byte',lambda d:d['frameTargets'][0].update(payloadBytes=0)),
            ('combined-total',lambda d:d.update(observedResourceAndTargetPayloadBytes=0)),
            ('missing-shadow',lambda d:d['frameTargets'].pop()),
            ('false-qualification',lambda d:d.update(qualification='PASS'))]:
        data=copy.deepcopy(current['cases'][0]['rendererSnapshots'][0]);mutate(data)
        try:target_equations(data)
        except ValueError:negative.append(label)
        else:raise ValueError('corruption admitted: '+label)
    for path in [Path(__file__),ROOT/'docs/design/R17-PLAYER-FRAME-TARGETS-v1.json',BASE/'initial-test-environment-failure.json',BASE/'build.log'] :bind(path)
    require('Finished' in (BASE/'build.log').read_text(),'actual binary build')
    protected={p:bind(ROOT/p) for p in ['lib/roadmap.ts','docs/design/ENGINE-FUNCTIONAL-PLAN.json','docs/design/ENGINE-ACCEPTANCE-POLICY-v2.json','docs/testing/R16-MEMORY-ACCEPTANCE-AMENDMENT.json']}
    result=dict(identity='r17-player-frame-target-record/1',status='SCOPED_NATIVE_TARGET_ACCOUNTING_IMPLEMENTED',
        current=str(Path(args.current).resolve()),legacy=str(Path(args.legacy).resolve()),verifiedBindings=len(bindings),hashes=bindings,
        nativeTests=21,testExecutables=sorted(test_binaries),ordinaryWindows=4,dependencyCases=4,originalActorAssertions=len(old),corruptionControls=negative,
        protected=protected,qualification='NOT_RUN',formalAdmission=False,
        limitations=['Native control/7 only; Studio/MCP adapters remain on explicit control/6.',
            'Persistent logical target payload only; not complete GPU allocation, physical VRAM, timing or calibrated memory qualification.',
            'Old binary baseline and first missing-test-output-directory failure retained.'])
    out=Path(tempfile.mkdtemp(prefix='record-',dir=BASE));path=out/'record.json';path.write_text(json.dumps(result,indent=2)+'\n',encoding='utf-8')
    print(json.dumps(dict(path=str(path),sha256=sha(path),verifiedBindings=len(bindings),originalAssertions=len(old),status=result['status'])))
if __name__=='__main__':main()
