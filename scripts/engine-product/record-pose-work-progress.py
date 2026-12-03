"""Record both isolated candidates and the failed ordinary window without adoption."""
from pathlib import Path
import datetime
import hashlib
import json
import os
import re
import shutil
import tempfile

root = Path.cwd()
base = root / "artifacts/engine-product/N08"
read = lambda p: json.loads(Path(p).read_text(encoding="utf-8-sig"))
hashes, memo = {}, {}


def sha(p):
    p = Path(os.path.abspath(p))
    s = p.stat()
    key = (str(p), s.st_size, s.st_mtime_ns)
    if key not in memo:
        with p.open("rb") as f:
            memo[key] = hashlib.file_digest(f, "sha256").hexdigest()
        z = p.stat()
        assert (s.st_size, s.st_mtime_ns) == (z.st_size, z.st_mtime_ns)
    return memo[key]


def bind(p, expected=None):
    p = Path(os.path.abspath(p))
    value = sha(p)
    assert expected is None or value == expected, str(p)
    hashes[str(p)] = value
    return p


def bound(p):
    r = read(bind(p))
    for key in ("hashes", "sourceHashes", "artifactHashes", "projectHashes"):
        for path, digest in r.get(key, {}).items():
            bind(path, digest)
    return r


previous_path = bind(base / "worker-native-final-verification.json")
previous = read(previous_path)
bind(previous["progress"], previous["hashes"][previous["progress"]])
for name in ("N08-OWNED-IK-HANDOFF", "N08-RETARGET-VALIDATION-WORK"):
    bound(root / "docs/development/contracts" / (name + ".json"))
ik = bound(base / "owned-ik-micro-result.json")
retarget = bound(base / "retarget-validation-micro-result.json")
assert ik["decision"] == "DO_NOT_PROMOTE"
assert retarget["decision"] == "PROCEED_TO_RUNTIME"
inventory = []
for name, count in (("owned-ik-candidate-tests-corrected.log", 67),
                    ("retarget-validation-tests.log", 66)):
    p = bind(base / name)
    content = p.read_text(encoding="utf-8-sig")
    cases = re.findall(r"^test (\S+) \.\.\.", content, re.M)
    assert len(cases) == len(set(cases)) == count
    assert f"test result: ok. {count} passed; 0 failed; 0 ignored;" in content
    inventory.append(dict(log=str(p), passed=count, failed=0, ignored=0, cases=cases))
build_dir = base / "retarget-validation-runtime-ab1icxq9"
build = bound(build_dir / "result.json")
assert build["status"] == "PASS" and not build["productionChanged"]
assert [len(r.get("cases", [])) for r in build["runs"]] == [44, 23, 0]
assert all(r["status"] == "PASS" and r["exit"] == 0 for r in build["runs"])
bound(build_dir / "inventory-correction.json")
bind(build_dir / "runs.json")  # Original metadata-count failure is preserved.
analysis = bound(base / "retarget-validation-window-analysis.json")
assert analysis["originalGateStatus"] == "FAIL"
assert len(analysis["negativeControls"]) == 7
assert analysis["failedObservedRetirement"] == dict(checked=13, alive=[])
gates = []
for name, run, expected in (
    ("retarget-validation-runtime", "Ym8pvx", "PASS"),
    ("studio-engine-profile-window", "dZVvh8", "PASS"),
    ("studio-engine-profile-window", "boN1Pv", "FAIL"),
):
    path = root / "artifacts/engine-functional/N08" / name / ("run-" + run) / "result.json"
    gate = bound(path)
    assert gate["status"] == expected and len(gate["cases"]) == 1
    assert len(gate["failures"]) == (1 if expected == "FAIL" else 0)
    assert not gate["skips"] and not gate["changedInputs"]
    gates.append(dict(path=str(path), status=expected, cases=gate["cases"]))
for build_id in ("Tjn6YB", "MEj2Jw"):
    prepared = bound(base / ("studio-engine-profile-prepared-" + build_id) / "prepared.json")
    assert prepared["profile"]["objects"] == 1198
    for name in ("studio/electron/renderer/EngineViewport.tsx",
                 "studio/electron/renderer/webgl3d-renderer.ts"):
        path = root / name
        bind(path, prepared["sourceHashes"][str(path)])
for name in ("retarget-validation-window-plan.json", "retarget-validation-windows-ready.json"):
    bound(base / name)
for pattern in ("*owned-ik*.py", "*owned-ik*.rs", "*retarget-validation*.py",
                "*retarget-validation*.rs", "*retarget-validation*.mjs"):
    for path in (root / "scripts/engine-product").glob(pattern):
        bind(path)
for pattern in ("owned-ik*.log", "retarget-validation*.log"):
    for path in base.glob(pattern):
        bind(path)
bind(__file__)

summary = (
    "按每Tick实际重复工作隔离两候选，未修改生产。IK独立owned map交接消除整图clone：原64+新3"
    "共67case通过、7680逐位比较，retarget+IK仅降5.657%未达预冻10%门槛，拒绝推进。"
    "另保留全部动态校验/错误顺序，将retarget临时成员pose map和只为校验而构建的命名矩阵map移除："
    "66case通过、7680逐位比较，retarget+IK32actor均值0.640288→0.528695ms(-17.428%)，"
    "两执行顺序均正收益。当前runtime44动画/控制器+23session全部通过，1200Tick完整状态/"
    "渲染/姿态/物理/音频/UI/save逐位一致、两session回收；600配对请求均值7.426814→7.216993ms"
    "(-2.825%)，nativeTick基本持平。随后普通1198 mixed隔离无细追踪长窗口：control完成"
    "5866提交/4200绘制，600..4200提交59.981Hz/gapP95 18.419ms，draw启动间隔P95 35.6ms"
    "（不是GPU/OS呈现），12原负控和正常13进程回收通过。候选仅1080提交/775绘制即累计欠账"
    "101.018907ms暂停，原4200窗口FAIL保留；按预冻停止规则两输入试验NOT_RUN、不采用。"
    "失败账本完整：模拟P95 5.0882/max6.7806ms；600..960约60.0008Hz，末120Tick57.5271Hz，"
    "相对60Hz多用85.9719ms，模拟mean3.4543→4.6194ms。7分析负控通过，失败exit0后13个"
    "已观察进程回收，不冒充正常整体验收。不闪烁生产源码/配置、固定Tick、100ms保护均保持；"
    "N08-02仍IMPLEMENTING/验收NOT_RUN。"
)
next_work = (
    "局部减少pose临时map已证实但不足以证明普通路径稳定60Hz；本轮两个候选均未采用，"
    "不得用局部17.428%或headless请求2.825%替代完整窗口/输入收益。先针对新失败窗口后段"
    "tick960..1080的新假设：在保持同一普通入口/全1198负载/32actor和既有配置时，以有界、"
    "按Tick关联的阶段观测区分模拟自身增长、advance/pose、响应处理和下一Tick派发/截止时间"
    "等待；用前后同窗口分段而非混合不同样本均值。当前单次模拟max6.7806ms并不能排除"
    "原生其他处理；commit gap减simulation含正常节拍空闲，不能直接称阻塞或GC。"
    "前600..960约60Hz、末120Tick57.527Hz与101.019ms累计欠账是事实，优化是否导致失败"
    "尚无因果证据，不挑选重跑覆盖此FAIL。确认主要增长项后才做新候选和普通输入对照，"
    "旧retarget缓存/旧IK候选不得无新证据复试。不改变preserveDrawingBuffer:true/"
    "desynchronized:false/RAF-only/主fence/最多2个0和4ms准备任务/固定权威Tick/100ms保护。"
    "没有新的输入P95或时间域无闪烁验收；长时/多DPI/Player、听音/管理员堆与131忽略仍未完成。"
)
out = Path(tempfile.mkdtemp(prefix="pose-work-progress-", dir=base))
result = out / "result.json"
record = dict(
    identity="n08-pose-work-progress/1",
    status="LOCAL_POSE_SAVINGS_RUNTIME_PARITY_PASS_ORDINARY_CANDIDATE_FAIL",
    createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),
    previous=str(previous_path), previousProgress=previous["progress"],
    productionChanged=False, productionAdopted=False, qualification="NOT_RUN",
    summary=summary, next=next_work, animationInventories=inventory,
    runtimeCases=dict(animationIncludingController=44, session=23),
    gates=gates, analysis=str(base / "retarget-validation-window-analysis.json"),
    inputTrials=analysis["inputTrials"],
    corrections=[
        "Original owned IK test build failed on duplicated oracle Constraint type; original log retained. Corrected test oracle shares only Constraint type and keeps original solver arithmetic.",
        "Owned IK micro receipt listed 66 cases because instrumented output interrupted one result line; corrected raw log has all 67 names and 67 passed. Original receipt retained unchanged.",
        "Runtime metadata initially expected historical 40 tests; actual current source has 44 including 4 nested controller tests. All identities verified; original metadata FAIL retained, no passed tests rerun.",
        "Initial ad-hoc capture inspection used default Windows encoding and failed; subsequent reads explicitly UTF-8. No capture was modified.",
    ],
    limitations=analysis["interpretation"] + [
        "No new production optimization, input latency improvement or temporal no-flicker acceptance claimed.",
        "The retarget micro and headless wins do not establish ordinary-window nonregression.",
    ], hashes=hashes)
result.write_text(json.dumps(record, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
plan_path = root / "docs/development/ENGINE-PLAN.json"
plan = read(plan_path)
task = next(t for m in plan["milestones"] for t in m["tasks"] if t["id"] == "N08-02")
assert task["status"] == "IMPLEMENTING"
assert all(a["status"] == "NOT_RUN" for a in task["acceptance"])
snapshots = []
for parent in ("docs/development", "public/engine-product/docs/development"):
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
print(json.dumps(dict(result=str(result), bindings=len(hashes), status=record["status"])))
