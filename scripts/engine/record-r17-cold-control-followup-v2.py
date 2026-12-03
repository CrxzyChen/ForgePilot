"""Record current cold-control construction without changing formal acceptance."""
import copy
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

ROOT=Path(__file__).resolve().parents[2]
def read(p): return json.loads(Path(p).read_text(encoding='utf-8-sig'))
def absolute(p):
    p=Path(p)
    return p if p.is_absolute() else ROOT/p
def sha(p):
    with absolute(p).open('rb') as f: return hashlib.file_digest(f,'sha256').hexdigest()
def write(p,d): Path(p).write_bytes((json.dumps(d,ensure_ascii=False,indent=2)+'\n').encode('utf8'))
def ref(p):
    p=absolute(p)
    return dict(receipt=str(p.relative_to(ROOT)).replace('\\','/'),receiptSha256=sha(p))
type_patch_path=ROOT/'artifacts/engine-functional/r17-cold-control-type-only/prepared-q2cZUq/preparation.json'
type_patches={c['path']:c for c in read(type_patch_path)['changes']}
def verify_bindings(bindings,allow_type_only=False):
    drift=[]
    for p,h in bindings.items():
        actual=sha(p)
        if actual==h: continue
        key=str(absolute(p).relative_to(ROOT)).replace('\\','/')
        c=type_patches.get(key)
        assert allow_type_only and c and c['beforeSha256']==h and c['afterSha256']==actual and c['exactRuntimeEmission'],p
        assert sha(c['snapshot'])==h
        drift.append(key)
    return drift
def gate(p,n,allow_type_only=False):
    p=absolute(p);r=read(p)
    assert r['status']=='PASS' and len(r['cases'])==n and not r['failures'] and not r['skips']
    assert all(c['status']=='PASS' for c in r['cases'])
    drift=verify_bindings({**r['hashes'],**r['artifactHashes']},allow_type_only)
    return {**ref(p),'status':'PASS','scope':r['scope'],'cases':[dict(id=c['id'],status=c['status']) for c in r['cases']], 'currentWholeRecordedClosure':not drift,'typeOnlySourceDrift':drift,'typeOnlyScopedReadmission':ref(type_patch_path) if drift else None,'failures':0,'skips':[],'qualification':'NOT_RUN','formalAdmission':False}
source_path=absolute(sys.argv[1])
prior_path=ROOT/'artifacts/engine-functional/r17-selection-bundled-followup-record/record-0klurpcs/record.json'
prior=read(prior_path);assert prior['status']=='RECORDED_AND_POST_WRITE_VERIFIED'
status_path=ROOT/'docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json'
assert sha(status_path)==prior['statusDocument']['receiptSha256']
protected=prior['protectedHashes']
for p,h in protected.items(): assert sha(p)==h,p
support=dict(sourceAuthoringParity=gate(source_path,4),bundledAuthoringParity=gate('artifacts/engine-functional/R17/P88-01-bundled-source-parity/run-VWWBEW/result.json',4,True),nativeReplay=gate('artifacts/engine-functional/R17/P88-02-native-source-replay/run-LFzKcm/result.json',3,True),nativeInputLog=gate('artifacts/engine-functional/R17/P88-02-native-input-log/run-FpLy3k/result.json',5))
custom_paths=dict(schemaLifetime='artifacts/engine-functional/r17-deferred-schema-validation/run-IMgEFw/result.json',staticSchemaParity='artifacts/engine-functional/r17-static-schema-parity/run-pH82wz/result.json',originalChecks='artifacts/engine-functional/r17-original-cold-checks/run-MgtpTM/result.json',typeLint='artifacts/engine-functional/r17-cold-control-verification/run-BVjivs/result.json')
for key,p in custom_paths.items():
    r=read(ROOT/p);assert r['status']=='PASS'
    verify_bindings(r['hashes'])
    if 'artifacts' in r:
        verify_bindings({str(absolute(file) if Path(file).is_absolute() else (ROOT/p).parent/file):h for file,h in r['artifacts'].items()})
    support[key]={**ref(p),'status':'PASS','scope':'Actual declared source/control scope only','qualification':'NOT_RUN','formalAdmission':False}
assert len(read(ROOT/custom_paths['schemaLifetime'])['cases'])==4
parity=read(ROOT/custom_paths['staticSchemaParity']);assert len(parity['rows'])==46 and parity['comparisons']==1058 and parity['positive']==528 and parity['negative']==530 and not parity['failures']
assert len(read(ROOT/custom_paths['originalChecks'])['cases'])==7 and not read(ROOT/custom_paths['originalChecks'])['failures']
types=read(ROOT/custom_paths['typeLint']);assert len(types['roots'])==39 and types['diagnostics']==types['lintExitCode']==0
guard_path=ROOT/'artifacts/r10-architecture/P68-01/run-jwVqbl/result.json';guard=read(guard_path);assert guard['status']=='PASS' and len(guard['cases'])==4
verify_bindings({**guard['hashes'],**guard.get('artifactHashes',{})})
base=ROOT/'artifacts/engine-functional/r17-cold-control-followup-record';base.mkdir(parents=True,exist_ok=True);out=Path(tempfile.mkdtemp(prefix='record-',dir=base))
shutil.copyfile(status_path,out/status_path.name)
old=read(status_path);status=copy.deepcopy(old)
changes={}
for preparation_path in ['artifacts/engine-functional/r17-lazy-schema-validation/prepared-am0ROQ/preparation.json','artifacts/engine-functional/r17-typescript-loader/prepared-CXEI1s/preparation.json']:
    for c in read(ROOT/preparation_path)['changes']:
        assert sha(c['beforeSnapshot'])==c['beforeSha256']
        p=c['path'];changes[p]=dict(beforeSha256=c['beforeSha256'],beforeSnapshot=ref(c['beforeSnapshot']),afterSha256=sha(p))
query='studio/commands/domains/animation-queries.ts';query_before=ROOT/'artifacts/engine-functional/r17-lazy-schema-validation/prepared-am0ROQ/animation-queries-before.ts'
changes[query]=dict(beforeSha256=sha(query_before),beforeSnapshot=ref(query_before),afterSha256=sha(query))
for p in ['studio/resource-validation/deferred-schema-validator.ts','studio/compiler/installed-typescript.ts']: changes[p]=dict(new=True,afterSha256=sha(p))
assert len(changes)==39
for p,c in changes.items():
    if p in status['sourceChanges']: status['sourceChanges'][p]['afterSha256']=c['afterSha256']
    else: status['sourceChanges'][p]=copy.deepcopy(c)
metrics=[]
for mode,key in [('source','sourceAuthoringParity'),('bundled','bundledAuthoringParity')]:
    r=read(ROOT/support[key]['receipt']);raw_path=next(absolute(p) for p in r['artifactHashes'] if p.endswith('raw-samples.json'));raw=read(raw_path);assert len(raw['samples'])==192
    for preset in ['2d','3d','mixed']:
        for entry in ['human','ai']:
            rows=[s for s in raw['samples'] if s['preset']==preset and s['path']==entry and s['phase']=='measured'];warm=[s for s in raw['samples'] if s['preset']==preset and s['path']==entry and s['phase']=='warm']
            assert len(rows)==24 and len(warm)==8 and all(s['status']=='PASS' for s in rows+warm)
            times=sorted(s['ms'] for s in rows)
            metrics.append(dict(execution=mode,preset=preset,path=entry,samples=24,p95Ms=times[22],budgetMs=1000,budgetStatus='PASS' if times[22]<=1000 else 'FAIL',parentRssPeak=max(s['memoryAfter']['rss'] for s in rows),raw=ref(raw_path)))
historical={}
for key,s in status['support'].items():
    if not s.get('currentWholeRecordedClosure'): continue
    r=read(ROOT/s['receipt']);drift=[p for p,h in {**r['hashes'],**r.get('artifactHashes',{})}.items() if sha(p)!=h]
    if drift:
        s['currentWholeRecordedClosure']=False;s['applicability']='Preserved at its recorded source epoch; deferred static schema compilation and installed TypeScript loading changed host source. No whole closure readmission.';historical[key]=drift
status['support'].update({'coldControl/'+key:value for key,value in support.items()})
contracts=['docs/design/R17-DEFERRED-SCHEMA-CONTRACT-v1.json','docs/design/R17-TYPESCRIPT-LOADING-CONTRACT-v1.json']
status['supplementalContracts'].extend(ref(p) for p in contracts)
status['originalFrozenContractSourceDrift']=[dict(path=p,frozenSha256=h,currentSha256=sha(p)) for p,h in read(ROOT/'docs/design/R17-AUTHORING-CONTRACT-v1.json')['sourceHashes'].items() if sha(p)!=h]
followup=dict(identity='r17-cold-control-construction-followup/1',priorRecord=ref(prior_path),priorStatusSnapshot=ref(out/status_path.name),sourceChanges=changes,support=support,contracts=[ref(p) for p in contracts],typeOnlyPatch=ref(type_patch_path),metrics=metrics,staticValidatorSlots=46,unusedSelectedCompilations=0,schemaComparisons=1058,originalChecks=7,verification=dict(typeLint=ref(ROOT/custom_paths['typeLint']),dependencyGuard=ref(guard_path)),historicalWholeClosureDrift=historical,preservedFailures=[ref('artifacts/engine-functional/r17-static-schema-parity/run-vsW47J/result.json'),ref('artifacts/engine-functional/r17-cold-control-verification/run-PcrfEI/result.json'),ref('artifacts/engine-functional/r17-source-parity-background/run-0ulmcshg/interruption.json')],ordinarySourceLaunch=ref('artifacts/engine-functional/r17-source-parity-background/run-launch1/launch.json'),claim='No schema/options/input-result cache change. Per-process static validators compile only at actual use and reuse their own compiled function. Same installed TypeScript module object/version through createRequire. One-shot worker isolation, approval, audit, transactions, inverse bytes and failure semantics retained.',remaining=['Frozen 1000ms qualification must use each actual raw P95; no rounding a failing value to PASS.','Child-process RSS, queue and full control cost qualification remain NOT_RUN.','R16 memory root cause remains UNRESOLVED, second physical output DEFERRED_NOT_RUN, original failure/ignored ledger unchanged.'],qualification='NOT_RUN',formalAdmission=False)
status['followups'].append(followup)
status['implementation'].append('Defer 46 static schema validators and per-command animation parsers until use; reuse within the module/process. Load the same installed TypeScript CommonJS API directly without ESM export discovery.')
status['next']=['Continue locating remaining proposal materialization and apply costs against unchanged 1000ms P95.','Measure child RSS/queue and remaining independent qualification, preserving R16 gaps.','Formal R17/R18 remain governed by original dependencies.']
status['record']=str((out/'record.json').relative_to(ROOT)).replace('\\','/')
assert status['cases']==old['cases'] and status['formalProgress']==old['formalProgress'] and status['formalDependencies']==old['formalDependencies']
write(status_path,status)
documents=prior['documents'];ledger=copy.deepcopy(read(ROOT/documents[0])['currentOriginalRustIgnoredExecutions']);before_hashes={}
for p in documents:
    before_hashes[p]=sha(p);shutil.copyfile(ROOT/p,out/Path(p).name);d=read(ROOT/p);assert d['r17IndependentConstructionSourceDrift']['statusDocument']['receiptSha256']==prior['statusDocument']['receiptSha256'];d['r17IndependentConstructionSourceDrift']['statusDocument']=ref(status_path);d['r17IndependentConstructionSourceDrift']['sourceChanges']=status['sourceChanges'];write(ROOT/p,d)
subprocess.run(['node','scripts/sync-engine-board-docs.ts'],cwd=ROOT,check=True,timeout=30)
for p in documents:
    d=read(ROOT/p);before=read(out/Path(p).name);port=d.pop('r17IndependentConstructionSourceDrift');old_port=before.pop('r17IndependentConstructionSourceDrift');assert d==before,p
    assert port.pop('statusDocument')==ref(status_path);old_port.pop('statusDocument');assert port.pop('sourceChanges')==status['sourceChanges'];old_port.pop('sourceChanges');assert port==old_port
for p in documents[:2]: assert read(ROOT/p)['currentOriginalRustIgnoredExecutions']==ledger
for p,h in protected.items(): assert sha(p)==h,p
mirrors=read(ROOT/'artifacts/engine-functional/r16-current-renderer-natural-boundaries/prepared-bt5ocz5z/record-kl0dvrl1/mirror-inputs.json')
for p in mirrors: assert (ROOT/p).read_bytes()==(ROOT/'public/engine-functional'/p).read_bytes(),p
record=dict(identity='r17-cold-control-followup-record/1',status='RECORDED_AND_POST_WRITE_VERIFIED',priorRecord=ref(prior_path),statusDocument=ref(status_path),documents=documents,beforeDocumentHashes=before_hashes,afterDocumentHashes={p:sha(p) for p in documents},protectedHashes=protected,followup=followup,checks=dict(originalCasesPreserved=24,formalProgressUnchanged=True,originalLedgerUnchanged=True,mirrors=len(mirrors),protectedPaths=len(protected)),qualification='NOT_RUN',formalAdmission=False)
write(out/'record.json',record);print(json.dumps(dict(record=str(out/'record.json'),status=record['status'],metrics=metrics,formalProgress=status['formalProgress'],formalAdmission=False)))
