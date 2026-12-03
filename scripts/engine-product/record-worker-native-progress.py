"""Preserve both failed windows and narrower attribution, without adopting an optimization."""
from pathlib import Path
import datetime
import hashlib
import json
import os
import shutil
import tempfile

root=Path.cwd();base=root/"artifacts/engine-product/N08"
read=lambda p:json.loads(Path(p).read_text(encoding="utf-8-sig"))
hashes={};memo={}
def sha(p):
    p=Path(os.path.abspath(p));s=p.stat();key=(str(p),s.st_size,s.st_mtime_ns)
    if key not in memo:
        with p.open("rb") as f:memo[key]=hashlib.file_digest(f,"sha256").hexdigest()
        z=p.stat();assert(s.st_size,s.st_mtime_ns)==(z.st_size,z.st_mtime_ns)
    return memo[key]
def bind(p,h=None):
    p=Path(os.path.abspath(p));v=sha(p)
    if h is not None:assert v==h,str(p)
    hashes[str(p)]=v
    return p
def bound(p):
    r=read(bind(p))
    for key in ("hashes","sourceHashes","artifactHashes","projectHashes"):
        for p,h in r.get(key,{}).items():bind(p,h)
    return r

previous_path=bind(base/"host-wait-final-verification.json");previous=read(previous_path)
bind(previous["progress"],previous["hashes"][previous["progress"]])
observer_path=root/"artifacts/engine-functional/N08/worker-wait-observer/run-o8UWzc/result.json"
observer=bound(observer_path)
assert observer["status"]=="PASS" and len(observer["cases"])==3
assert all(c["status"]=="PASS" for c in observer["cases"])
assert not observer["failures"] and not observer["changedInputs"] and not observer["skips"]
for name in ("N08-WORKER-REPLY-PHASES","N08-WORKER-OVERLOAD-ANALYSIS","N08-WORKER-NATIVE-COST","N08-WORKER-NATIVE-ANALYSIS"):
    bound(root/"docs/development/contracts"/(name+".json"))
captures=[]
for label,build,capture,run,ticks,frames,analysis_name,controls in [
    ("worker-reply-phases","Wkm7to","EcVJjj","qLC01n",4294,3476,"worker-overload-analysis",11),
    ("worker-native-cost","JMeFyT","31mO1x","6CTKLv",5418,3642,"worker-native-cost-analysis",9),
]:
    directory=base/("studio-engine-profile-prepared-"+build)/("capture-"+capture)
    gpath=root/"artifacts/engine-functional/N08"/label/("run-"+run)/"result.json"
    gate=bound(gpath);assert gate["status"]=="FAIL" and len(gate["cases"])==len(gate["failures"])==1
    assert not gate["changedInputs"] and not gate["skips"]
    raw=bound(directory/"result.json");analysis=bound(directory/(analysis_name+".json"))
    prepared=bound(directory.parent/"prepared.json");ledger=bound(directory/"ledger.json")["report"]
    assert raw["status"]=="FAIL" and raw["progress"]["frames"]==frames and raw["progress"]["nativeTick"]==ticks
    assert raw["cleanupExit"]==dict(code=0,signal=None) and not raw.get("forcedCleanup")
    assert ledger["status"]=="COMPLETE" and ledger["afterTick"]==ticks and not ledger["omitted"]
    assert len(analysis["negativeControls"])==controls and analysis["originalGateStatus"]=="FAIL"
    assert analysis["failedObservedRetirement"]==dict(checked=13,alive=[])
    assert prepared["profile"]["objects"]==1198
    for name in ("studio/electron/renderer/EngineViewport.tsx","studio/electron/renderer/webgl3d-renderer.ts"):
        p=root/name;bind(p,prepared["sourceHashes"][str(p)])
    captures.append(dict(gate=str(gpath),raw=str(directory/"result.json"),analysis=str(directory/(analysis_name+".json")),
                         originalStatus="FAIL",commits=ticks,drawCallbacks=frames,requiredCallbacks=4200,
                         negativeControls=analysis["negativeControls"],failedObservedRetirement=analysis["failedObservedRetirement"],
                         warm=analysis["warm"],nativeSummary=analysis.get("nativeSummary")))
for prefix in ("worker-reply","worker-native"):
    integration=bound(base/(prefix+"-build-integration.json"));assert integration["status"]=="PASS"
    bind(integration["method"],integration["methodSha256"])
    for item in integration["files"]:bind(item["path"],item["sha256"])
for pattern in ("*worker*phases*.mjs","*worker*phases*.py","*worker*overload*.py","*worker-native*.mjs","*worker-native*.py","*worker-wait*.mjs"):
    for p in (root/"scripts/engine-product").glob(pattern):bind(p)
for pattern in ("worker-reply-*.log","worker-native-*.log","worker-overload-*.log","worker-wait-observer.log"):
    for p in base.glob(pattern):
        if not any(x in p.name for x in ("record","sync","planning","verify")):bind(p)
bind(__file__)
summary=(
    "进一步拆主进程回执前等待：隔离普通mixed1198，Worker24阶段预分配数组/独立GC，按请求ID/Tick/"
    "session与主进程及提交账本精确join。首轮4294提交/3476绘制回调，tick4294累计欠账100.074869ms"
    "暂停，原4200窗口FAIL保留；4293调度请求完整、3600warm段：往返10.969ms，原生写入至完整响应"
    "7.222ms，其中模拟4.033ms/差额3.189ms；UTF8约0.039ms、JSON解析0.181ms，Worker GC"
    "重叠mean0.127ms，presentationProjection0.906/controllerAccept1.146ms。11分析负控通过。"
    "另冻结原生现有64compound/frame追踪，不替代失败：第二轮5418提交/3642回调，累计欠账"
    "102.535661ms再次暂停，原完整窗口FAIL。5417调度请求完整，原生601..664的64组按Tick/"
    "原生sequence配对并核对Worker响应字节/账本模拟耗时：响应5.867ms，模拟2.931，advance/"
    "pose扣除模拟1.896，姿态编码0.454，其他handler0.050，响应编码0.159，pipe flush0.079，"
    "剩余0.299ms。此64组与3600warm不能混用均值。9原生配对负控通过。两轮均无trace/GC"
    "溢出且失败清理exit0，各13个已观察进程按PID/birth回收；并非正常全门禁生命周期通过。"
    "观察器3case通过，生产源码/不闪烁配置/100ms保护未改，无候选采用，N08验收仍NOT_RUN。"
)
next_work=(
    "当前主段是原生模拟及advance/pose而非WorkerJSON解析：同64请求响应5.867ms中模拟2.931、"
    "advance/pose额外1.896、姿态编码0.454；只有0.299ms仍含请求解析/原生调度/追踪stderr/"
    "传输/Worker唤醒，不能说纯浏览器或驱动。先定位1.896ms内当前实际重复工作及两轮末端"
    "累计欠账前的耗时增长；参考既有controller分段的具体行为，但旧retarget缓存普通输入已拒绝，"
    "不得仅凭此占比重试旧候选。WorkercontrollerAccept1.146及presentationProjection0.906也"
    "是明确边界，需要更细证据才可改。renderer(program)/浏览器任务是另一线程的未归因问题，"
    "不能用这两轮Node GC结果排除。两次完整4200回调诊断FAIL继续保留，不能以3600Tickwarm"
    "局部或64native分析冒充整体验收；后续只针对新假设测量，不重跑挑选成功。"
    "生产优化需证明正确性/生命周期及普通输入对照收益；保持preserved/desyncfalse/RAF-only/"
    "主fence/最多2个0和4ms准备任务、全负载/准入/固定Tick/100ms保护。"
    "未测输入新P95、长时/多DPI/Player、听音/管理员堆与131忽略仍未完成。"
)
out=Path(tempfile.mkdtemp(prefix="worker-native-progress-",dir=base));result=out/"result.json"
record=dict(identity="n08-worker-native-progress/1",status="WORKER_PARSE_GC_AND_NATIVE_COST_SEPARATED_BOTH_FULL_WINDOWS_FAILED",
            createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),previous=str(previous_path),
            previousProgress=previous["progress"],productionChanged=False,productionAdopted=False,qualification="NOT_RUN",
            summary=summary,next=next_work,observerGate=str(observer_path),captures=captures,
            corrections=[
                "Native capture bootstrap initially failed before launch because nested generated Windows path lost escapes; original log retained, corrected structured string generation.",
                "Preparatory oozinO build never launched; final build increased Worker GC buffer2048->4096 before timing based on prior1943 events.",
                "Initial integration assertion looked for spawn marker in Worker bundle; verified main spawn chunk and Worker observer separately before launch.",
                "Analyzer initial ledger sequence assumption failed; ledger contains Tick and simulation only. Native compound/frame sequence checked internally; Worker/ledger joined by exactTick/session/bytes.",
                "Response byte count includes newline on both endpoints; validated exact equality, no changed protocol.",
            ],limitations=[
                "No new production optimization or input-latency reduction claimed.",
                "Node Worker/main GC does not classify renderer browser tasks or V8 pre-handler deserialization.",
                "Both full diagnostic captures failed; diagnostic overhead may contribute, no uninstrumented overload root cause proven.",
                "Static or absent screenshots do not establish temporal no-flicker acceptance; production presenter sources remain unchanged.",
            ],hashes=hashes)
result.write_text(json.dumps(record,ensure_ascii=False,indent=2)+"\n",encoding="utf-8")
plan_path=root/"docs/development/ENGINE-PLAN.json";plan=read(plan_path)
task=next(t for m in plan["milestones"] for t in m["tasks"] if t["id"]=="N08-02")
assert task["status"]=="IMPLEMENTING" and all(a["status"]=="NOT_RUN" for a in task["acceptance"])
snapshots=[]
for parent in ("docs/development","public/engine-product/docs/development"):
    for name in ("ENGINE-PLAN.json","ENGINE-DEVELOPMENT.md","ENGINE-CHECKLIST.md","ENGINE-BASELINE.md","ENGINE-BASELINE.json","RESET-RECORD.md"):
        path=root/parent/name
        if path.exists():
            dest=out/"before"/parent/name;dest.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(path,dest)
            snapshots.append(dict(original=str(path),snapshot=str(dest),sha256=sha(dest)))
(out/"plan-snapshots.json").write_text(json.dumps(snapshots,indent=2),encoding="utf-8")
task["evidence"].append(result.relative_to(root).as_posix())
task["implementation"]["completed"].append(summary);task["implementation"]["remaining"][0]=next_work
plan_path.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+"\n",encoding="utf-8")
print(json.dumps(dict(result=str(result),bindings=len(hashes),status=record["status"])))
