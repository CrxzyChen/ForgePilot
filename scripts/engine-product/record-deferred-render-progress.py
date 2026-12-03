"""Bind the bounded postcommit render boundary, including every failed attempt."""
from pathlib import Path
import datetime
import hashlib
import json
import os
import re
import shutil
import tempfile

root=Path.cwd()
base=root/"artifacts/engine-product/N08"
read=lambda p:json.loads(Path(p).read_text(encoding="utf-8-sig"))
hashes={}
memo={}
aliases=read(root/"docs/development/contracts/N08-DEFERRED-HOST-RENDER.json")["sources"]
aliases=[dict(original=r["path"],snapshot=r["snapshot"],sha256=r["sha256"])for r in aliases]

def sha(path):
    path=Path(os.path.abspath(path))
    stat=path.stat()
    key=(str(path),stat.st_size,stat.st_mtime_ns)
    if key not in memo:
        with path.open("rb")as f:memo[key]=hashlib.file_digest(f,"sha256").hexdigest()
    return memo[key]

def bind(path,expected=None):
    path=Path(os.path.abspath(path))
    if expected and sha(path)!=expected:
        matches=[r for r in aliases if r["original"]==str(path) and r["sha256"]==expected]
        assert len(matches)==1,(str(path),expected)
        path=Path(matches[0]["snapshot"])
    actual=sha(path)
    assert expected is None or actual==expected,(str(path),expected,actual)
    hashes[str(path)]=actual
    return path

def bound(path):
    data=read(bind(path))
    for field in ("hashes","sourceHashes","artifactHashes","projectHashes"):
        for p,h in data.get(field,{}).items():bind(p,h)
    return data

def log_result(name):
    log=bind(base/(name+".log"))
    lines=log.read_text(encoding="utf-8-sig").splitlines()
    matched=[re.search(r"; ([A-Z]:.*)$",line)for line in lines]
    paths=[m[1] for m in matched if m]
    assert len(paths)==1,name
    path=Path(paths[0])/"result.json"
    data=bound(path)
    assert not data["skips"] and not data["changedInputs"]
    return dict(path=str(path),status=data["status"],cases=data["cases"],failures=data["failures"])

# Recover the exact initial harness that reached the unsupported checkpoint
# after the 1200-Tick comparison. Its FAIL remains a FAIL.
old_gate=read(root/"artifacts/engine-functional/N08/deferred-host-render/run-TSihk8/result.json")
test=root/"scripts/engine-product/check-deferred-host-render.mjs"
old=test.read_text(encoding="utf-8")
old=old.replace("import {PlayerSaveStore} from '../../studio/runtime-host/player-save-store.ts';\n","")
old=old.replace(" persistence:{root:join(out,'saves'),gameId:'fixture:deferred-render'},\n","")
before="""   await sessions[0].host.savePersistent('baseline');await sessions[1].host.savePersistent('candidate');
   const store=new PlayerSaveStore(options.persistence.root,options.persistence.gameId);
   assert.equal(store.read('baseline').dataVersion,3);assert.deepEqual(store.read('baseline'),store.read('candidate'));
   files.push(join(out,'saves/baseline.json'),join(out,'saves/candidate.json'));"""
assert old.count(before)==1
old=old.replace(before,"   assert.deepEqual(normalize(await sessions[0].host.checkpoint()),normalize(await sessions[1].host.checkpoint()));")
old_path=base/"deferred-render-baseline/initial-checkpoint-harness.mjs"
old_path.write_bytes(old.encode("utf-8"))
expected=old_gate["hashes"]["scripts/engine-product/check-deferred-host-render.mjs"] if "scripts/engine-product/check-deferred-host-render.mjs"in old_gate["hashes"] else old_gate["hashes"][str(test)]
assert sha(old_path)==expected
aliases.append(dict(original=str(test),snapshot=str(old_path),sha256=expected))

previous_path=bind(base/"tick-wait-final-verification.json")
previous=read(previous_path)
bind(previous["progress"],previous["hashes"][previous["progress"]])
contract=bound(root/"docs/development/contracts/N08-DEFERRED-HOST-RENDER.json")
bound(root/"docs/development/contracts/N08-DEFERRED-RENDER-INPUT.json")
gates={name:log_result("deferred-render-"+name)for name in [
    "check","check-corrected","lifecycle","retirement","control-window","candidate-window",
    "repeat-window","control-input","control-input-corrected","control-input-ready","candidate-input"]}
assert [gates[n]["status"]for n in ["check","control-window","repeat-window","control-input","control-input-corrected"]]==["FAIL"]*5
for name,count in [("check-corrected",5),("lifecycle",4),("retirement",2),("candidate-window",1),
                   ("control-input-ready",1),("candidate-input",1)]:
    assert gates[name]["status"]=="PASS" and len(gates[name]["cases"])==count,name
raw={}
for name in ["control-window","candidate-window","repeat-window","control-input","control-input-corrected",
             "control-input-ready","candidate-input"]:
    lines=(base/("deferred-render-"+name+".log")).read_text(encoding="utf-8-sig").splitlines()
    result=json.loads(next(line for line in reversed(lines)if line.startswith('{"raw":')))
    raw[name]=read(bind(result["raw"]))
    if raw[name]["status"]=="PASS":
        assert raw[name]["retirement"]==dict(checked=13,alive=[])
    else:
        assert raw[name].get("cleanupExit")==dict(code=0,signal=None)
        assert not raw[name].get("forcedCleanup")
assert bound(base/"deferred-render-control-retirement.json")==dict(checked=13,alive=[])
assert bound(base/"deferred-render-repeat-retirement.json")==dict(checked=13,alive=[])
for name in ["candidate-window"]:
    assert len(raw[name]["negativeControls"])==12 and raw[name]["measurement"]["drawCallbacks"]==4200
control_input=raw["control-input-ready"]["measurement"]["input"]
candidate_input=raw["candidate-input"]["measurement"]["input"]
assert control_input["samples"]==candidate_input["samples"]==120
assert candidate_input["p95UpperBoundMs"]<=100
assert candidate_input["p95UpperBoundMs"]-control_input["p95UpperBoundMs"]<=5
for name in ["control-input-ready","candidate-input"]:
    assert raw[name]["webglContext"]["preserveDrawingBuffer"] is True
    assert raw[name]["webglContext"]["desynchronized"] is False
original=read(base/"studio-engine-profile-prepared-tIrgTV/prepared.json")
candidate=read(base/"studio-engine-profile-prepared-gRN920/prepared.json")
changed=[p for p,h in original["sourceHashes"].items()
         if p in candidate["sourceHashes"] and candidate["sourceHashes"][p]!=h]
assert set(changed)=={r["original"]for r in aliases if r["original"].endswith(
    ("native-session-host.ts","runtime-control-service.ts"))},changed
assert candidate["runtime"]["sha256"]==original["runtime"]["sha256"]=="0667537c0f69e9b3f7c07cd783b63291181b6abf9657bc270d08a13f88470962"
paired=gates["check-corrected"]["cases"][1]["details"]["summary"]
assert paired["meanReceiptMs"][1]<paired["meanReceiptMs"][0]
for name in ["control","candidate"]:
    for suffix in ["build","input-prepare","pixel-prepare"]:
        bind(base/f"deferred-render-{name}-{suffix}.log")
for p in (root/"scripts/engine-product").glob("*deferred*render*.mjs"):bind(p)
for p in (root/"scripts/engine-product").glob("*deferred*render*.py"):bind(p)
for name in ["deferred-render-cut.ts","native-session-host.ts"]:bind(root/"studio/runtime-host"/name)
bind(root/"studio/workspace/runtime-control-service.ts")
for name in ["deferred-render-types.log","deferred-render-lint.log","deferred-render-lint-corrected.log",
             "deferred-render-retirement-lint.log","deferred-render-record.log"]:
    bind(base/name)
assert not (base/"deferred-render-lint-corrected.log").read_text(encoding="utf-8-sig").strip()
assert not (base/"deferred-render-retirement-lint.log").read_text(encoding="utf-8-sig").strip()
assert (base/"deferred-render-types.log").read_text(encoding="utf-8-sig").strip().endswith("> tsc --noEmit")

repeat_tail=bound(base/"studio-engine-profile-prepared-gRN920/capture-fjurVi/tail-analysis.json")
assert raw["repeat-window"]["failedRuntime"]["hostScheduleOverload"]==dict(
    version="engine-host-schedule/1",initialDebtNs=102369843,tick=3172)
measurements={"candidate-window":raw["candidate-window"]["measurement"],"repeat-window":dict(
    gateStatus="FAIL",commits=3172,drawCallbacks=2525,debtNs=102369843,
    tail120=repeat_tail["last120"],qualification="NOT_RUN")}
summary=(
    "采用单槽延后主线程画面转换：普通连续、单Tick、无输入、非持久化advanceSummary在Worker完成"
    "原有权威/世界/姿态准入后返回，主线程保留身份检查与UI/音频准入，render apply在下一RPC发出"
    "后的既有发布阶段完成。明确改变的是提交后的主线程呈现失败边界：错误阻止后续推进，最多"
    "已有一条原生请求在途，须保留其真实回执/账本，不把未知结果伪称未提交。旧快照绑定自身cut，"
    "只物化一次；兜底、暂停/单步/输入优先、失败、关闭/重启/Worker复用均有验证。真实Worker"
    f"1200Tick全画面/f64/UI/音频/完整存档一致，600样本回执mean {paired['meanReceiptMs'][0]:.4f}"
    f"→{paired['meanReceiptMs'][1]:.4f}ms；必等阶段render apply1200→0。5+4+2病例通过。"
    "原配置普通长窗4546提交/3178绘制、100.214185ms欠账FAIL保留，13进程身份回收。候选首轮"
    "5386提交/4200绘制完成、12负控及13正常回收，测量段提交平均60.0000054Hz、间隔P95"
    "18.4956ms、绘制起始间隔P9533.3ms；候选复测3172提交/2525绘制、102.369843ms欠账"
    "FAIL，13进程身份回收，稳定60Hz未通过。末120Tick原生模拟墙钟mean5.3090ms、提交"
    "间隔mean17.3603ms；此前2701..3000平均模拟约2.927ms，增长原因尚不能区分计算和"
    "OS调度。保留已证明的必等阶段缩短，不把复测失败改为通过。120输入两侧均完整采集，P95上界"
    f"{control_input['p95UpperBoundMs']:.4f}→{candidate_input['p95UpperBoundMs']:.4f}ms，均低于100ms。"
    "用户确认本轮候选没有整窗闪烁；原preserveDrawingBuffer/desynchronized/RAF/fence/两任务"
    "配置未改。初始checkpoint测试失败及两次输入夹具启动失败均保留，未削减样本或挑选重跑。"
    "跨进程次数/Worker投影/原生姿态处理仍未消除，N08-02保持IMPLEMENTING、全部验收NOT_RUN。"
)
remaining=(
    "主线程render apply已从无输入连续Tick回执必等阶段移到有界发布；不要再重复声明这一项"
    "可节省。保留单槽所有权、完整Worker准入和已在途提交的失败记账，手动/输入/持久化立即"
    "处理。下一步针对Worker/native等待链的实际所有者减少重复转换和跨进程往返，先证明"
    "输入目标Tick、暂停/保存/替换、过载/取消、可靠事件和失败边界；不要仅移走校验。"
    "候选首轮60Hz均值不能覆盖复测3172Tick过载失败；优先区分尾段原生模拟墙钟从约2.93"
    "升到5.31ms背后的计算、线程CPU与OS调度等待，再缩短其调用链。每个间隔≤16.67ms及"
    "浏览器/GPU/OS稳定60FPS均未证明。保持已验收不闪烁配置、全1198/32actor、100ms保护，"
    "N06听音及N08管理员堆等待验收继续保留。"
)
out=Path(tempfile.mkdtemp(prefix="deferred-render-progress-",dir=base))
result=out/"result.json"
record=dict(identity="n08-deferred-render-progress/1",status="RETAINED_CRITICAL_PATH_REDUCTION_60HZ_UNQUALIFIED",
            createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),previous=str(previous_path),
            previousProgress=previous["progress"],productionChanged=True,productionAdopted=True,
            qualification="NOT_RUN",summary=summary,next=remaining,paired=paired,windows=measurements,
            input=dict(control=control_input,candidate=candidate_input),
            visualAcceptance=dict(source="explicit user reply to candidate-window question",answer="没有闪烁",scope="This observed test round; renderer configuration unchanged"),
            ordinarySourceChanges=changed,runtimeSha256=candidate["runtime"]["sha256"],
            gates=gates,historicalSourceAliases=aliases,hashes=hashes,
            retentionRationale="Ordinary integration, complete semantics, lifecycle, critical-path work removal, one full ordinary window and input non-regression are verified. The follow-up long-window gate FAILED; the existing overload baseline remains unresolved. Retention is not stability acceptance, and no performance threshold/assertion was relaxed or failing window retried.",
            limitations=["No process/IPC count reduction in this change.",
                         "Worker projection, authoritative pose validation, native request and clock remain on the required chain.",
                         "No physical input/OS scanout or stable60FPS qualification.",
                         "Failed baseline capture is not normal full-window retirement acceptance."])
result.write_text(json.dumps(record,ensure_ascii=False,indent=2),encoding="utf-8")
plan_path=root/"docs/development/ENGINE-PLAN.json"
plan=read(plan_path)
task=next(t for m in plan["milestones"]for t in m["tasks"]if t["id"]=="N08-02")
assert task["status"]=="IMPLEMENTING" and all(a["status"]=="NOT_RUN"for a in task["acceptance"])
snapshots=[]
for parent in ("docs/development","public/engine-product/docs/development"):
    for name in ("ENGINE-PLAN.json","ENGINE-DEVELOPMENT.md","ENGINE-CHECKLIST.md","ENGINE-BASELINE.md","ENGINE-BASELINE.json","RESET-RECORD.md"):
        p=root/parent/name
        if p.exists():
            dest=out/"before"/parent/name;dest.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(p,dest)
            snapshots.append(dict(original=str(p),snapshot=str(dest),sha256=sha(dest)))
(out/"plan-snapshots.json").write_text(json.dumps(snapshots,indent=2),encoding="utf-8")
task["evidence"].append(result.relative_to(root).as_posix())
task["implementation"]["completed"].append(summary)
task["implementation"]["remaining"][0]=remaining
plan_path.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+"\n",encoding="utf-8")
print(json.dumps(dict(result=str(result),bindings=len(hashes),status=record["status"])))
