"""Bind unchanged-source ordinary 3D/2D windows alongside the mixed baseline."""
import collections,datetime,hashlib,json,pathlib,shutil,tempfile
root=pathlib.Path.cwd();base=root/'artifacts/engine-product/N08';hashes={}
read=lambda p:json.loads(pathlib.Path(p).read_text(encoding='utf8'))
def sha(p):
    with pathlib.Path(p).open('rb')as f:return hashlib.file_digest(f,'sha256').hexdigest()
def bind(p):
    p=pathlib.Path(p).resolve();hashes[str(p)]=sha(p);return p
def verify(rows):
    for name,h in rows.items():assert sha(bind(name))==h,name
previous=bind(base/'certificate-direct-unpack-progress-2b_mcj45/result.json');verify(read(previous)['hashes'])
contract=bind(root/'docs/development/contracts/N08-CURRENT-STUDIO-PRESETS.json');spec=read(contract)
for row in spec['sources']:assert sha(bind(root/row['path']))==row['sha256']
cases=[]
for preset,run,folder,objects,animated,controller in [
 ('mixed','run-kIWrFE','studio-engine-profile-prepared-p4wTFq/capture-UG0n98',1198,128,True),
 ('3d','run-dIDVJu','studio-engine-profile-prepared-52owJO/capture-7p2BRw',1196,128,True),
 ('2d','run-Rh2GEQ','studio-engine-profile-prepared-qeANx6/capture-qqvJku',1191,0,False)]:
    gatepath=bind(root/'artifacts/engine-functional/N08/studio-engine-profile-window'/run/'result.json');g=read(gatepath)
    assert g['status']=='PASS'and len(g['cases'])==1 and g['cases'][0]['status']=='PASS'
    assert not g['failures']and not g['skips']and not g['changedInputs'];verify(g['hashes']);verify(g['artifactHashes'])
    rawpath=bind(base/folder/'result.json');r=read(rawpath);m=r['measurement'];d=g['cases'][0]['details']
    assert r['status']=='PASS'and r['sourcePreserved']and r['exit']==dict(code=0,signal=None)and r['retirement']==dict(checked=13,alive=[])
    assert m['profile']['preset']==preset and m['profile']['objects']==objects and m['profile']['installedManifest']=='game-project/10'
    assert m['profile']['warmup']==600 and m['profile']['measured']==3600 and m['profile']['total']==4200
    assert m['commits']>=4200 and m['drawCallbacks']==4200 and m['commitWindow']['intervals']==3600 and m['drawWindow']['samples']==3600
    assert len(m['segments'])==6 and all(s['intervals']==600 for s in m['segments'])
    assert len(r['negativeControls'])==12 and d['negativeControls']==r['negativeControls']
    assert r['pause']['afterHold']==dict(tick=r['pause']['tick'],status='paused')
    assert r['audioClosed']['liveCursors']==0 and r['audioClosed']['starts']==r['audioClosed']['stops']
    payload=r['initial']['renderSnapshot']['payload'];visible=[v for v in payload['drawables']if v['visible']]
    assert sum(bool(v.get('animation'))for v in visible)==animated and bool(payload.get('controller'))==controller
    screenshot=bind(rawpath.parent/'workbench.png')
    cases.append(dict(preset=preset,gate=str(gatepath),raw=str(rawpath),measurement=m,pause=r['pause'],visibleSpaces=dict(collections.Counter(v['space']for v in visible)),animatedDrawables=animated,controllerPresent=controller,negativeControls=r['negativeControls'],retirement=r['retirement'],screenshot=str(screenshot),visualInspection='3d grid and animated meshes with Studio chrome visible;2d color sprites and HUD visible. No loading/error overlay in inspected completed3d/2d screenshots.'if preset!='mixed'else'Existing mixed evidence retained; not re-inspected this turn.'))
for p in base.glob('current-studio-*.log'):bind(p)
bind(__file__)
report=dict(identity='n08-current-studio-presets-progress/1',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),status='CURRENT_3D_AND_2D_ORDINARY_WINDOWS_MEASURED_NO_FULL_QUALIFICATION',previous=str(previous),contract=str(contract),cases=cases,findings=[
 'Current unchanged production source now has one full ordinary Studio window for each originalmixed/3d/2dpreset. New3d and2d runs preserve1196/1191 sceneobjects andoriginalscripts/resources;600warmup+3600measuredcallback window,completeindependentnativeledger,12corruptioncontrols,actual720pDPI1,ordinarypausehold,audioclosure and13ownedprocessretirement pass. Mixed is prior exact-source capture,not a newly repeated sample.',
 '3d:5394commits,4200callbacks,native60.0000897/s;six600intervalsegments59.9956..60.0054/s;simulationP954.9756ms,CPUcallbackP959.2ms,startcadenceP9534.1ms.2d:4261commits,4200callbacks,native59.9991179/s;sixsegments59.9930..60.0029/s;simulationP951.4192ms,CPUcallbackP955.5ms,startcadenceP9517.2ms. No new acceptance tolerance invented around60Hz.',
 'Actual initialrender payload:3d1152visible3d objects,128animateddrawables andcontroller;2d1152visible2d objects,zero3danimationandnocontroller. Originalfixture wasnot modified tocreate thisdifference. Theseare distinct workloads,notcontrolledproof ofoneGPUbottleneck. Both sharecurrentnative60Hz; excesspresentation spacing remainsmostpronounced on3d/mixed.',
 '3d ordinarypause commandroundtrip188.1504ms is onecontrolsample,notP95input-to-visible. Nativecommit gaps,drawcallbackCPU andcallbackspacing areseparateboundaries. NoGPU/UIraster/compositor/physicalscanout qualification inferred;17.2ms2d spacingalsoexceeds16.7ms numericalframe target andcannot bemarkedpassed.',
 '3d/2d completed screenshots inspected. Still images establish rendered contentonly,notabsenceofintermittentflicker; userconfirmedno-flicker settingsremainunchanged. InitialUTF8fixtureinventoryread failedbecausePythondefaultedtoGBK; explicitUTF8correctedbeforecapture,noassertion/budgetchange.',
 'Requiredthree repetitions,otherhosts/appropriateDPI,fullframe,inputandlongtermcoverage remain. NoN08acceptance advanced:20/27tasksDONE,N08-02IMPLEMENTING,allthreeacceptanceNOT_RUN. No installation,publication,oractiveclientreplacement.'
 ],next='Extend native60Hz evidence to ordinary Player on the original full engine profiles using its existing boundedcommit ledger and4200presentation collector, preserving actualCPU/GPU/present boundaries and currentbinary/source/packageadmission. ExistingPlayercommitclock evidence coversUI/audio shortwindows,notthese fullenginepresets. Reuse verifiedcurrentRelease onlyafterhashvalidation; do not run testsagainsthistoricalbinaries. KeepStudio3d/mixed presentation and100.8041ms restoredordinaryinput failures active; one2d/3d/mixedwindowdoesnot closeN08qualification. Resume distinct3dresource/admission cost work fromcurrentphase evidence,notrejectedmicrovariants.',hashes=hashes)
out=pathlib.Path(tempfile.mkdtemp(prefix='current-studio-presets-progress-',dir=base));result=out/'result.json';result.write_bytes((json.dumps(report,ensure_ascii=False,indent=2)+'\n').encode())
planpath=root/'docs/development/ENGINE-PLAN.json';plan=read(planpath);task=next(t for m in plan['milestones']for t in m['tasks']if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING'and all(a['status']=='NOT_RUN'for a in task['acceptance']);shutil.copyfile(planpath,out/'ENGINE-PLAN.before.json');task['evidence'].append(result.relative_to(root).as_posix())
task['implementation']['completed'].append('当前生产无改动补齐Studio原始3d/2d各一轮600预热+3600测量：3d 5394提交/4200回调，原生60.0000897次/秒、CPU回调P95 9.2ms、启动间隔34.1ms；2d 4261提交/4200回调，原生59.9991179次/秒、CPU回调5.5ms、间隔17.2ms。各六段原生提交约60，各12负控/普通暂停保持/音频关闭/13进程回收通过，完成截图已查看。实际3d含1152可见3d与128动画部件；2d为1152可见2d且无3d控制器，原始夹具未删减。保留3d单次暂停188.1504ms，不当输入P95；一轮各预设与此前mixed不满足三轮/全宿主/完整帧资格，三项验收仍NOT_RUN。')
task['implementation']['remaining'][0]=report['next'];planpath.write_bytes((json.dumps(plan,ensure_ascii=False,indent=2)+'\n').encode());print(json.dumps(dict(result=str(result),hashes=len(hashes),presets=len(cases))))
