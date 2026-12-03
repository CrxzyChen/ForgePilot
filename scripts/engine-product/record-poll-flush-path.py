"""Preserve the actual current-source GPU failures; no promotion or timing claim."""
from pathlib import Path
import shutil

exec(compile(Path("scripts/engine-product/record-screenshot-observer-control.py").read_text(
    encoding="utf-8").split("previous=base/")[0], "record-screenshot-observer-control.py", "exec"))
previous = base / "deformation-details-final-verification.json"
prior = read(bind(previous))
old = read(bind(prior["progress"], prior["hashes"][prior["progress"]]))
production = old["productionSources"]
for path, digest in production.items():
    bind(path, digest)
contract_path = root / "docs/development/contracts/N08-POLL-FLUSH-PATH.json"
contract = bound(contract_path)
historical_path = base / "certificate-submit-stages-progress-cdsn_jp1/result.json"
historical = read(bind(historical_path))
certificate_path = str(root / "studio/electron/renderer/skin-output-certificate.ts")
bind(certificate_path, historical["hashes"][certificate_path])
observations = []
for arm, gate_name, run, folder_name in [
    ("control", "poll-flush-control", "run-dUGbPE", "poll-flush-control-mEcIvb"),
    ("poll-flush", "poll-flush-poll-flush", "run-xuxGBl", "poll-flush-poll-flush-Imop3G"),
]:
    gpath = root / "artifacts/engine-functional/N08" / gate_name / run / "result.json"
    g = bound(gpath)
    assert g["status"] == "FAIL" and len(g["cases"]) == len(g["failures"]) == 1
    assert not g["skips"] and not g["changedInputs"]
    assert "true !== false" in g["failures"][0]["error"]
    folder = base / folder_name
    rows = []
    for variant in ["default", "foreign-feedback"]:
        path = folder / f"{variant}.json"
        result = read(bind(path))
        process = read(bind(folder / f"{variant}-process.json"))
        assert process["exit"] == 0 and not process.get("error")
        assert result["status"] == "OBSERVED" and result["variant"] == variant
        assert result["allocated"] == result["deleted"] == 147 and result["ownedAfterClose"] == 0
        assert result["restored"]
        if variant == "default":
            assert result["outcome"]["status"] == "PASS"
            assert not result["contextLost"] and not result["contextLostEvent"]
        else:
            assert result["outcome"]["status"] == "FAIL"
            assert result["outcome"]["error"] == "Error: MORPH_CERTIFICATE_STATUS"
            assert result["contextLost"] and result["contextLostEvent"]
            assert len(result["reads"]) == 1 and result["reads"][0]["length"] == 3072
            assert result["reads"][0]["nonzero"] == 0
            assert "GPU process exited unexpectedly: exit_code=34" in process["stderr"]
        rows.append(dict(path=str(path), variant=variant, outcome=result["outcome"]["status"],
                         contextLost=result["contextLost"], restored=result["restored"],
                         allocations=result["allocated"], deletions=result["deleted"]))
    observations.append(dict(arm=arm, gate=str(gpath), status="FAIL", rows=rows,
                             coverage="Stopped on second variant's actual context-loss assertion; remaining eight variants NOT_RUN."))
for folder in base.glob("poll-flush-path-adapter-*"):
    method_path = folder / "method.json"
    if not method_path.exists():
        continue
    method = read(bind(method_path))
    bind(method["candidate"], method["candidateSha256"])
    bind(method["generated"], method["generatedSha256"])
    assert method["arm"] in ["control", "poll-flush"]
for name in ["poll-flush-control.log", "poll-flush-candidate.log", "poll-flush-oxlint.log", "poll-flush-lint.log"]:
    bind(base / name)
assert not (base / "poll-flush-oxlint.log").read_text(encoding="utf-8-sig").strip()
bind(__file__)
assert read(bind(old["previousFailedWindow"]["gate"]))["status"] == "FAIL"
planpath = root / "docs/development/ENGINE-PLAN.json"
plan = read(planpath)
task = next(t for m in plan["milestones"] for t in m["tasks"] if t["id"] == "N08-02")
assert task["status"] == "IMPLEMENTING" and all(a["status"] == "NOT_RUN" for a in task["acceptance"])
archive = Path(tempfile.mkdtemp(prefix="poll-flush-plan-before-", dir=base))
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
    "复核证书阶段历史细分且证书源码SHA仍相同：活动查询0.6608ms，范围打包0.0137ms；"
    "不同窗口与原生时钟版本不能外推本轮比例，因此不重复准入/打包测量。"
    "新增不同机制诊断：当前原样constructor flush与首次零超时clientWaitSync携带SYNC_FLUSH_COMMANDS_BIT两臂，"
    "均使用当前WebGL/certificate源码，未重放撤回的guard。每臂默认场景PASS、第二foreign-feedback场景"
    "MORPH_CERTIFICATE_STATUS失败，3072u32证书全零，contextLost及事件均真，GPU子进程exit34。"
    "两个门禁保留FAIL并在实际设备丢失断言处停止；原定其余8变体/臂NOT_RUN，无修正断言或绿灯重跑。"
    "4个已执行场景各147分配/147删除、状态恢复且零资源留存，不能据资源回收声称功能通过。"
    "首次poll flush不解决失败，候选未合入，无新普通输入/性能收益；不将gl.flush调用时点当成完整驱动根因。"
    "生产源码和防闪烁配置保持，既有普通输入480样本比较拒绝与宿主欠账FAIL保留，N08验收仍NOT_RUN。")
nextwork = (
    "证书准入/打包已有逐段证据；停止重复该普查、活动查询删除/前移、显式flush移至首poll及撤回guard的同源试验。"
    "首poll flush也复现GPU进程exit34，非默认TF场景仍不合格，不把默认窗口PASS扩大成所有状态安全。"
    "回到N08-02实际交付缺口：在当前typed-clock普通入口冻结一次完整帧测量，复用既有whole-frame GPU/"
    "浏览器真实呈现观察方法并核对时钟/覆盖范围，分别报告CPU回调、GPU完成、合成呈现；"
    "先确定当前16.7ms失败属于哪一段，再决定优化，不继续凭局部0.1ms量级尝试推断端到端收益。"
    "上一轮四普通输入窗口全部绝对100ms通过，但有限值候选比较门槛失败不能撤销；"
    "仍需多档位/DPI/Player/长时资格。保持固定Tick、全负载校验、主屏障、RAF-only、"
    "preserveDrawingBuffer=true、desynchronized=false、0/4ms两任务；保留131Rust忽略、听音与管理员堆权限暂缓。")
report = dict(
    identity="n08-poll-flush-path-progress/1", createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),
    status="FIRST_POLL_FLUSH_REPRODUCES_FOREIGN_DEVICE_FAILURE_REJECTED",
    productionChanged=False, qualification="NOT_RUN", previousVerification=str(previous),
    previousVerifiedBindings=prior["bindings"], productionSources=production,
    historicalSourceBindings=planaliases, contract=str(contract_path), observations=observations,
    validation=dict(arms=2, executedVariantsPerArm=2, unexecutedVariantsPerArm=8,
                    actualDefaultPasses=2, actualForeignFailures=2, failedGates=2,
                    allocations=588, deletions=588, ownedAfterClose=0),
    historicalCertificate=dict(report=str(historical_path), sourceSha256=historical["hashes"][certificate_path],
                               admission=historical["admission"]["metrics"],
                               scope="Same certificate source, historical window/runtime; not a new timing measurement."),
    specification=dict(url=contract["specification"],
                       scope="WebGL2 permits SYNC_FLUSH_COMMANDS_BIT with zero timeout; specification permission does not establish success on this device."),
    previousFailedWindow=old["previousFailedWindow"], priorOrdinary=old["ordinary"],
    tooling=dict(lint="Installed local oxlint passed. Accidental npx eslint lookup terminated after discovering no local eslint; not counted as a check."),
    limitations=["No new ordinary input capture, full-frame measurement or optimization.",
                 "Device-loss observations do not identify the exact ANGLE/driver instruction responsible.",
                 "No new human flicker acceptance. Production context flags and source hashes unchanged."],
    findings=summary, next=nextwork, hashes=hashes)
out = Path(tempfile.mkdtemp(prefix="poll-flush-progress-", dir=base)) / "result.json"
out.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
task["evidence"].append(out.relative_to(root).as_posix())
task["implementation"]["completed"].append(summary)
task["implementation"]["remaining"][0] = nextwork
planpath.write_text(json.dumps(plan, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
print(json.dumps(dict(path=str(out), status=report["status"], bindings=len(hashes))))
