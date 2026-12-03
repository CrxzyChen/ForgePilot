"""Freeze the ordinary baseline before changing the display handoff."""
import hashlib
import json
import shutil
import tempfile
from pathlib import Path

root = Path(__file__).resolve().parents[2]
base = Path(tempfile.mkdtemp(prefix="direct-visual-delivery-", dir=root / "artifacts/engine-product/N08"))
sources = ["crates/player/src/" + p.name for p in (root / "crates/player/src").glob("*.rs")]
sources += ["docs/development/ENGINE-PLAN.json", "docs/development/ENGINE-DEVELOPMENT.md", "docs/architecture/0032-asynchronous-game-host-services.md"]
records = []
for name in sources:
    src = root / name
    dst = base / "before" / name
    dst.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(src, dst)
    records.append({"path": name, "sha256": hashlib.sha256(src.read_bytes()).hexdigest()})
prior = "artifacts/engine-product/N08/host-services-verification-k0wo1j0v/display-busy-retry-complete-acceptance.json"
contract = {
    "identity": "n08-direct-visual-delivery/1", "date": "2026-10-22", "status": "FROZEN_BEFORE_IMPLEMENTATION",
    "baseline": {"evidence": prior, "sha256": hashlib.sha256((root / prior).read_bytes()).hexdigest(), "sources": str(base.relative_to(root)).replace("\\", "/") + "/baseline.json"},
    "ordinaryPath": "PresentationPreparer publishes immutable complete visual state directly to RenderOwner; RenderOwner owns monitor-rate demand pacing independently of window receipt consumption.",
    "invariants": [
        "Simulation remains ordered and deterministic; no per-Tick display ACK or GPU wait is added.",
        "Reliable input/audio/UI/persistence/control receipts remain ordered, bounded and exactly once; reliable backpressure remains explicit.",
        "Only complete validated visual states may be coalesced. Resolve base-dependent updates before publication. Share immutable payloads without copying palettes for both consumers.",
        "Validate session, execution revision, generation, sequence, Tick, controller provenance and byte reservations before publication; lifecycle boundaries fence old versions.",
        "Scene replacement and projection recovery suspend visual publication/draw until explicit validated installation; GPU/device/window-handle recovery remains ordered.",
        "Close/cancel/failure cannot be undone by a late preparation, completion or initialization; retire actual owners and leases.",
        "UI semantic layout stays on interaction owner; complete captured UI paint state is an independent versioned context, retaining initial painter ownership across coalescing.",
        "Normal render completions cannot require a window ACK or grow unbounded; failures, lifecycle results and diagnostic presentation records are not silently dropped.",
        "Render pacing has no catch-up draw burst, hidden-window spin or changed GPU acquire fences/present mode.",
        "Retain prior failures and ignores; input P95 <=100ms and existing CPU/GPU/cadence budgets are unchanged. Average 60/s alone is not stable 60Hz qualification."
    ],
    "verification": {"directDeliveryAndCoalescing": "NOT_RUN", "versionAndFailureNegativeControls": "NOT_RUN", "ordinaryPlayerStudio4200": "NOT_RUN", "poseAndMaterial1440Inputs": "NOT_RUN", "lifecycleAndDeviceRecovery": "NOT_RUN", "audioAndUiResponsiveness": "NOT_RUN", "stable60Hz": "NOT_QUALIFIED", "fullMatrixAndSixtyMinutes": "NOT_RUN", "listening": "OWNER_DEFERRED"},
    "attributionLimit": "83.7911ms ready-to-window delivery is an aggregate queue boundary, not proven window CPU blockage. The historical 58.224ms tail remains unassigned; direct delivery cannot remove GPU/driver fence waits."
}
(base / "baseline.json").write_text(json.dumps({"identity": "direct-visual-before/1", "sources": records, "contract": contract}, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
(root / "docs/development/contracts/N08-DIRECT-VISUAL-DELIVERY.json").write_text(json.dumps(contract, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
path = root / "docs/development/ENGINE-PLAN.json"
plan = json.loads(path.read_text(encoding="utf-8"))
task = next(t for m in plan["milestones"] for t in m["tasks"] if t["id"] == "N08-02")
impl = task["implementation"]
impl["status"] = "DIRECT_VISUAL_DELIVERY_IMPLEMENTING"
impl["remaining"].insert(0, "按 N08-DIRECT-VISUAL-DELIVERY 冻结契约推进：准备状态直达渲染线程；渲染独立显示节拍；可靠事件与可合并完整画面分流；校验版本、切换/恢复/关闭/失败边界。完成普通 Player/Studio 同轮 4200 帧、1440 输入、生命周期、音频和窗口响应验证后才更新验收，稳定60Hz仍未取得资格。")
impl["directVisualDelivery"] = {"status": "IMPLEMENTING", "contract": "docs/development/contracts/N08-DIRECT-VISUAL-DELIVERY.json", "baseline": contract["baseline"], "verification": contract["verification"]}
path.write_text(json.dumps(plan, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
with (root / "docs/development/ENGINE-DEVELOPMENT.md").open("a", encoding="utf-8") as f:
    f.write("\n## 2026-10-22 展示状态直达与独立渲染调度（实施中）\n\n按 `contracts/N08-DIRECT-VISUAL-DELIVERY.json` 实施。准备线程将校验完整的只读展示状态直接交给渲染线程，渲染按显示节拍取最新状态；窗口继续处理有序可靠事件、输入、UI 语义和平台生命周期。画面合并前必须解开基于旧版本的依赖，不能合并或丢弃音频、存档和生命周期事件。切场景、恢复、取消与失败保留显式屏障。\n\n此前普通入口验收是本次修改前基线，不能充当新架构验收。新架构普通帧率、输入、生命周期、音频和交互验证全部 NOT_RUN；稳定60Hz仍 NOT_QUALIFIED，完整矩阵/60分钟/物理输入到光子 NOT_RUN，人工听音 OWNER_DEFERRED。\n")
print(str(base))
