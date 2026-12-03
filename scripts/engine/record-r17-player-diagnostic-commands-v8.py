"""Verify target delivery and narrowly readmit four tool-description changes."""
import copy, hashlib, json, re, tempfile
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
BASE=ROOT/'artifacts/engine-functional/r17-player-diagnostic-commands-v8'
bindings={};exceptions=[]
def read(p):return json.loads((ROOT/p).read_text(encoding='utf-8-sig'))
def bind(p,expected=None):
    p=(ROOT/p).resolve();key=str(p)
    if key not in bindings:
        with p.open('rb') as f:bindings[key]=hashlib.file_digest(f,'sha256').hexdigest()
    assert expected is None or bindings[key]==expected,str(p)
    return bindings[key]
def many(rows):
    for p,h in rows:bind(p,h)
admission=read(BASE/'tool-description-admission/record.json')
before=ROOT/BASE/'tool-description-admission/before.ts';current=ROOT/'studio/server/engine-mcp-server.ts'
bind(before,admission['beforeSha256']);bind(current,admission['afterSha256'])
text=before.read_bytes().decode('utf-8')
assert len(admission['replacements'])==4
for pair in admission['replacements']:
    assert text.count(pair['old'])==1;text=text.replace(pair['old'],pair['new'])
assert text.encode()==current.read_bytes(),'non-description source change'
def applicable(p,h,label):
    p=(ROOT/p).resolve()
    if p==current and h==admission['beforeSha256']:
        bind(before,h);exceptions.append({'evidence':label,'source':str(p),'recorded':h,'current':admission['afterSha256'],'scope':'FOUR_DESCRIPTION_STRINGS_ONLY_BEHAVIOR_REUSED_DISCOVERY_CHECKED_SEPARATELY'})
    else:bind(p,h)

e=read(BASE/'executions.json');bind(BASE/'executions.json');gates={}
counts={'baseline':4,'current':4,'packaged':2,'workbench':2,'gui':1,'host':6,'oldCommands':4,'oldControl':6,'oldRenderer':5,'oldGpu':6,'sprites':4,'controllerHost':6,'guard':4,'discoveryBaseline':2,'discovery':2}
for name,count in counts.items():
    path=ROOT/e[name]['path'];gate=read(path);bind(path);gates[name]=gate;failed=name in ['baseline','discoveryBaseline']
    assert gate['status']==('FAIL' if failed else 'PASS') and len(gate['cases'])==count
    assert gate['changedInputs']==gate['skips']==[]
    if not failed:assert not gate['failures'] and all(c['status']=='PASS' for c in gate['cases'])
    for p,h in gate['hashes'].items():
        if failed:bind(path.parent/gate['sourceSnapshots'][p],h)
        else:applicable(p,h,name)
    many(gate.get('artifactHashes',{}).items())
def raw(gate):return read(next(p for p in gate['artifactHashes'] if p.endswith('observations.json')))
for row in raw(gates['baseline']):assert row['status']=='FAIL' and row['start']['error']['code']=='PLAYER_DIAGNOSTIC_ARGUMENT'
assert [c['id'] for c in gates['baseline']['cases']]==[c['id'] for c in gates['current']['cases']]

native=read(e['native']['path']);bind(e['native']['path']);many(native['hashes'].items());many(native['artifacts'].items())
assert native['status']=='PASS' and len(native['cases'])==2
native_by_id={c['id']:c for c in native['cases']}
native_checks=read(e['nativeChecks']['path']);bind(e['nativeChecks']['path']);many(native_checks['hashes'].items());many(native_checks['artifacts'].items())
assert native_checks['status']=='PASS' and [c['passed'] for c in native_checks['cases']]==[2,13,6]
for case in native_checks['cases']:
    assert case['exitCode']==0 and f"test result: ok. {case['passed']} passed; 0 failed; 0 ignored;" in Path(case['log']).read_text()
native_record=read(e['nativeRecord']['path']);bind(e['nativeRecord']['path'])
assert native_record['nativeTests']==21 and len(native_record['testExecutables'])==1
for executable in native_record['testExecutables']:bind(executable,native_record['hashes'][str(Path(executable).resolve())])

def targets(report,row):
    start=row['start']['value'];s=report['sample'];d=s['data']
    assert report['version']=='native-player-diagnostic-session/8' and report['sessionId']==start['sessionId'] and report['projectRevision']==start['projectRevision']
    assert report['scope']=='post-submission-resource-and-persistent-target-payload' and report['qualification']=='NOT_EVALUATED'
    assert s['protocol']=='native-player-control/7' and s['owner']==start['playerOwner'] and s['status']=='RENDERER_OBSERVED'
    assert d['format']=='native-player-renderer-resources/3' and d['qualification']=='NOT_EVALUATED'
    assert d['frame']>0 and d['deviceGeneration']>0 and d['sourceTick']<=d['tick']
    assert d['frameTargets']==native_by_id[row['id']]['rendererSnapshots'][0]['frameTargets']
    for t in d['frameTargets']:assert t['payloadBytes']==t['width']*t['height']*t['layers']*t['samples']*t['bytesPerTexel']
    assert d['frameTargetPayloadBytes']==sum(t['payloadBytes'] for t in d['frameTargets'])
    assert d['ownedResourcePayloadBytes']==d['staticAssetPayloadBytes']+sum(d['dynamicPayloadBytes'].values())
    assert d['observedResourceAndTargetPayloadBytes']==d['ownedResourcePayloadBytes']+d['frameTargetPayloadBytes']
    assert d['dynamicPayloadBytes']['spriteInstances']==40*(d['spriteWork']['bufferAllocations']-d['spriteWork']['bufferReleases'])
    assert 'frame-targets' not in d['unaccountedCategories'] and 'surface-swapchain-and-compositor' in d['unaccountedCategories']
    assert 'not physical VRAM' in d['frameTargetScope'] and len(json.dumps(report,ensure_ascii=False,separators=(',',':')).encode())<=1048576
    for record in d['records']:
        for source in record['sources']:bind(Path(row['root'])/source['path'],source['sha256'])
def stopped(stop,start):
    assert stop['sessionId']==start['sessionId'] and stop['playerOwner']==start['playerOwner']
    assert stop['state']=='CLOSED' and stop['graceful'] and not stop['forced'] and stop['exitCode']==0 and not stop['disposalFallback']
    assert stop['errorCode'] in [None,'PLAYER_CONTROL_CONTROLLER_UNAVAILABLE']
    assert all(stop['closeWitness'][k] is True for k in ['teardownComplete','workerReleased','audioReleased','rendererReleased','windowReleased'])
rows=[];requests=0;wire_count=0;sessions=set();owners=set()
for name in ['current','packaged']:
    for row in raw(gates[name]):
        rows.append(row);assert row['status']=='PASS';requests+=len(row['requests']);targets(row['renderer']['value'],row)
        for sk,rk,ck in [('start','read','stop'),('restart','newRead','finalStop')]:
            start=row[sk]['value'];assert start['state']=='RUNNING' and start['version']=='native-player-diagnostic-session/8'
            assert start['diagnosticState']=='attached' and start['closeWitness'] is None
            sessions.add(start['sessionId']);owners.add(start['playerOwner']);stopped(row[ck]['value'],start)
            assert row[rk]['value']['sample']['protocol']=='native-player-control/7'
        assert row['staleRenderer']['error']['code']=='PLAYER_DIAGNOSTIC_SESSION_STALE'
        if row['entry']!='human-service':
            lines=(Path(row['root'])/'.aigame/local/diagnostic-wire.jsonl').read_text().splitlines();assert len(lines)==len(row['requests']);wire_count+=len(lines)
            for line,call in zip(lines,row['requests']):
                reply=json.loads(line);assert reply['result']['structuredContent']==call.get('error',call.get('value'))
                assert bool(reply['result'].get('isError'))==('error' in call) and len(line.encode())+1<=3153920
assert len(rows)==6 and len(sessions)==len(owners)==12
for row in raw(gates['oldCommands']):
    assert row['status']=='PASS';d=row['renderer']['value']['sample']['data']
    assert row['start']['value']['version']=='native-player-diagnostic-session/7' and d['format']=='native-player-renderer-resources/2' and 'frameTargets' not in d

def journey(row):
    assert row['status']=='PASS' and row['sourceUnchanged'] and row['projectCloseRetired']
    assert row['before']['runtime']==row['afterNavigation']['runtime']==row['afterDiagnostic']['runtime']
    assert row['started']['version']=='native-player-diagnostic-session/8' and row['stopped']['graceful'] and not row['stopped']['forced']
    assert row['stopped']['exitCode']==0 and row['stopped']['closeWitness']['teardownComplete']
    assert row['disposeStarted']['sessionId']!=row['started']['sessionId'] and row['ownedProcess']['ParentProcessId']==row['mainPid']
    assert row['reopened']['state']=='IDLE' and row['reopened']['sessionId'] is None
    assert row['geometry']['scroll']<=row['geometry']['client']+1 and row['applicationExit']['code']==0 and not row['cleanup']
    assert [r['role'] for r in row['targets']]==['multisample-color','multisample-depth','shadow-depth']
    assert all(s in row['targetText'] for s in ['持久帧目标','资源与帧目标合计','不代表阴影已绘制'])
    assert row['opened']['title']==row['rendererPaths'][0]
wb=raw(gates['workbench']);assert len(wb)==2
for row in wb:journey(row)
gui=raw(gates['gui']);assert gui['status']=='PASS' and len(gui['cases'])==34 and all(c['status']=='PASS' for c in gui['cases'])
old_ids=re.findall(r"cases.push\(\{id:'([^']+)'",(ROOT/'scripts/engine/r17-player-controller-gpu-gui-controls-main.mjs').read_text())
assert len(old_ids)==28 and [c['id'] for c in gui['cases'] if c['id'] in old_ids]==old_ids
geometry=next(c['targetGeometry'] for c in gui['cases'] if c['id']=='frame-target-metadata-260px-at-150');assert geometry=={'scroll':235,'client':235,'rows':3}
assert len(gates['host']['cases'][1]['details']['negativeCases'])==43
assert gates['host']['cases'][3]['details']=={'dataBytes':524288,'frameBytes':540672,'oneByteOverRejected':True}
assert gates['host']['cases'][4]['details']=={'limit':3153920,'oneByteOverRejected':True}

for name in ['prepared','discoveryPrepared']:
    path=e[name]['path'];prepared=read(path);bind(path);assert not prepared['installed'] and not prepared['activeClientReplaced']
    for p,h in prepared['sources'].items():applicable(p,h,name)
    for field in ['copied','hashes']:many(prepared[field].items())
assert [c['details']['descriptions'] for c in gates['discovery']['cases']][0]==gates['discovery']['cases'][1]['details']['descriptions']
for c in gates['discovery']['cases']:assert c['details']['playerTools']==8

failure_snapshots=read(BASE/'initial-host-check-failures/record.json');failure_map={str((ROOT/r['path']).resolve()):r for r in failure_snapshots['files']}
failed_host=read(ROOT/e['failedHost']['path']);bind(e['failedHost']['path']);assert failed_host['status']=='FAIL' and len(failed_host['failures'])==1
for p,h in failed_host['hashes'].items():
    saved=failure_map.get(str((ROOT/p).resolve()))
    if saved:bind(saved['snapshot'],h)
    else:applicable(p,h,'failedHost')
failed_gui_path=ROOT/e['failedGui']['path'];failed_gui=read(failed_gui_path);bind(failed_gui_path)
assert failed_gui['status']=='FAIL' and '"scroll":240,"client":235' in failed_gui['cases'][0]['error']
for p,h in failed_gui['hashes'].items():bind(failed_gui_path.parent/failed_gui['sourceSnapshots'][p],h)
many(failed_gui['artifactHashes'].items())
for path in (BASE/'initial-host-check-failures').iterdir():bind(path)
for path in (BASE/'tool-description-admission').iterdir():bind(path)
static=read(BASE/'static-verification.json');bind(BASE/'static-verification.json');assert static['status']=='PASS' and not static['changedInputs']
for p,h in static['hashes'].items():applicable(p,h,'static')
for c in static['checks']:assert c['exitCode']==0;bind(c['log'],c['sha256'])
preserved=read(BASE/'assertion-preservation.json');bind(BASE/'assertion-preservation.json');assert preserved['status']=='PASS';many(preserved['hashes'].items())
for p in e['visualReview']:bind(p)
controls=[];example=rows[0]
for name,mutate in [('owner',lambda r:r['sample'].update(owner='session:other')),('role',lambda r:r['sample']['data']['frameTargets'][0].update(role='shadow-depth')),('bytes',lambda r:r['sample']['data']['frameTargets'][0].update(payloadBytes=0)),('sum',lambda r:r['sample']['data'].update(observedResourceAndTargetPayloadBytes=0)),('exclusion',lambda r:r['sample']['data']['unaccountedCategories'].append('frame-targets')),('qualification',lambda r:r['sample']['data'].update(qualification='PASS'))]:
    value=copy.deepcopy(example['renderer']['value']);mutate(value)
    try:targets(value,example)
    except AssertionError:controls.append(name)
    else:raise AssertionError(name)
for name,mutate in [('forced-close',lambda r:r['stopped'].update(forced=True)),('unretired-child',lambda r:r.update(projectCloseRetired=False))]:
    value=copy.deepcopy(wb[0]);mutate(value)
    try:journey(value)
    except AssertionError:controls.append(name)
    else:raise AssertionError(name)
protected={'lib/roadmap.ts':'328db984ecd387281d00a7bc67c1ac61ab249c22df2dbbc2f111f1be552aad9e','docs/design/ENGINE-FUNCTIONAL-PLAN.json':'e0c5b07fae2c5dbe08a896b5996303077847919bf235e5fc299e107152cac8bd','docs/design/ENGINE-ACCEPTANCE-POLICY-v2.json':'17235509eff96614c912684c8725bfc89ac75b45ba06132bd52a8b8ae0fe4669','docs/testing/R16-MEMORY-ACCEPTANCE-AMENDMENT.json':'36808b6572cf7e908f9880e329fa0ce9cbd4cff53028d4b78e333b5c4f662b65'}
many(protected.items());bind(__file__)
result=dict(identity='r17-player-diagnostic-commands-record/8',status='SCOPED_FRAME_TARGET_HOST_AND_WORKBENCH_DELIVERY_IMPLEMENTED',
    originalCases=['P88-02-C1','P88-02-C3','P88-02-C4'],sourceHumanMcpJourneys=4,packagedMcpJourneys=2,ownedStarts=12,gracefulStops=12,
    commandRequests=requests,mcpWireReplies=wire_count,fullWorkbenchJourneys=2,controlledGuiCases=34,hostNegativeCases=43,hostCases=6,
    retainedOriginalAssertions=preserved['rows'],nativeTestsReused=21,dependencyCases=4,toolDiscoveryCases=2,bindings=bindings,
    corruptionControls=controls,sourceApplicability=exceptions,
    preservedFailures=['Four initial session8 start rejections.','Two TypeScript narrowing errors and one test-only missing trailing-LF boundary failure.','Five-pixel target-detail overflow in the original260px/150% check.','Two actual tools/list old-version description failures.','Description patch initially converted already-CRLF text a second time; byte-equality assertion failed. Exact before/after retained, source restored through byte write; intermediate prepared-DI5kIC excluded.'],
    limitations=['Logical persistent texture payload, not physical VRAM or complete GPU allocation/time. No budget or qualification promotion.',
        'Four final MCP descriptions changed after functional journeys: exact bounded byte replacement verified; source and newly built discovery separately pass. Original built functional journey evidence retains its tested behavior scope.',
        'Controlled IPC geometry at150% content zoom is not actual physical DPI/input qualification. Full Workbench native lifetime evidence is separate.',
        'Memory calibration, complete GPU frame association, other resources/observer costs and round qualification remain open. Formal33/48 and second physical audio deferment unchanged.'],
    qualification='NOT_RUN',formalAdmission=False,formalProgress='33/48')
path=Path(tempfile.mkdtemp(prefix='record-',dir=BASE))/'record.json';path.write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(json.dumps({'path':str(path),'sha256':hashlib.sha256(path.read_bytes()).hexdigest(),'bindings':len(bindings),'commands':requests,'wireReplies':wire_count,'controls':len(controls)}))
