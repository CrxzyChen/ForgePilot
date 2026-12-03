"""Seal passive attribution and the finite-scan trial, including its ordinary rejection."""
from pathlib import Path
import shutil

exec(compile(Path("scripts/engine-product/record-screenshot-observer-control.py").read_text(
    encoding="utf-8").split("previous=base/")[0], "record-screenshot-observer-control.py", "exec"))

previous = base / "preparation-details-final-verification.json"
prior = read(bind(previous))
old = read(bind(prior["progress"], prior["hashes"][prior["progress"]]))
production = old["productionSources"]
for path, digest in production.items():
    bind(path, digest)
failed_window = old["previousFailedWindow"]
assert read(bind(failed_window["gate"]))["status"] == "FAIL"
folder = base / "studio-engine-profile-prepared-HKqI0U/capture-eYkMMC"
gpath = root / "artifacts/engine-functional/N08/deformation-submit-details/run-f4RPjv/result.json"
gate(gpath)
raw = bound(folder / "result.json")
analysis = bound(folder / "deformation-details-analysis.json")
assert raw["status"] == "PASS" and raw["exit"] == dict(code=0, signal=None) and not raw.get("forcedCleanup")
assert raw["retirement"] == dict(checked=13, alive=[]) and len(raw["negativeControls"]) == 12
assert raw["measurement"]["drawCallbacks"] == 4200 and raw["measurement"]["commits"] == 5389
assert raw["measurement"]["drawWindow"]["samples"] == 3600
assert raw["pause"]["afterHold"] == dict(tick=5389, status="paused")
assert raw["audioClosed"]["liveCursors"] == 0 and raw["audioClosed"]["starts"] == raw["audioClosed"]["stops"]
assert analysis["status"] == "CURRENT_DEFORMATION_SUBPHASES_CONSERVED"
assert len(analysis["summary"]["samples"]) == 51 and len(analysis["negativeControls"]) == 9
assert analysis["summary"]["recycledArenas"] == 51 and analysis["summary"]["instancedGroups"] == 204
for path in folder.iterdir():
    if path.is_file():
        bind(path)
renderer = bind(root / "studio/electron/renderer/webgl3d-renderer.ts")
assert "preserveDrawingBuffer:true,desynchronized:false" in renderer.read_text(encoding="utf-8")

localgate = root / "artifacts/engine-functional/N08/dispatch-palette-scan/run-o8n4mb/result.json"
local = gate(localgate)["cases"][0]["details"]
localraw = bound(base / "dispatch-palette-scan-mhrXBc/result.json")
assert local["decision"] == "ELIGIBLE_FOR_ORDINARY_TRIAL"
assert localraw["finiteCases"] == 12301 and localraw["customCalls"] == 4
assert len(localraw["badCases"]) == 5 and localraw["fields"] == 30670848
assert localraw["allocations"] == localraw["deletions"] == 210
assert localraw["ownedAfterClose"] == localraw["blocking"] == 0
bind(local["candidate"], local["candidateSha256"])
failure_path = base / "dispatch-palette-scan-export-failure-8wgbglsg/failure.json"
failure = read(bind(failure_path))
aliases = {}
for row in failure["sources"]:
    bind(row["snapshot"], row["sha256"])
    aliases[(row["path"], row["sha256"])] = row["snapshot"]
failed = read(bind(failure["gate"]))
assert failed["status"] == "FAIL" and len(failed["failures"]) == 1
for group in ["hashes", "artifactHashes"]:
    for path, digest in failed[group].items():
        bind(aliases.get((path, digest), path), digest)

contracts = []
for name in ["N08-DEFORMATION-SUBMIT-DETAILS", "N08-DISPATCH-PALETTE-SCAN", "N08-DISPATCH-PALETTE-ORDINARY"]:
    path = root / "docs/development/contracts" / f"{name}.json"
    spec = bound(path)
    contracts.append(str(path))
    for row in spec.get("sources", []):
        bind(row["path"], row["sha256"])
        bind(row["snapshot"], row["sha256"])

comparison_dir = base / "dispatch-palette-abba-r1vkghdv"
comparison = bound(comparison_dir / "comparison.json")
assert comparison["status"] == "FOUR_ORDINARY_WINDOWS_VERIFIED"
assert comparison["decision"] == "REJECT_ORDINARY_INPUT_GATE" and comparison["budgets"] == ["PASS"] * 4
assert comparison["retiredProcesses"] == 52
assert comparison["windows"][1]["input"]["p95UpperBoundMs"] > comparison["perCandidateLimitMs"]
gates = []
expected_raws = {row["raw"] for row in comparison["windows"]}
for path in (root / "artifacts/engine-functional/N08/dispatch-palette-ordinary").glob("*/result.json"):
    g = gate(path)
    details = g["cases"][0]["details"]
    assert details["raw"] in expected_raws
    gates.append(str(path))
assert len(gates) == 4
for row in comparison["windows"]:
    capture = bound(row["raw"])
    pixels = bound(row["pixel"])
    publication = bound(row["publication"])
    assert len(capture["inputs"]) == 120 and len(pixels["negativeControls"]) == 5
    assert len(publication["negativeControls"]) == 8
    assert capture["webglContext"]["preserveDrawingBuffer"] and not capture["webglContext"]["desynchronized"]
    assert capture["retirement"] == dict(checked=13, alive=[])
    assert capture["exit"] == dict(code=0, signal=None) and not capture.get("forcedCleanup")
for path in comparison_dir.iterdir():
    if path.is_file():
        bind(path)

arms = [base / name for name in ["studio-engine-profile-prepared-TJ8WoD", "studio-engine-profile-prepared-mybdVp"]]
prepared = [bound(path / "prepared.json") for path in arms]
methods = [read(bind(path / "method.json")) for path in arms]
assert prepared[0]["runtime"]["sha256"] == prepared[1]["runtime"]["sha256"]
assert prepared[0]["profile"] == prepared[1]["profile"]
common = set(prepared[0]["sourceHashes"]) & set(prepared[1]["sourceHashes"])
assert all(prepared[0]["sourceHashes"][p] == prepared[1]["sourceHashes"][p] for p in common)
extras = [edit for edit in methods[1]["edits"] if edit not in methods[0]["edits"]]
assert extras == [dict(path=str(root / "studio/electron/renderer/webgl-animation-skinner.ts"),
                       candidate=local["candidate"])]
assert all(edit in methods[1]["edits"] for edit in methods[0]["edits"])
build_comparison = dict(commonIdenticalSourceBindings=len(common), candidateOnlyEdits=extras,
                        sameRuntimeSha256=prepared[0]["runtime"]["sha256"], sameFixture=prepared[0]["profile"],
                        sameOrdinaryObservers=True)

for pattern in ["deformation-details-*.log", "dispatch-palette-*.log"]:
    for path in base.glob(pattern):
        if not any(word in path.name for word in ["-record", "-sync", "-planning", "-verification"]):
            bind(path)
for name in ["deformation-details-lint.log", "dispatch-palette-ordinary-lint.log"]:
    assert not (base / name).read_text(encoding="utf-8-sig").strip()
for name in ["deformation-submit-details.mjs", "analyze-deformation-details.py", "check-dispatch-palette-scan.mjs",
             "dispatch-palette-ordinary.mjs", "run-dispatch-palette-comparison.py",
             "analyze-dispatch-palette-comparison.py", "record-deformation-details.py"]:
    bind(root / "scripts/engine-product" / name)
historical = old["historicalBrowserEvidence"]
bind(historical["report"])
planpath = root / "docs/development/ENGINE-PLAN.json"
plan = read(planpath)
task = next(t for m in plan["milestones"] for t in m["tasks"] if t["id"] == "N08-02")
assert task["status"] == "IMPLEMENTING" and all(a["status"] == "NOT_RUN" for a in task["acceptance"])
archive = Path(tempfile.mkdtemp(prefix="deformation-details-plan-before-", dir=base))
planaliases = []
for prefix in ["docs/development", "public/engine-product/docs/development"]:
    for name in ["ENGINE-DEVELOPMENT.md", "ENGINE-CHECKLIST.md", "ENGINE-BASELINE.md",
                 "ENGINE-BASELINE.json", "ENGINE-PLAN.json", "RESET-RECORD.md"]:
        path = root / prefix / name
        snapshot = archive / prefix / name
        snapshot.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(path, snapshot)
        bind(snapshot)
        planaliases.append(dict(path=str(path), snapshot=str(snapshot), expectedSha256=hashes[str(snapshot)]))
summary = (
    "继续细分当前变形提交：256RAF内51次新输出、204个32实例组，20段逐样本守恒；完整4200回调/5389提交、"
    "13进程退出及原12/新增9负控通过。变形总均值0.884314ms；矩阵准入（复制、有限值与仿射检查）0.500000ms占56.54%，"
    "活动查询0.180392、状态保存0.084314、纹理上传0.021569、权重上传0.017647、draw提交0.007843ms；"
    "这些是调用墙钟，不能把整个准入归为有限值扫描或将GL调用墙钟视为GPU执行时间。"
    "隔离候选保留复制和全部校验，以有界binary64求和替代普通Float32逐元素some回调，保留custom/subclass原行为。"
    "12301有限值分类、4自定义调用、5错误顺序、30670848GPU字段及210分配/210删除通过；"
    "31交替对完整128输出提交中位1.1→0.7ms，局部完成199.1→200.6ms，进入普通路径试验。"
    "固定ABBA各120输入P95为96.7682/93.8823/76.7355/79.1678ms；全部绝对100ms预算通过，"
    "但第一候选超过事前对照均值+5ms上限92.968ms，故拒绝合入，不为有利结果重跑。"
    "480输入实际像素、每窗5+8负控与52进程退出通过；两构建同原生程序/负载/观察器，仅候选扫描替换。"
    "初始诊断导出遗漏在计时前失败，原失败及修正前脚本保留。生产源码和防闪烁配置未改变；"
    "本轮独立PASS不覆盖旧宿主欠账FAIL，全部N08-02验收仍NOT_RUN。")
nextwork = (
    "不重复已拒绝的finite-scan、临时矩阵复用、private-upload、投影乘积、状态查询删除/前移或直接PBO试验。"
    "当前变形子阶段已守恒，主要为矩阵准入0.500ms、活动查询0.180ms；原生/浏览器未覆盖区间仍保留未知。"
    "后续检查证书提交约1.080ms中的现有细分与失败记录，优先定位尚未测量的重复准入/打包调用再试验；"
    "不得据局部0.4ms收益承诺普通输入改善。普通输入ABBA受时间顺序波动，本轮固定门槛拒绝结果保留。"
    "历史97周期GC3.91%、直接反序列化1.76%、未覆盖29.69%只能约束假设，不是本轮51输出的比例。"
    "仍需完整帧/多档位/DPI/Player/长时资格。保持固定Tick、全负载校验、主屏障、RAF-only、"
    "preserveDrawingBuffer=true、desynchronized=false、0/4ms两任务；保留宿主欠账、131Rust忽略、听音及管理员堆权限暂缓。")
report = dict(
    identity="n08-deformation-details-progress/1", createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),
    status="CURRENT_DEFORMATION_DETAILS_MEASURED_FINITE_SCAN_REJECTED_ORDINARY",
    productionChanged=False, qualification="NOT_RUN", previousVerification=str(previous),
    previousVerifiedBindings=prior["bindings"], productionSources=production, historicalSourceBindings=planaliases,
    contracts=contracts, gate=str(gpath), analysis=str(folder / "deformation-details-analysis.json"),
    validation=dict(passiveRafs=256, freshSubmissions=51, instancedGroups=204, drawCallbacks=4200,
                    originalNegativeControls=12, analysisNegativeControls=9, diagnosticRetiredProcesses=13,
                    ordinaryInputs=480, ordinaryWindows=4, pixelControlsPerWindow=5,
                    publicationControlsPerWindow=8, ordinaryRetiredProcesses=52,
                    finiteCases=12301, customCalls=4, rejectedCases=5, gpuFields=30670848,
                    allocations=210, deletions=210),
    phaseSummary={k: v for k, v in analysis["summary"].items() if k != "samples"},
    currentWindow=dict(measurement=raw["measurement"], pause=raw["pause"], retirement=raw["retirement"]),
    trial=dict(gate=str(localgate), local=local, failedGate=failure["gate"], failure=str(failure_path)),
    ordinary=dict(gates=gates, comparison=str(comparison_dir / "comparison.json"),
                  decision=comparison["decision"], meanP95Ms=comparison["meanP95Ms"],
                  perCandidateLimitMs=comparison["perCandidateLimitMs"], buildComparison=build_comparison),
    previousFailedWindow=failed_window, historicalBrowserEvidence=historical,
    visual=dict(path=str(folder / "workbench.png"),
                observation="Paused Studio shell and neutral fixture intact, no error overlay or blank viewport; still image cannot prove temporal absence of flicker."),
    limitations=[
        "No current browser trace or native instruction attribution; historical GC/deserialization shares are not current shares.",
        "Palette admission includes copy and affine checks, not exclusively the finite-value scan.",
        "Diagnostic full window only has host inventory and source context flags; actual WebGL context flags are captured in each ordinary input window.",
        "Four narrow ordinary input windows passed absolute budget, but candidate failed frozen comparative criterion; no promotion or stable end-to-end benefit.",
        "Historical foreign indexed feedback/flush failure remains; this local arithmetic test is not comprehensive lifecycle acceptance.",
    ], findings=summary, next=nextwork, hashes=hashes)
out = Path(tempfile.mkdtemp(prefix="deformation-details-progress-", dir=base)) / "result.json"
out.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
task["evidence"].append(out.relative_to(root).as_posix())
task["implementation"]["completed"].append(summary)
task["implementation"]["remaining"][0] = nextwork
planpath.write_text(json.dumps(plan, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
print(json.dumps(dict(path=str(out), status=report["status"], bindings=len(hashes))))
