"""Keep the full native-window failure alongside independently valid presentation evidence."""
import datetime,hashlib,json,pathlib,shutil,tempfile
root=pathlib.Path.cwd();base=root/'artifacts/engine-product/N08';hashes={}
read=lambda p:json.loads(pathlib.Path(p).read_text(encoding='utf8'))
def sha(p):
    with pathlib.Path(p).open('rb')as f:return hashlib.file_digest(f,'sha256').hexdigest()
def bind(p):
    p=pathlib.Path(p).resolve();hashes[str(p)]=sha(p);return p
def verify(rows):
    for p,h in rows.items():assert sha(bind(p))==h,p
previous=bind(base/'current-studio-presets-progress-e9vihexa/result.json');verify(read(previous)['hashes'])
prepared=base/'player-engine-profile-TLrqId';failedpath=bind(prepared/'window/result.json');failed=read(failedpath)
assert failed['status']=='FAIL_COLLECTION_OR_VERIFICATION'and 'ledger.afterTick >= 4200'in failed['error'];verify(failed['hashes']);verify(failed['artifacts'])
reviewpath=bind(prepared/'window/partial-review.json');review=read(reviewpath);verify(review['hashes'])
assert review['status']=='PRESENTATION_COHORT_VALID_NATIVE4200_ENDPOINT_MISSING_ORIGINAL_FAILURE_RETAINED'
assert len(review['negativeControls'])==6 and len(review['shortClock']['negativeControls'])==14 and review['processRetired']
assert review['coverage']['matchedGpuPairs']==4200 and review['coverage']['measuredPresentations']==3600
assert review['missingNativeCommits']==977 and review['availableNativeWindow']['intervals']==2623
for metric in review['metrics'].values():assert metric['samples']==3600
controls=read(bind(prepared/'window/cli-controls.json'));assert len(controls)==5 and all(c['status']=='PASS'for c in controls)
outcome=read(bind(prepared/'window/outcome.json'));assert outcome['exitCode']==0 and not outcome['timedOut']
baseline=read(bind(prepared/'baseline.json'));assert baseline['preset']=='mixed'and baseline['objects']==1198 and baseline['seed']==1801
package=read(bind(baseline['package']['path']));assert package['runtime']['native']['version']=='native-player/15'and package['runtime']['native']['program']['seed']==1801
build=read(bind(prepared/'build-binding.json'));verify(build['sourceHashes']);verify(build['protectedHashes']);assert sha(bind(build['executable']))==build['executableSha256']
receipt=read(bind(baseline['sourceReceipt']));assert receipt['status']=='PASS'and not receipt['changedInputs'];verify(receipt['hashes']);verify(receipt['binaries'])
assert receipt['runs'][0]['coverage']==dict(passed=5,required=5,failedAndIgnoredZero=True)
for p in prepared.iterdir():
    if p.is_file():bind(p)
contract=bind(root/'docs/development/contracts/N08-PLAYER-ENGINE-PROFILE.json')
for row in read(contract)['sources']:assert sha(bind(root/row['path']))==row['sha256']
for p in base.glob('player-engine-mixed-*.log'):bind(p)
for name in ['prepare-player-engine-profile.mjs','collect-player-engine-profile.py','analyze-player-engine-partial.py']:bind(root/'scripts/engine-product'/name)
bind(__file__)
record=dict(identity='n08-player-engine-partial-progress/1',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),status='PLAYER_FULL_ENGINE_PRESENTATIONS_VALID_NATIVE_WINDOW_INCOMPLETE',previous=str(previous),contract=str(contract),failedCollection=str(failedpath),partialReview=str(reviewpath),metrics=review['metrics'],coverage=review['coverage'],availableNativeWindow=review['availableNativeWindow'],missingNativeCommits=review['missingNativeCommits'],cliControls=controls,negativeControls=review['negativeControls']+review['shortClock']['negativeControls'],findings=[
 'Reused currentRelease Player onlyafter1741sourcehashes andactualbinaryhash match targeted5commit-ledger-test/build receipt. Currentcompiler admits anisolated exactoriginalmixed1198object game-project10 fixture andnative-player15 runtime withseed1801. No oldruntime,installation,releasepackagingorpublication.',
 'Original4200presentation collector plusnative600..4200 requirement actuallyFAILS: window exitsnormally after56.515seconds and4200presentations,butcommitledgerendsat3223.977requirednativecommits missing. Originalfailure andstderr retained; no shorterwindow substituted forrequired3600intervals.',
 'Independent original4200identity/GPU/trace validator and6corruptioncontrols pass.5CLIcontrols pass. Actual1280x720DPI1;normalexitandPIDbirthretirementverified.3600presentation measurement:CPUaccumulatedcallbackP959.6796ms,GPUrenderpassP952.089984ms,submissioncadenceP9516.655ms. GPUquery scope doesnotcoverCPUorOSscanout; submissioncadenceisnotphysicaldisplay latency/fullframequalification.',
 'Existing14clockcorruptioncontrols validateavailablecompleteorderedledger. AvailableTick600..3223 is2623intervals averaging59.9988002commits/s; explicitlypartial. Theold120..720shortwindow review remainsdiagnosticanddoesnotoverridefailed4200endpoint.',
 'This exposescollectorendconditioncoupling,notproofthatnativeTickslostthroughput.4200presentations completebefore4200simulationTicks onthishost. Nextnativecadence collection mustendbyitsowncommittedTicktargetwhilekeepinganyGPU/presentationobservationbounded andseparate.',
 'Studio3d/2d/mixed evidence,100.8041ms restoredordinaryinputfailure,no-flicker settings,hearing/admin/device deferrals remain. N08-02IMPLEMENTING,allthreeacceptanceNOT_RUN;20/27tasksDONE.'
 ],next='Implement and verify a bounded opt-in Player native-commit collection endpoint independent of presentation count. Inspect existing profile/ledger/normal-close code; freeze CLI admission,capacity,owner/worker-close andfailure contracts beforeediting. Preserve existing --profile-frames semantics andalloriginalGPU4200checks; do not inflate GPUquerycapacity orsilentlyshorten native600..4200 window. Then collect ordinary fullengine native4200 windows forrequiredpresets/currenthardware. Keepfullframe/inputqualification andStudio3d cost work outstanding.',hashes=hashes)
out=pathlib.Path(tempfile.mkdtemp(prefix='player-engine-partial-progress-',dir=base));result=out/'result.json';result.write_bytes((json.dumps(record,ensure_ascii=False,indent=2)+'\n').encode())
planpath=root/'docs/development/ENGINE-PLAN.json';plan=read(planpath);task=next(t for m in plan['milestones']for t in m['tasks']if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING'and all(a['status']=='NOT_RUN'for a in task['acceptance']);shutil.copyfile(planpath,out/'ENGINE-PLAN.before.json');task['evidence'].append(result.relative_to(root).as_posix())
task['implementation']['completed'].append('当前Release Player 1741源码绑定及二进制未变，复用5账本测试/构建回执；当前编译器准入原始mixed1198对象/seed1801。真实4200呈现正常退出但原生仅3223Tick，缺977Tick，新增600..4200提交检查保留FAIL，不缩短验收窗口。独立复核4200呈现/GPU身份配对及6负控、5CLI检查通过；测量3600呈现CPU累计回调P95 9.6796ms、GPU渲染2.089984ms、提交间隔16.655ms，不能冒充物理显示。14时戳负控验证可用账本；600..3223的2623间隔约59.9988次/秒，仅部分证据。正常退出及PID出生身份回收通过。下一步需解耦原生提交采集结束条件与呈现计数，保持旧4200GPU上限和全部失败。')
task['implementation']['remaining'][0]=record['next'];planpath.write_bytes((json.dumps(plan,ensure_ascii=False,indent=2)+'\n').encode());print(json.dumps(dict(result=str(result),hashes=len(hashes),nativeWindowStatus='INCOMPLETE')))
