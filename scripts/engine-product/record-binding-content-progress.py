"""Keep local benefit, ordinary warmup failure and missing qualification distinct."""
from pathlib import Path
import datetime
import hashlib
import json
import shutil
import tempfile

root = Path.cwd()
base = root / "artifacts/engine-product/N08"
read = lambda p: json.loads(Path(p).read_text(encoding="utf-8-sig"))
hashes, memo = {}, {}


def sha(p):
    p = Path(p).resolve()
    stat = p.stat()
    key = (str(p), stat.st_size, stat.st_mtime_ns)
    if key not in memo:
        with p.open("rb") as f:
            memo[key] = hashlib.file_digest(f, "sha256").hexdigest()
        after = p.stat()
        assert (stat.st_size, stat.st_mtime_ns) == (after.st_size, after.st_mtime_ns)
    return memo[key]


def bind(p, expected=None):
    p = Path(p).resolve()
    digest = sha(p)
    if expected is not None:
        assert digest == expected, str(p)
    hashes[str(p)] = digest
    return p


def bound(p):
    value = read(bind(p))
    for key in ("hashes", "sourceHashes", "artifactHashes", "projectHashes"):
        for name, digest in value.get(key, {}).items():
            bind(name, digest)
    return value


def gate(name, run, count, status="PASS"):
    path = root / "artifacts/engine-functional/N08" / name / run / "result.json"
    value = bound(path)
    assert value["identity"] == "engine-product-development/1"
    assert value["status"] == status and len(value["cases"]) == count
    assert not value["skips"] and not value["changedInputs"]
    assert all(c["status"] == status for c in value["cases"])
    assert len(value["failures"]) == (0 if status == "PASS" else count)
    return dict(path=str(path), status=status, cases=value["cases"])


prior_path = bind(base / "main-allocation-final-verification.json")
prior = read(prior_path)
bind(prior["progress"], prior["hashes"][prior["progress"]])
spec = bound(root / "docs/development/contracts/N08-ANIMATION-BINDING-CONTENT.json")
for row in spec["sources"]:
    bind(row["path"], row["sha256"])
    bind(row["snapshot"], row["sha256"])
bound(root / "docs/development/contracts/N08-BINDING-CONTENT-INPUT.json")
census = bound(spec["census"])
local = bound(base / "binding-content-check-Gpfrq4/analysis.json")
bind(local["candidate"], local["candidateSha256"])
assert local["decision"] == "ELIGIBLE_FOR_ORDINARY_TRIAL"
assert local["reduction"] >= .10 and local["nativeWork"]["contentReused"] == 1924
assert local["nativeWork"]["parsed"] == 256 and local["nativeWork"]["entries"] == 128
assert local["nativeWork"]["retainedBytesEstimate"] <= 4 * 1024 * 1024
checks = [
    gate("animation-binding-churn", "run-vujTVd", 1),
    gate("binding-content-native", "run-b4ypth", 1),
    gate("binding-content-admission", "run-QC0tVG", 4),
    gate("binding-content-electron", "run-twydj3", 1),
]
types = bound(base / "block128-types-eNtb3s/result.json")
assert types["status"] == "PASS" and not types["diagnostics"]
bound(base / "binding-content-types-manifest.json")
integration = bound(base / "binding-content-built-source-parity.json")
assert integration["status"] == "PASS" and len(integration["rows"]) == 2
for row in integration["rows"]:
    bind(row["method"], row["methodSha256"])
    assert row["exactTransformedSource"]
    for item in row["emittedBundleHits"]:
        bind(item["path"], item["sha256"])

setup_gate = gate("binding-content-input-control", "run-8T7HZu", 1, "FAIL")
setup = bound(base / "input-capture-page-prepared-aYULDx/capture-VyJ9Wd/result.json")
assert not setup.get("inputs") and "n08-input-composed-marker/2" in setup["error"]
control_gate = gate("binding-content-input-control", "run-ewFFLE", 1)
control_folder = base / "input-capture-page-prepared-2jFY7L/capture-5z8Wiv"
control = bound(control_folder / "result.json")
validation = bound(control_folder / "current-queue-input-validation.json")
assert control["status"] == "PASS" and len(control["inputs"]) == 120
assert control["retirement"] == dict(checked=13, alive=[])
assert control["exit"] == dict(code=0, signal=None)
assert control["webglContext"]["preserveDrawingBuffer"]
assert control["webglContext"]["desynchronized"] is False
assert len(validation["negativeControls"]) == 5 and validation["budget"] == "PASS"
assert abs(validation["upperBoundMs"]["p95"] - 80.1859) < .000001
candidate_gate = gate("binding-content-input-candidate", "run-eD26No", 1, "FAIL")
candidate_folder = base / "input-capture-page-prepared-MoIErq/capture-1tm9FZ"
failed = bound(candidate_folder / "result.json")
assert failed["status"] == "FAIL" and not failed["inputs"]
assert "INPUT_WARMUP_OVERLOADED" in failed["error"]
assert failed["warmupRuntime"] == dict(tick=202, status="paused")
overload = failed["failedRuntime"]["hostScheduleOverload"]
assert overload == dict(version="engine-host-schedule/1", initialDebtNs=124713033, tick=202)
assert failed["cleanupExit"] == dict(code=0, signal=None) and not failed.get("forcedCleanup")
ledger = bound(candidate_folder / "ledger.json")["report"]
assert ledger["afterTick"] == 202 and ledger["status"] == "COMPLETE" and ledger["omitted"] == 0
clock = ledger["completionClock"]
assert clock["status"] == "COMPLETE" and clock["omitted"] == 0 and len(clock["commits"]) == 202
gaps = [dict(tick=b["tick"], gapMs=(int(b["completedAtNs"]) - int(a["completedAtNs"])) / 1e6)
        for a, b in zip(clock["commits"], clock["commits"][1:]) if b["tick"] > 2]
largest = max(gaps, key=lambda r: r["gapMs"])
assert largest == dict(tick=196, gapMs=51.3877)
retirement = bound(base / "binding-content-failed-process-census.json")
assert not retirement["alive"]
for name in ("studio-engine-profile-prepared-sSA3Gj", "studio-engine-profile-prepared-O7eFMB",
             "input-composed-marker-prepared-3K6LfK", "input-composed-marker-prepared-iNA96n",
             "input-capture-page-prepared-2jFY7L", "input-capture-page-prepared-MoIErq"):
    bound(base / name / "prepared.json")
for p in base.glob("binding-content-*.log"):
    if not any(s in p.name for s in ("record", "planning", "sync", "verification")):
        bind(p)
assert not (base / "binding-content-targeted-oxlint.log").read_text(encoding="utf-8-sig").strip()
bind(__file__)

summary = (
    "本轮先排除已拒actor revision身份缓存/标量序列化，未重试。当前Native137发布/4384actor差分发现"
    "2180绑定identity miss中1924完整内容相同、128状态变化、128首次出现。冻结后仅隔离"
    "StudioAnimationControlCache内容复用候选；私有不可变输入逐字段/own-key/Object.is完整比较，"
    "共享4MiB/4096行预算、索引随行回收，generic/非法/原型toJSON/JSON.stringify钩子保留原路径。"
    "原始差分1、候选Native1、准入4、实际Electron1案例全部通过，256必要解析保留，1924重复解析消除。"
    "21交替对完整actor阶段中位0.200365→0.146168ms降27.05%，累计分配估计降24.54%；"
    "仅该阶段局部收益，非端到端或特定GC因果。真实tsconfig候选检查/定向lint通过。"
    "普通构建确认单文件精确变换及实际bundle集成；首个测试因漏接像素标记在输入前失败，补齐原有"
    "fixture链后对照120输入P9580.1859ms、1326提交、5负控、13进程正常回收。候选在预热tick202"
    "以124.713033ms初始调度欠账暂停，0输入，完整202提交记录保留；不构成有效候选延迟比较。"
    "其预热期间执行过构建产物文件核验，存在并发观察干扰，不能把暂停归因于候选。候选不合入，"
    "第二候选/尾对照/新增普通生命周期NOT_RUN且不重试挑样；cleanup正常0退出、路径进程普查为空，"
    "失败轮缺完整13进程谱系验收。生产源码/保留画布/非desync/RAF/主fence/0和4ms最多2任务不变，"
    "N08全部资格保持NOT_RUN。"
)
next_work = (
    "先定位当前普通运行偶发宿主调度欠账，而非继续用局部微基准收益宣称输入改善：检查现有"
    "host-schedule overload和完成时钟的真实语义，冻结有界诊断，将Native执行时长、宿主唤醒/请求等待、"
    "浏览器主线程/GC观察分开；构建、文件核验、lint及统计全部在计时窗口外。此次失败只证明预热"
    "tick202欠账124.713033ms、连续提交最大间隔51.3877ms@196，不证明GC或缓存候选因果。"
    "保留内容复用候选LOCAL_PASS_ORDINARY_WARMUP_FAILED未采用，不重跑同候选挑选有利样本；"
    "不得重复已拒actor revision/标量序列化/阴影finite/实例finite/一RAF过渡方案。"
    "依当前分配树/CPU诊断定位新的主要等待点，纯program样本仍未完全归因；不同窗口不可逐帧配对。"
    "保持防闪烁、完整校验、固定Tick和过载保护。Player/多DPI/长时资格、131忽略、听音及管理员堆暂缓"
    "继续显式未完成，不把本轮对照80.19ms当全资格或物理延迟。"
)
out = Path(tempfile.mkdtemp(prefix="binding-content-progress-", dir=base))
result = out / "result.json"
record = dict(
    identity="n08-binding-content-progress/1",
    status="LOCAL_BENEFIT_ORDINARY_WARMUP_FAILED_NOT_ADOPTED",
    createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),
    prior=str(prior_path), priorProgress=prior["progress"], qualification="NOT_RUN",
    productionChanged=False, productionAdopted=False, summary=summary, next=next_work,
    local=local, checks=checks, types=str(base / "block128-types-eNtb3s/result.json"),
    setupFailure=setup_gate, control=control_gate, candidateFailure=candidate_gate,
    input=dict(controlP95Ms=validation["upperBoundMs"]["p95"], candidateSamples=0,
               candidateP95Ms=None, candidateTwo="NOT_RUN_EARLY_STOP",
               controlTwo="NOT_RUN_EARLY_STOP", ordinaryLifecycle="NOT_RUN_EARLY_STOP"),
    overload=overload, continuousCommitLargestGap=largest,
    controlRetirement=control["retirement"], failedCleanup=failed["cleanupExit"],
    failedProcessCensus=retirement,
    failuresPreserved=[
        "Missing composed-marker fixture setup failed before input; corrected using original marker helper, no timing result discarded.",
        "Initial source-map source-content equality assumption failed: transform has no generated map, so original sources remain. Actual transform exact-source assertion, edit reconstruction and emitted bundle markers independently verified.",
        "Ordinary candidate warmup paused at tick202; no valid120 sample set or causal cache regression claim. Concurrent build-output file audit is an observer confound.",
        "Read of guessed analyze-current-queue-input.mjs failed ENOENT; discovered and ran existing validate-current-queue-input.py on original control data.",
        "Initial ESLint invocation failed because this repository uses Oxlint; preserved log, then ran the existing local Oxlint executable successfully without changing source or rerunning timings.",
    ],
    limitations=[
        "Local actor-stage allocation estimate is cumulative, not resident heap or exact cause of GC.",
        "Failed warmup happened before full process ownership census; path census and cleanup exit do not establish normal13-process lifecycle acceptance.",
        "No new temporal no-flicker, Player, multi-DPI or sustained performance qualification.",
    ], hashes=hashes,
)
result.write_text(json.dumps(record, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
plan_path = root / "docs/development/ENGINE-PLAN.json"
plan = read(plan_path)
task = next(t for m in plan["milestones"] for t in m["tasks"] if t["id"] == "N08-02")
assert task["status"] == "IMPLEMENTING" and all(a["status"] == "NOT_RUN" for a in task["acceptance"])
snapshots = []
for parent in ("docs/development", "public/docs/development"):
    for name in ("ENGINE-PLAN.json", "ENGINE-DEVELOPMENT.md", "ENGINE-CHECKLIST.md",
                 "ENGINE-BASELINE.md", "ENGINE-BASELINE.json", "RESET-RECORD.md"):
        path = root / parent / name
        if path.exists():
            dest = out / "before" / parent / name
            dest.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(path, dest)
            snapshots.append(dict(original=str(path), snapshot=str(dest), sha256=sha(dest)))
(out / "plan-snapshots.json").write_text(json.dumps(snapshots, indent=2), encoding="utf-8")
task["evidence"].append(result.relative_to(root).as_posix())
task["implementation"]["completed"].append(summary)
task["implementation"]["remaining"][0] = next_work
plan_path.write_text(json.dumps(plan, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
print(json.dumps(dict(result=str(result), bindings=len(hashes), productionChanged=False,
                      status=record["status"], qualification="NOT_RUN")))
