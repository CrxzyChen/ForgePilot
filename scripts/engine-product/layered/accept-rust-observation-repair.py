"""Current-source closure of the three retained Rust failures, without test deletion."""
from pathlib import Path
import json,re,sys
from sources import ROOT,sha,write_new,native_sources,host_sources
assert len(sys.argv)==2
base=ROOT/'artifacts/engine-product/N11';out=base/('rust-repair-acceptance-'+sys.argv[1]);out.mkdir(exist_ok=False);pins={}
def read(path):
 p=Path(path);p=p if p.is_absolute() else ROOT/p
 pins[p.relative_to(ROOT).as_posix()]=sha(p);return json.loads(p.read_bytes())
def verify(values):
 for path,digest in values.items():assert sha(ROOT/path)==digest,path
def gate_path(log):
 p=ROOT/log;pins[log]=sha(p)
 matches=re.findall(r'D:\\game-creator\\artifacts\\[^\r\n]+',p.read_text(encoding='utf8'))
 assert matches,log
 return Path(matches[-1])/'result.json'
before=base/'rust-repair-before-01';n=native_sources();h=host_sources();assert h==read(before/'host.json')
audit=read(base/'rust-repair-audit-02/result.json');assert audit['status']=='PASS_ORIGINAL_ASSERTIONS_AND_IGNORES_PRESERVED';assert n==audit['native'];verify(audit['inputs'])
assert audit['testDeclarations']==2811 and audit['assertions']==16593 and len(audit['newTests'])==4
runs=read(base/'rust-repair-validation-01/runs.json');assert len(runs)==16 and all(x['exit']==0 for x in runs)
latest=read('artifacts/r10-architecture/rust-regression/latest.json');rust=read(latest['report']);verify(rust['hashes']);verify(rust['binaries'])
assert rust['status']=='PASS' and not rust['changedInputs']
assert len(rust['baselineCoverage'])==261 and all(x['status']=='PASS' for x in rust['baselineCoverage'])
for r in rust['runs']:
 assert r['exit']==0 and not r.get('error')
 assert all(s['filtered']==0 for s in r['summaries'])
 assert sum(s['passed']+s['failed']+s['ignored'] for s in r['summaries'])==len(r['cases'])
old=read(read(before/'failures.json')['path'])
prior={(i,c['name']):c['status'] for i,r in enumerate(old['runs']) for c in r['cases']}
now={(i,c['name']):c['status'] for i,r in enumerate(rust['runs']) for c in r['cases']}
assert len(prior)==1884 and len(now)==1888 and not prior.keys()-now.keys()
fixed=[{'run':k[0],'name':k[1],'before':v,'after':now[k]} for k,v in prior.items() if v!=now[k]]
assert len(fixed)==3 and all(x['before']=='FAILED' and x['after']=='ok' for x in fixed)
assert all(now[k]=='ok' for k in now.keys()-prior.keys())
assert sum(v.startswith('ignored') for v in now.values())==220 and sum(v=='ok' for v in now.values())==1668
oldgates=read('artifacts/engine-product/ADR0029/acceptance-02/gates.json');gates={}
for name,previous in oldgates.items():
 path=gate_path('artifacts/engine-product/N11/rust-repair-validation-01/'+name+'.log');g=read(path);oldg=read(previous['path'])
 assert g['status']=='PASS' and not g['changedInputs'] and not g['skips'];verify(g['hashes'])
 assert [c['id'] for c in g['cases']]==[c['id'] for c in oldg['cases']]
 if name=='composition':verify(g['cases'][3]['details']['result']['inputHashes'])
 gates[name]={'path':path.relative_to(ROOT).as_posix(),'cases':len(g['cases']),'status':'PASS'}
assert sum(g['cases'] for g in gates.values())==28
layer_log=ROOT/'artifacts/engine-product/N11/rust-repair-validation-01/layers.log'
layer=json.loads(next(l for l in layer_log.read_text(encoding='utf8').splitlines() if l.startswith('{')));assert layer['status']=='PASS'
layer_result=read(layer['out']+'/result.json');assert layer_result['status']=='PASS'
binding=read(base/'build-ordinary-rust-repair-final-01/binding.json');assert binding['sources']==n and binding['terminal']['sourcesUnchanged'];assert sha(base/'build-ordinary-rust-repair-final-01'/binding['executable'])==binding['sha256']
ordinary=[]
for mode in ['player','studio']:
 label='rust-repair-'+mode+'-01';report=read(base/'rust-repair-validation-01'/(mode+'-analysis.json'));assert report['status']=='PASS' and len(report['rows'])==1
 row=report['rows'][0];assert len(row['checks'])==51 and all(row['checks'].values()) and row['residentAfterBytes']==0
 terminal=read(base/'ordinary'/('run-'+label+'-terminal.json'));bound=read(base/'ordinary'/('run-'+label+'-sources.json'))
 assert terminal['exit']==0 and terminal['sourcesUnchanged'] and terminal['processesRetired'] and not terminal['timedOut']
 assert terminal['nativeAfter']==bound['nativeBefore']==n and terminal['hostAfter']==bound['hostBefore']==h;verify(bound['fixedInputs'])
 ordinary.append({'mode':mode,'label':label,'checks':51,'status':'PASS','trackedPayloadAfterBytes':0,'processesRetired':True})
lifecycle=read(base/'application-lifecycle-rust-repair-01/result.json');assert lifecycle['status']=='PASS_ORDINARY_LIFECYCLE' and lifecycle['sourcesUnchanged'] and lifecycle['binaryUnchanged'] and lifecycle['processRetired'] and not lifecycle['forcedCleanup'];verify(lifecycle['hashes'])
assert lifecycle['headless']['exit']==0 and lifecycle['headless']['tick']==3
targeted=read(base/'rust-repair-targeted-01/runs.json');assert len(targeted)==5 and all(r['exit']==0 for r in targeted)
for r in targeted:
 p=ROOT/r['log'];pins[r['log']]=sha(p);s=p.read_text(encoding='utf8');assert re.search(r'test result: ok\. [1-9]\d* passed; 0 failed; 0 ignored;',s)
contract='docs/development/contracts/N11-14-RUST-OBSERVATION-REPAIR.md';(out/'reviewed-contract.md').write_bytes((ROOT/contract).read_bytes());pins['artifacts/engine-product/N11/rust-repair-acceptance-'+sys.argv[1]+'/reviewed-contract.md']=sha(out/'reviewed-contract.md')
pins[Path(__file__).resolve().relative_to(ROOT).as_posix()]=sha(__file__)
write_new(out/'sources.json',{'native':n,'host':h});write_new(out/'gates.json',gates)
write_new(out/'rust-preservation.json',{'before':1884,'after':1888,'fixed':fixed,'added':[{'run':k[0],'name':k[1],'status':now[k]} for k in sorted(now.keys()-prior.keys())],'ignored':220,'oldTestsAndAssertionsPreserved':True,'priorFailureBaselineRetained':True,'report':latest['report']})
write_new(out/'inputs.json',pins)
write_new(out/'acceptance.json',{'status':'PASS_THREE_RUST_FAILURES_REPAIRED','task':'N11-14','rust':{'total':1888,'passed':1668,'failed':0,'ignored':220},'originalFailuresResolved':fixed,'originalTestDeclarationsPreserved':2811,'originalAssertionsPreserved':16593,'domainGates':8,'domainCases':28,'ordinary':ordinary,'lifecycle':'PASS','headless':'PASS','newTests':4,'nativeFilesChanged':4,'nativeFilesAdded':1,'hostUnchanged':True,'qualification':'Performance/device/listening/N08/N09 NOT_PROMOTED','scope':'Current full configured Rust regression, domain gates and ordinary behavior; no all-product or performance qualification.'})
print('PASS_THREE_RUST_FAILURES_REPAIRED',out)
