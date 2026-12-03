"""Bind measured wait boundaries and the rejected overlap experiment."""
from pathlib import Path
import datetime
import hashlib
import json
import os
import shutil
import tempfile

root=Path.cwd()
base=root/"artifacts/engine-product/N08"
read=lambda p:json.loads(Path(p).read_text(encoding="utf-8-sig"))
memo={}
hashes={}
aliases=[]
extension_snapshots=read(base/"pose-inflate-source-before-extension/snapshots.json")


def sha(p):
    p=Path(os.path.abspath(p))
    stat=p.stat()
    key=(str(p),stat.st_size,stat.st_mtime_ns)
    if key not in memo:
        with p.open("rb") as f:memo[key]=hashlib.file_digest(f,"sha256").hexdigest()
    return memo[key]


def bind(path,expected=None):
    path=Path(os.path.abspath(path))
    if expected and (not path.exists() or sha(path)!=expected):
        matches=[r for r in extension_snapshots if r["original"]==str(path) and r["sha256"]==expected]
        assert len(matches)==1,(str(path),expected)
        row=matches[0]
        assert sha(row["snapshot"])==expected
        if row not in aliases:aliases.append(row)
        hashes[row["snapshot"]]=expected
        return Path(row["snapshot"])
    value=sha(path)
    assert expected is None or value==expected
    hashes[str(path)]=value
    return path


def bound(path):
    r=read(bind(path))
    for key in ("hashes","sourceHashes","artifactHashes","projectHashes"):
        for p,h in r.get(key,{}).items():bind(p,h)
    return r


previous_path=bind(base/"pose-work-final-verification.json")
previous=read(previous_path)
bind(previous["progress"],previous["hashes"][previous["progress"]])
for name in ("N08-POSE-WAIT-BOUNDARY","N08-POSE-INFLATE-OVERLAP"):
    bound(root/"docs/development/contracts"/(name+".json"))
capture=base/"studio-engine-profile-prepared-9Mteic/capture-MfLtat"
analysis=bound(capture/"pose-boundary-analysis.json")
assert analysis["originalGateStatus"]=="FAIL" and analysis["commits"]==2437
assert analysis["drawCallbacks"]==1934 and len(analysis["negativeControls"])==6
raw=read(capture/"result.json")
assert raw["cleanupExit"]==dict(code=0,signal=None) and not raw.get("forcedCleanup")
assert raw["failedRuntime"]["hostScheduleOverload"]==dict(version="engine-host-schedule/1",initialDebtNs=100124988,tick=2437)
assert bound(base/"pose-boundary-failed-retirement.json")==dict(checked=13,alive=[])
prepared=bound(capture.parent/"prepared.json")
assert prepared["runtime"]["sha256"]=="0667537c0f69e9b3f7c07cd783b63291181b6abf9657bc270d08a13f88470962"
assert prepared["profile"]["objects"]==1198
gates=[]
for task,run,status,count in (
    ("pose-wait-boundary","icXmcY","FAIL",1),
    ("pose-inflate-overlap","jPDiDp","PASS",3),
    ("pose-inflate-lifecycle","EKWyxg","PASS",3),
):
    path=root/"artifacts/engine-functional/N08"/task/("run-"+run)/"result.json"
    r=bound(path)
    assert r["status"]==status and len(r["cases"])==count
    assert not r["changedInputs"] and not r["skips"]
    assert len(r["failures"])==(count if status=="FAIL" else 0)
    gates.append(dict(path=str(path),status=status,cases=r["cases"]))
comparison_path=bind(base/"pose-inflate-check-Qk8e4L/comparison.json")
comparison=read(comparison_path)
assert comparison["decision"]=="DO_NOT_PROMOTE" and len(comparison["rows"])==1200
assert all(v["reduction"]<0 for v in comparison["summary"].values())
extension=bound(base/"pose-inflate-extension-equivalence.json")
assert extension["status"]=="PASS_EXACT_CANDIDATE_SOURCE_UNCHANGED"
for row in extension["rows"]:bind(row["snapshot"],row["sha256"])
bind(base/"pose-inflate-source-before-extension/snapshots.json")
cleanup=bound(base/"pose-inflate-bootstrap-cleanup.json")
assert len(cleanup["observed"])==6 and not cleanup["alive"]
assert (base/"pose-boundary-lint-corrected.log").read_text(encoding="utf-8-sig").strip()==""
# These are original failed setup receipts, not passing test evidence.
for path in (
    root/"artifacts/engine-functional/N08/pose-inflate-overlap/run-Ng1vwk/result.json",
    base/"pose-boundary-capture-correction.json",
):
    bind(path)
for pattern in ("*pose-boundary*.mjs","*pose-boundary*.py","*pose-inflate*.mjs","pose-inflate-preparation.ts.inc"):
    for p in (root/"scripts/engine-product").glob(pattern):bind(p)
for pattern in ("pose-boundary*.log","pose-inflate*.log"):
    for p in base.glob(pattern):bind(p)
bind(__file__)
summary=(
    "逐Tick细分完成边界：当前生产runtime隔离普通1198/32actor窗口2437提交/1934绘制，"
    "累计欠账100.124988ms暂停，4200原门禁FAIL保留；账本及主/Worker请求全部对齐，"
    "601..2437共1837样本，主permit总mean11.5826ms、Worker9.7959ms。Worker原生响应等待"
    "6.5686ms含模拟3.4704ms，世界投影0.3343/展示投影0.8841、pose请求0.0640/"
    "envelope检查0.0527/布局0.0581/base64与请求准入0.2231/解压与独立buffer0.3213/"
    "数值准入0.3359/pin0.0506/packetAccept0.0391ms。Worker展示编码0.1543、layout/fields"
    "编码0.1909；主renderApply0.8421、completeAck0.2533ms。主publicationFlush1.1872ms"
    "已在下一RPC发出后重叠，不能按串行成本重复相加。末120样本原生响应等待7.9813ms、"
    "模拟4.0933ms，仍不能把差额直接归因浏览器。6负控、失败exit0后13进程身份回收通过。"
    "新增隔离架构候选：完整advance回执验证后启动有界异步解压，与世界/展示投影重叠，"
    "原位置消费且保留全部准入及失败优先级。1200Tick全状态/渲染/f64/音频/UI/save一致，"
    "10坏包同错、3token拒绝、3真实失败会话阻止下一Tick；600配对请求7.4287175→"
    "7.9835357ms，退化7.4686%，两顺序均退化，按预冻规则DO_NOT_PROMOTE，普通候选窗口"
    "/输入试验NOT_RUN。补充3生命周期case验证投影错误优先、关闭期间等待解压和队列拒绝、"
    "显式负零保持，5session退出。生产源码/防闪烁配置/固定Tick/100ms保护未改，N08仍"
    "IMPLEMENTING且资格NOT_RUN。"
)
next_work=(
    "完成边界已实测，不再把0.039ms packetAccept或已延迟物化当主要瓶颈；异步解压重叠"
    "虽语义通过但请求退化7.47%，不得采用/挑选重跑。主publicationFlush已与下一RPC重叠，"
    "也不能重复当必等链路。优先细分当前生产原生响应等待6.5686ms及尾段7.9813ms中模拟"
    "之外的增长；已有旧64组原生pose/encode证据只能作定位线索，不能混为本轮1837样本。"
    "若调整展示/回执边界，先区分完整动态准入与已准入不可变状态的派生计算；现有姿态/"
    "renderApply仍有错误/身份校验，禁止简单提前成功回执或放任下一权威Tick越过失败。"
    "进一步架构候选须证明队列有界、可靠UI/音频事件不丢、暂停/关闭/替换及已提交结果可记账，"
    "并明确需要保留的提交/失败边界；只有独立工作才可重叠，不预设异步一定更快。保持全1198/"
    "32actor、preserveDrawingBuffer:true/desynchronized:false/RAF-only/主fence/0和4ms最多2任务/"
    "100ms保护。普通长窗60Hz、GPU/OS整帧与输入P95均尚未通过本轮新资格验证；听音/"
    "管理员堆等既有待验收保持。"
)
classification=[
    dict(work="native simulation and complete advance identity/failure admission",decision="MUST_COMPLETE_BEFORE_NEXT_AUTHORITY_TICK"),
    dict(work="pose numeric/layout/resource/identity admission",decision="MUST_RETAIN_CURRENT_FAILURE_BOUNDARY",
         note="Deferring checks could advance beyond a pose failure; not authorized as an invisible optimization."),
    dict(work="independent bounded inflate overlapped with projection",decision="TESTED_REJECTED_SLOWER",
         comparison=str(comparison_path)),
    dict(work="immutable pose field materialization",decision="ALREADY_LAZY_NO_NEW_SAVING_CLAIM"),
    dict(work="one-slot committed publication flush",decision="ALREADY_OVERLAPS_NEXT_RPC",
         meanMs=analysis["warm"]["mainPhases"]["publicationFlush"]["mean"]),
    dict(work="presentation projection and main render apply",decision="REQUIRES_ADMISSION_DERIVATION_SPLIT_BEFORE_DEFERRAL",
         note="Contain validation, state mutation and identity checks; no safe unconditional early success."),
    dict(work="Worker presentation/field encoding",decision="POSSIBLE_FUTURE_BOUNDED_HANDOFF",
         note="Need independently owned validated snapshot, ordered reliable delivery and explicit failure accounting; not implemented."),
    dict(work="scheduler complete acknowledgment",decision="KEEP_AUTHORITY_PROTOCOL_SMALL_MEASURED_COST",
         meanMs=analysis["warm"]["mainPhases"]["completeAck"]["mean"]),
]
out=Path(tempfile.mkdtemp(prefix="tick-wait-progress-",dir=base))
result=out/"result.json"
record=dict(identity="n08-tick-wait-progress/1",status="WAIT_BOUNDARIES_MEASURED_ASYNC_OVERLAP_REJECTED",
            createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),previous=str(previous_path),
            previousProgress=previous["progress"],productionChanged=False,productionAdopted=False,qualification="NOT_RUN",
            summary=summary,next=next_work,gates=gates,classification=classification,
            failedObservedRetirement=dict(checked=13,alive=[]),ordinaryCandidateWindow="NOT_RUN_LOCAL_PERFORMANCE_REJECTED",
            inputTrials="NOT_RUN_LOCAL_PERFORMANCE_REJECTED",comparison=comparison["summary"],
            historicalSourceAliases=aliases,hashes=hashes,
            corrections=[
                "First diagnostic collector failed before launch because nested Windows evidence paths lost escaping; original log retained, normalized-path wrapper used.",
                "First bundled candidate harness had duplicate createRequire identifier; no tests ran; unique alias corrected.",
                "Next harness failed UI2 admission because bundled modules require explicit compiler backend; all three failed cases retained. Six owned diagnostic processes explicitly retired; no game Tick executed.",
                "Harness then passed with explicit installed font/Player paths and dispose-on-open-failure.",
                "Template fragment renamed .ts to .ts.inc so standalone project type checking does not parse a module fragment; all three transformed candidate source texts verified exactly equal to the measured candidate, original sources snapshotted.",
                "Lifecycle await-thenable lint fixed with Promise.resolve; all three lifecycle cases rerun and passed. Original lint/final passes retained.",
            ])
result.write_text(json.dumps(record,ensure_ascii=False,indent=2)+"\n",encoding="utf-8")
plan_path=root/"docs/development/ENGINE-PLAN.json"
plan=read(plan_path)
task=next(t for m in plan["milestones"] for t in m["tasks"] if t["id"]=="N08-02")
assert task["status"]=="IMPLEMENTING" and all(a["status"]=="NOT_RUN" for a in task["acceptance"])
snapshots=[]
for parent in ("docs/development","public/engine-product/docs/development"):
    for name in ("ENGINE-PLAN.json","ENGINE-DEVELOPMENT.md","ENGINE-CHECKLIST.md","ENGINE-BASELINE.md","ENGINE-BASELINE.json","RESET-RECORD.md"):
        p=root/parent/name
        if p.exists():
            dest=out/"before"/parent/name
            dest.parent.mkdir(parents=True,exist_ok=True)
            shutil.copyfile(p,dest)
            snapshots.append(dict(original=str(p),snapshot=str(dest),sha256=sha(dest)))
(out/"plan-snapshots.json").write_text(json.dumps(snapshots,indent=2),encoding="utf-8")
task["evidence"].append(result.relative_to(root).as_posix())
task["implementation"]["completed"].append(summary)
task["implementation"]["remaining"][0]=next_work
plan_path.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+"\n",encoding="utf-8")
print(json.dumps(dict(result=str(result),bindings=len(hashes),aliases=len(aliases),status=record["status"])))
