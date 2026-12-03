"""Source-bound ADR 0029 repair acceptance; never promotes the full Rust failure."""
from pathlib import Path
import argparse,json,re,sys
from sources import ROOT,sha,write_new,native_sources,host_sources
p=argparse.ArgumentParser();p.add_argument('attempt');a=p.parse_args()
b=ROOT/'artifacts/engine-product/ADR0029';out=b/('acceptance-'+a.attempt);out.mkdir(exist_ok=False);pins={}
def read(path):
 path=Path(path);path=path if path.is_absolute() else ROOT/path
 pins[path.relative_to(ROOT).as_posix()]=sha(path)
 return json.loads(path.read_bytes())
def inputs(mapping):
 for path,digest in mapping.items():assert sha(ROOT/path)==digest,path
def from_log(path):
 path=ROOT/path;pins[path.relative_to(ROOT).as_posix()]=sha(path)
 matches=re.findall(r'D:\\game-creator\\artifacts\\[^\r\n]+',path.read_text(encoding='utf8'))
 assert matches,path
 return Path(matches[-1])/'result.json'
n=native_sources();h=host_sources();assert n==read(b/'before-01/native.json')
before=read(b/'before-01/host.json')
changed=sorted(path for path in h.keys()&before.keys() if h[path]!=before[path])
assert changed==sorted(['studio/contracts/native-game-host.ts','studio/contracts/scene-render-preview.ts','studio/workspace/changesets/preview-task.ts','studio/workspace/changesets/preview-executor.ts','studio/compiler/native-project-loader.ts','studio/capabilities/installed-sdk-contract-test.ts'])
assert h.keys()-before.keys()=={'studio/capabilities/installed-sdk-scene-expectations.json'} and not before.keys()-h.keys()
oldgates=read(b/'before-01/gates.json');gates={};transitions=[]
for name in ['contracts','compiler','world','guest','host','presentation','composition','guard']:
 log=f'work/adr0029-{name}-final04.log'
 path=from_log(log);j=read(path);old=read(oldgates[name]['path']);assert sha(ROOT/oldgates[name]['path'])==oldgates[name]['sha256']
 assert j['status']=='PASS' and not j['changedInputs'] and not j['skips'];inputs(j['hashes'])
 assert [c['id'] for c in j['cases']]==[c['id'] for c in old['cases']]
 assert all(c['status']=='PASS' for c in j['cases'])
 gates[name]=dict(path=path.relative_to(ROOT).as_posix(),cases=len(j['cases']),status=j['status'])
 transitions.extend(dict(gate=name,id=now['id'],before=prior['status'],after=now['status'],originalError=prior.get('error')) for prior,now in zip(old['cases'],j['cases'],strict=True))
 if name=='composition':
  sdk=j['cases'][3]['details']['result'];assert sdk['status']=='PASS' and len(sdk['cases'])==11;inputs(sdk['inputHashes'])
assert sum(x['cases'] for x in gates.values())==28
rust=read('artifacts/r10-architecture/rust-regression/run-MiaB3k/result.json');inputs(rust['hashes']);inputs(rust['binaries'])
assert rust['status']=='FAIL' and not rust['changedInputs'] and len(rust['baselineCoverage'])==261 and all(x['status']=='PASS' for x in rust['baselineCoverage'])
prior=read(oldgates['rust']['path']);old={(i,c['name']):c['status'] for i,r in enumerate(prior['runs']) for c in r['cases']};now={(i,c['name']):c['status'] for i,r in enumerate(rust['runs']) for c in r['cases']}
assert not old.keys()-now.keys()
improved=[dict(run=k[0],name=k[1],before=old[k],after=now[k]) for k in old if old[k]!=now[k]]
assert len(improved)==1 and improved[0]['name'].endswith('static_resource_upload_mapping_is_validated_then_released') and improved[0]['before']=='FAILED' and improved[0]['after']=='ok'
added=[dict(run=k[0],name=k[1],status=now[k]) for k in now.keys()-old.keys()];assert len(added)==250 and sum(x['status']=='ok' for x in added)==249 and sum(x['status'].startswith('ignored') for x in added)==1
failures=[dict(run=k[0],name=k[1],status=v) for k,v in now.items() if v=='FAILED'];ignored=[dict(run=k[0],name=k[1],status=v) for k,v in now.items() if v.startswith('ignored')]
assert len(now)==1884 and len(failures)==3 and len(ignored)==220 and sum(v=='ok' for v in now.values())==1661
layer=read('artifacts/engine-product/N11/boundaries-7Cf6pE/result.json');assert layer['status']=='PASS'
repairs=read(from_log('work/adr0029-repairs-final.log'));assert repairs['status']=='PASS' and len(repairs['cases'])==3;inputs(repairs['hashes'])
preview=read(from_log('work/adr0029-preview-negatives02.log'));assert preview['status']=='PASS' and len(preview['cases'])==2;inputs(preview['hashes'])
preview_actual=read(preview['cases'][0]['details']['actualPath']);assert preview_actual['status']=='PASS' and len(preview_actual['cases'])==2;inputs(preview_actual['hashes']);inputs(preview_actual['artifactHashes'])
type_log=ROOT/'work/adr0029-types-final.log';assert type_log.read_text(encoding='utf8').strip()=='DIAGNOSTICS 0';pins[type_log.relative_to(ROOT).as_posix()]=sha(type_log)
ordinary=[]
for mode in ['player','studio']:
 label='adr0029-'+mode+'-02';root=ROOT/'artifacts/engine-product/N11/ordinary'
 report=read(b/(label+'-analysis.json'));assert report['status']=='PASS' and len(report['rows'])==1
 row=report['rows'][0];assert len(row['checks'])==51 and all(row['checks'].values()) and row['residentAfterBytes']==0
 terminal=read(root/('run-'+label+'-terminal.json'));bound=read(root/('run-'+label+'-sources.json'))
 assert terminal['exit']==0 and not terminal['timedOut'] and terminal['sourcesUnchanged'] and terminal['processesRetired']
 assert terminal['nativeAfter']==bound['nativeBefore']==n and terminal['hostAfter']==bound['hostBefore']==h;inputs(bound['fixedInputs'])
 ordinary.append(dict(mode=mode,label=label,checks=51,status='PASS',processesRetired=True,trackedPayloadAfterBytes=0))
lifecycle=read('artifacts/engine-product/N11/application-lifecycle-adr0029-02/result.json');assert lifecycle['status']=='PASS_ORDINARY_LIFECYCLE' and lifecycle['sourcesUnchanged'] and lifecycle['binaryUnchanged'] and lifecycle['processRetired'] and not lifecycle['forcedCleanup'];inputs(lifecycle['hashes'])
assert lifecycle['headless']['exit']==0 and lifecycle['headless']['tick']==3
write_new(out/'case-transitions.json',transitions)
write_new(out/'rust-preservation.json',dict(status='FULL_REGRESSION_FAIL_RETAINED',beforeCases=len(old),currentCases=len(now),passed=1661,failed=failures,ignored=ignored,previouslyUnexecuted=added,improved=improved,baseline261Passed=True,allNativeSourceAndOriginalAssertionsUnchanged=True,scope='--no-fail-fast exposes all requested targets; domain gates verify their actual required cases and carry all global failures. Strict verifiedRustRegression still rejects FAIL.'))
write_new(out/'sources.json',dict(native=n,host=h,changedHost=changed,addedHost=sorted(h.keys()-before.keys()),removedHost=[],publicSdkAndSchemasUnchanged=True))
write_new(out/'gates.json',gates)
write_new(out/'ordinary.json',ordinary)
pins[Path(__file__).resolve().relative_to(ROOT).as_posix()]=sha(__file__)
write_new(out/'inputs.json',pins)
write_new(out/'acceptance.json',dict(status='PASS_DOMAIN_ARCHITECTURE_REPAIR_WITH_THREE_EXISTING_RUST_FAILURES',task='N11-13',domainGates=8,domainCases=28,domainFailures=0,repairChecks=3,previewChecks=2,actualPreviewCases=2,ordinary=ordinary,lifecycle='PASS',headless='PASS',rust=dict(total=1884,passed=1661,failed=3,ignored=220,status='FAIL'),nativeImplementationAndAssertions='UNCHANGED',hostFilesChanged=6,hostFilesAdded=1,publicSdkSchemasAndDependencyAllowlist='UNCHANGED',qualification='N08/N09/C11/performance/device/listening NOT_PROMOTED',scope='Eight current domain gates repaired. Full Rust and historical overall framework closure remain unqualified; no all-engine PASS.'))
print('PASS_DOMAIN_ARCHITECTURE_REPAIR_WITH_THREE_EXISTING_RUST_FAILURES',out)
