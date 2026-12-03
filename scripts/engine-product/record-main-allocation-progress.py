"""Keep the failed adoption threshold and original failures; no production edits."""
from pathlib import Path
import datetime
import hashlib
import json
import shutil
import tempfile

root = Path.cwd()
base = root/"artifacts/engine-product/N08"
read = lambda p: json.loads(Path(p).read_text(encoding="utf-8-sig"))
sha = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()
hashes, aliases = {}, []
executed = base/"shadow-finite-check-executed-before-lint.mjs"
current = root/"scripts/engine-product/check-shadow-finite-scan.mjs"
before_text, after_text = executed.read_text(encoding="utf-8"), current.read_text(encoding="utf-8")
assert before_text.replace("let original=readFileSync(spec.snapshot,'utf8'),candidate=original;",
                           "const original=readFileSync(spec.snapshot,'utf8');let candidate=original;") == after_text


def bind(p, expected=None):
    p = Path(p).resolve()
    digest = sha(p)
    if expected is not None and digest != expected:
        assert p == current and sha(executed) == expected, str(p)
        aliases.append(dict(original=str(p), expected=expected, snapshot=str(executed),
                            reason="Only never-reassigned original binding changed let to const after execution."))
        hashes[str(executed)] = expected
    hashes[str(p)] = digest
    return p


def bound(p):
    value = read(bind(p))
    for key in ("hashes", "sourceHashes", "artifactHashes", "projectHashes"):
        for name, digest in value.get(key, {}).items():
            bind(name, digest)
    return value


def gate(p):
    g = bound(p)
    assert g["status"] == "PASS" and len(g["cases"]) == 1
    assert not g["failures"] and not g["skips"] and not g["changedInputs"]
    return g


prior_path = bind(base/"main-reentry-final-verification.json")
prior = read(prior_path)
bind(prior["progress"], prior["hashes"][prior["progress"]])
contract = bound(root/"docs/development/contracts/N08-MAIN-ALLOCATION-WINDOW.json")
folder = base/"studio-engine-profile-prepared-0ewUVG/capture-ngZqxz"
raw = bound(folder/"result.json")
allocation_gate = gate(root/"artifacts/engine-functional/N08/main-allocation-window/run-cdLBSt/result.json")
allocation = bound(folder/"main-allocation-analysis.json")
assert raw["status"] == "PASS" and raw["progress"]["frames"] == 4200 and len(raw["negativeControls"]) == 12
assert raw["retirement"] == dict(checked=13, alive=[])
assert allocation["callbacks"] == 197 and len(allocation["controls"]) == 8
assert allocation["samples"] == 17784 and not allocation["missingSamples"]
assert allocation["sampling"]["includeObjectsCollectedByMajorGC"] and allocation["sampling"]["includeObjectsCollectedByMinorGC"]
spec = bound(root/"docs/development/contracts/N08-SHADOW-FINITE-SCAN.json")
bind(spec["source"], spec["sourceSha256"])
bind(spec["snapshot"], spec["sourceSha256"])
local_gate = gate(root/"artifacts/engine-functional/N08/shadow-finite-scan/run-JRapYg/result.json")
local = local_gate["cases"][0]["details"]
assert local["decision"] == "REJECT_LOCAL_BENEFIT_NOT_ESTABLISHED"
assert local["timeReduction"] >= .10 and local["allocationReduction"] < .30
assert len(local["branches"]) == 14 and local["depthCases"] == 24 and local["comparedPixels"] == 393216
assert local["finiteCases"] == 128 and local["dispatchCases"] == 7 and local["disposal"]["owned"] == 0
assert len(local["timing"]) == 21
assert all(r["residentBuffers"] == 0 and r["residentGpuBytes"] == 0 for r in local["disposal"]["reports"])
for name in ("main-allocation-window-capture.log", "main-allocation-analysis.log",
             "shadow-finite-scan-check.log", "main-allocation-targeted-lint.log"):
    bind(base/name)
assert not (base/"main-allocation-targeted-lint.log").read_text(encoding="utf-8").strip()
bind(__file__)
summary = ("确认主绘制finish错误检查位于合成发布前，下一帧fence不能直接替代；既有合并/实例finite扫描失败保持。"
           "当前未变普通mixed构建完成4200回调/5275原生提交、12负控和13进程正常回收。预热615回调后独立JS累计"
           "分配采样到812回调，197回调/4054.1ms，64KiB采样包含已回收对象，无强制GC、CPU采样或新GPU查询；"
           "17784样本/707节点，树估计1,171,257,416B、样本估计1,172,202,100B分别保留，零缺节点，8负控通过。"
           "阴影matrix.some约38.8MB，实例pool两组some共约84.0MB、selectedAnimationActors约52.5MB；"
           "均是累计估计/栈归属，不是驻留、精确字节或特定GC因果。仅隔离阴影16lane Float32扫描候选，"
           "保留普通/子类/custom/proxy方法分派与所有逐lane准入，不重试被拒实例扫描。原14GPU分支、24深度差分"
           "/393216字段、128数值案例/7自定义及全部GL对象回收通过。21交替对完整1152caster阴影阶段中位"
           "0.508333→0.400000ms降21.31%；分配83,382,924→59,482,232B仅降28.66%，未达预先30%门槛，"
           "明确拒绝，未进入普通候选输入试验、未重跑/降低标准。首次分析命令错误receipt路径ENOENT、首次lint"
           "prefer-const保留；只修工具引用/声明，正确原样本分析及定向lint通过。当前生产和防闪烁/调度/GL检查不变，"
           "N08全部资格仍NOT_RUN。")
next_work = ("不重复阴影finite候选（完整CPU改善21.31%、分配28.66%未达冻结30%）或此前被拒的实例finite扫描，"
             "不删除GL错误边界。利用当前分配树和上轮CPU栈，检查selectedAnimationActors的每帧actor/parts/revision"
             "构造（约52.5MB本窗口）是否有可证明不变的语义内容；先验证真实普通输入下变化率及现有"
             "StudioAnimationControlCache命中/失效语义，再设计有界、保留所有准入及动态distance/tick的复用候选。"
             "已有资源key循环小于0.3ms和被拒静态整批/视锥复用不能凭这次分配计数原样重试。不要把两独立CPU/分配"
             "窗口作逐帧配对或累计采样当GC来源证明。保留当前preserveDrawingBuffer=true/desynchronized=false、"
             "RAF-only、主fence、0/4ms最多2任务、全负载与校验。普通输入、多DPI/Player/长时资格、131忽略、"
             "听音及Windows管理员堆暂缓仍未完成；本轮没有新普通输入延迟。")
out = Path(tempfile.mkdtemp(prefix="main-allocation-progress-", dir=base))
result = out/"result.json"
record = dict(identity="n08-main-allocation-progress/1", status="ALLOCATION_MEASURED_SHADOW_SCAN_REJECTED",
              createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),
              prior=str(prior_path), priorProgress=prior["progress"], qualification="NOT_RUN",
              productionChanged=False, productionAdopted=False, summary=summary, next=next_work,
              allocation=str(folder/"main-allocation-analysis.json"),
              allocationGate="artifacts/engine-functional/N08/main-allocation-window/run-cdLBSt/result.json",
              trialGate="artifacts/engine-functional/N08/shadow-finite-scan/run-JRapYg/result.json",
              trial={k:local[k] for k in ("decision", "timeReduction", "allocationReduction", "originalMedianMs",
                                        "candidateMedianMs", "originalAllocationBytes", "candidateAllocationBytes",
                                        "depthCases", "finiteCases", "dispatchCases", "disposal")},
              sourceAliases=aliases, normalRetirement=raw["retirement"],
              failuresPreserved=["Initial analyzer invocation used nonexistent run-junk receipt and failed ENOENT before analysis; corrected to observed run-cdLBSt, same capture.",
                                 "Initial lint prefer-const on original binding; executed checker snapshot retained and only let/const corrected; no test/timing rerun.",
                                 "Local allocation reduction 28.66% failed the preregistered 30% adoption threshold despite CPU improvement."],
              limitations=["Diagnostic allocation window, not retained heap/native heap or ordinary performance qualification.",
                           "Candidate rejected; no ordinary candidate lifecycle/input/temporal-flicker qualification claimed.",
                           "Prior failures, ignored cases and device deferrals remain authoritative."], hashes=hashes)
result.write_text(json.dumps(record, ensure_ascii=False, indent=2)+"\n", encoding="utf-8")
plan_path = root/"docs/development/ENGINE-PLAN.json"
plan = read(plan_path)
task = next(t for m in plan["milestones"] for t in m["tasks"] if t["id"] == "N08-02")
assert task["status"] == "IMPLEMENTING" and all(a["status"] == "NOT_RUN" for a in task["acceptance"])
snapshots = []
for parent in ("docs/development", "public/docs/development"):
    for name in ("ENGINE-PLAN.json", "ENGINE-DEVELOPMENT.md", "ENGINE-CHECKLIST.md", "ENGINE-BASELINE.md",
                 "ENGINE-BASELINE.json", "RESET-RECORD.md"):
        path = root/parent/name
        if path.exists():
            dest = out/"before"/parent/name
            dest.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(path, dest)
            snapshots.append(dict(original=str(path), snapshot=str(dest), sha256=sha(dest)))
(out/"plan-snapshots.json").write_text(json.dumps(snapshots, indent=2), encoding="utf-8")
task["evidence"].append(result.relative_to(root).as_posix())
task["implementation"]["completed"].append(summary)
task["implementation"]["remaining"][0] = next_work
plan_path.write_text(json.dumps(plan, ensure_ascii=False, indent=2)+"\n", encoding="utf-8")
print(json.dumps(dict(result=str(result), bindings=len(hashes), productionChanged=False,
                      decision=local["decision"], qualification="NOT_RUN")))
