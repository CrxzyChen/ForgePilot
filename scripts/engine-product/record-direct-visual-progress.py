"""Update the active plan only after source-bound ordinary acceptance."""
import hashlib
import json
from pathlib import Path
import sys

root = Path(__file__).resolve().parents[2]
base = Path(sys.argv[1]).resolve()
assert base.is_relative_to(root / "artifacts/engine-product/N08")
read = lambda p: json.loads(Path(p).read_text(encoding="utf8"))
sha = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()
report_path = base / "direct-visual-complete-acceptance.json"
report = read(report_path)
assert report["status"] == "PASS_ORDINARY_DIRECT_VISUAL_DELIVERY_NOT_FULL_QUALIFICATION"
for path, expected in read(report["build"])["sourceHashes"].items():
    assert sha(path) == expected, path
for row in report["evidence"]:
    assert sha(row["path"]) == row["sha256"], row["path"]


def find_task(value):
    if isinstance(value, dict):
        if value.get("id") == "N08-02":
            return value
        for child in value.values():
            if result := find_task(child):
                return result
    if isinstance(value, list):
        for child in value:
            if result := find_task(child):
                return result


relative = report_path.relative_to(root).as_posix()
plan_path = root / "docs/development/ENGINE-PLAN.json"
plan = read(plan_path)
assert plan["identity"] == "engine-product-development/1"
task = find_task(plan)
assert task["status"] == "IMPLEMENTING" and all(a["status"] == "NOT_RUN" for a in task["acceptance"])
implementation = task["implementation"]
assert implementation["directVisualDelivery"]["status"] == "IMPLEMENTING"
for path in ["crates/player/src/native_visual_delivery.rs", "crates/player/src/native_presentation_worker.rs",
             "scripts/engine-product/review-direct-visual-delivery.py", "scripts/engine-product/review-direct-visual-complete.py",
             "docs/development/contracts/N08-DIRECT-VISUAL-DELIVERY.json", "docs/development/contracts/N08-DIRECT-CAPTURE-RETIREMENT.json"]:
    if path not in task["entryPoints"]:
        task["entryPoints"].append(path)
task["evidence"].append(relative)
boundary_path=base/"measurement-boundaries.json"
assert read(boundary_path)["status"]=="BOUNDARIES_REVIEWED"
task["evidence"].append(boundary_path.relative_to(root).as_posix())
implementation["status"] = "DIRECT_VISUAL_DELIVERY_ORDINARY_VALIDATED_NOT_FULL_QUALIFICATION"
implementation["currentVerification"] = dict(date="2026-10-22", status=report["status"], evidence=relative,
    evidenceSha256=sha(report_path), buildBinding=Path(report["build"]).relative_to(root).as_posix(),
    executableSha256=report["executableSha256"], qualification=report["qualification"], listening="OWNER_DEFERRED")
implementation["currentVerification"]["measurementBoundaries"]=boundary_path.relative_to(root).as_posix()
direct = implementation["directVisualDelivery"]
direct["status"] = "PASS_ORDINARY_NOT_FULL_QUALIFICATION"
direct["evidence"] = relative
for key in ["directDeliveryAndCoalescing", "versionAndFailureNegativeControls", "ordinaryPlayerStudio4200",
            "poseAndMaterial1440Inputs", "lifecycleAndDeviceRecovery", "audioAndUiResponsiveness"]:
    direct["verification"][key] = "PASS_ORDINARY_CURRENT_SOURCE"

player, studio = report["frames"]["player"], report["frames"]["studio"]
mixed, ui = report["eventLoop"]["mixed"], report["eventLoop"]["ui"]
input_ranges = {k: (min(r["inputP95Ms"] for r in rows), max(r["inputP95Ms"] for r in rows)) for k, rows in report["inputs"].items()}
input_text = "；".join(f"{k} {a:.4f}–{b:.4f}ms" for k, (a, b) in input_ranges.items())
statements = [
    "2026-10-22 准备状态直达渲染线程已进入普通 Player/Studio：不可变完整展示状态、控制器和资源版本共享；合并前校验身份及基线依赖。渲染线程拥有显示节拍，普通帧无需窗口请求/回执。输入、音频、UI语义、存档及生命周期仍走有序可靠通道，保留有界背压、切换/恢复屏障和真实退休。窗口只发布变化的UI绘制上下文；静态UI绘制项和栅格资源跨帧复用。",
    f"当前两端各4200组CPU/GPU/呈现身份完整，CPU P95 {player['completeCpuP95Ms']:.4f}/{studio['completeCpuP95Ms']:.4f}ms，GPU主通道P95 {player['gpuMainRenderP95Ms']:.6f}/{studio['gpuMainRenderP95Ms']:.6f}ms；权威提交 {player['commitsPerSecond']:.6f}/{studio['commitsPerSecond']:.6f}Hz，新状态呈现 {player['presentation']['newStateSubmissionsPerSecond']:.6f}/{studio['presentation']['newStateSubmissionsPerSecond']:.6f}每秒，重复Tick {player['presentation']['repeatedTickSubmissions']}/{studio['presentation']['repeatedTickSubmissions']}。呈现间隔P95 {player['presentationGaps']['p95Ms']:.3f}/{studio['presentationGaps']['p95Ms']:.3f}ms、最大 {player['presentationGaps']['maxMs']:.3f}/{studio['presentationGaps']['maxMs']:.3f}ms。1440输入通过100ms预算：{input_text}。未证明端到端整体提速，稳定60Hz仍NOT_QUALIFIED。",
    f"{report['rust']['distinctPassed']}项不同Rust测试（{report['rust']['executions']}次执行）通过，原1项GPU回读资格忽略保留；32项生命周期、12项音频设备/回录、三图及实际设备重建一致性、4项依赖、12项直达通道损坏控制通过。窗口mixed/UI回调P95 {mixed['callbacks']['p95Ms']:.3f}/{ui['callbacks']['p95Ms']:.3f}ms、消息派发P95 {mixed['dispatchLatency']['p95Ms']:.3f}/{ui['dispatchLatency']['p95Ms']:.3f}ms，最大UI回调 {ui['callbacks']['maxMs']:.3f}ms；20次UI动作和像素检查通过，P95上界 {ui['pixelUpperBoundP95Ms']:.4f}ms。人工听音仍OWNER_DEFERRED。",
    "本次真实失败均保留并修复：有限采集结束时未归属的UI成本、首帧早于窗口启动回执时漏记呈现、正常模拟取消被准备队列升级为展示损坏、静态UI绘制项被首帧取走后消失。有限采集只在结束前执行一次关闭上下文准入/排空握手，普通Tick不等待该回执；取消仍可直接退休，严格零遗漏成本断言未放宽。新增取消测试的初始断言误将结构化错误当字符串，修正为完整原始JSON及可靠终止回执校验，失败日志保留。原58.224ms长尾仍UNASSIGNED，不将本轮直接通道当作历史根因证明。",
]
implementation["completed"].extend(statements)
boundary_note="测量边界：旧逐帧hostAdmissionMs未覆盖新的上下文准入时序，零值不能证明UI/上下文成本为零，不能与旧路径该字段直接比较；完整CPU仍包含这些工作且通过严格成本守恒。准备到渲染的queueMs包含显示节拍等待，不是CPU耗时。"
implementation["completed"].append(boundary_note)
implementation["remaining"][0] = "直达通道普通验证已完成。继续用同轮时间轴分开准备发布、渲染准入、显示节拍和GPU/驱动等待；画面队列时间现在从准备完成起算，含显示等待，不能作为CPU执行时间。可靠事件背压仍有意保留。"
implementation["remaining"][3] = statements[1] + " 完整N08-02档案及N08-03两端三预设60分钟仍待执行。"
implementation["remaining"][4] = statements[2] + " 冷启动/退出及复杂UI长任务仍需保持单独边界，不用P95掩盖最大值。"
plan_path.write_text(json.dumps(plan, ensure_ascii=False, indent=2) + "\n", encoding="utf8")

section = "\n\n## 2026-10-22 展示状态直达与独立渲染调度（普通入口已验证）\n\n"
section += f"证据：`{relative}`。\n\n" + "\n\n".join(statements) + "\n\n"
section += boundary_note + f" 详见`{boundary_path.relative_to(root).as_posix()}`。\n\n"
section += "N08-02仍IMPLEMENTING，A1–A3、完整矩阵、60分钟与物理输入到光子NOT_RUN；稳定60Hz NOT_QUALIFIED。下一步测清准备发布到渲染准入和GPU/驱动等待，按瓶颈继续优化。\n"
spec_path = root / "docs/development/ENGINE-DEVELOPMENT.md"
spec = spec_path.read_text(encoding="utf8")
marker = "\n\n## 2026-10-22 展示状态直达与独立渲染调度（实施中）"
assert spec.count(marker) == 1
spec_path.write_text(spec.split(marker)[0] + section, encoding="utf8")
baseline_path = root / "docs/development/ENGINE-BASELINE.md"
baseline_path.write_text(baseline_path.read_text(encoding="utf8").rstrip() + section, encoding="utf8")
print(json.dumps(dict(status="RECORDED_ORDINARY_NOT_FULL_QUALIFICATION", evidence=relative,
    task=task["id"], acceptance=[a["status"] for a in task["acceptance"]])))
