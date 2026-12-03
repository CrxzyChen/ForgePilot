"""Record a bounded attribution result, keeping adoption and qualification open."""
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
out = Path(tempfile.mkdtemp(prefix="main-reentry-progress-", dir=base))
hashes = {}


def bind(p, expected=None):
    p = Path(p).resolve()
    actual = sha(p)
    assert expected is None or actual == expected, str(p)
    hashes[str(p)] = actual
    return p


def bound(p):
    p = bind(p)
    value = read(p)
    for k in ("hashes", "sourceHashes", "artifactHashes", "projectHashes"):
        for path, digest in value.get(k, {}).items():
            bind(path, digest)
    return value


prior = bind(base/"lifecycle-transition-final-verification.json")
prior_result = read(prior)
bind(prior_result["progress"], prior_result["hashes"][prior_result["progress"]])
contract = bound(root/"docs/development/contracts/N08-MAIN-REENTRY-PROFILE.json")
folder = base/"studio-engine-profile-prepared-0ewUVG/capture-pcVg3x"
raw = bound(folder/"result.json")
gate_path = root/"artifacts/engine-functional/N08/main-reentry-profile/run-L6Gg0y/result.json"
gate = bound(gate_path)
assert gate["status"] == "PASS" and len(gate["cases"]) == 1
assert not gate["failures"] and not gate["skips"] and not gate["changedInputs"]
assert raw["status"] == "PASS" and raw["progress"]["frames"] == 4200
assert len(raw["negativeControls"]) == 12
assert raw["retirement"] == dict(checked=13, alive=[])
assert raw["rendererHardware"]["attributes"]["preserveDrawingBuffer"] is True
assert raw["rendererHardware"]["attributes"]["desynchronized"] is False
current_path = folder/"main-reentry-analysis-v2.json"
current = bound(current_path)
early_path = base/"studio-engine-profile-prepared-eHAI8g/capture-xAXYL2/main-reentry-analysis-v2.json"
early = bound(early_path)
cpu_path = folder/"main-reentry-cpu-analysis.json"
cpu = bound(cpu_path)
assert current["window"]["schedulerFrames"] == 124 and not current["window"]["missingStates"]
assert early["window"]["schedulerFrames"] == 122 and not early["window"]["missingStates"]
assert len(current["negativeControls"]) == len(early["negativeControls"]) == 3
assert cpu["samples"] == 2489
seal = bound(folder/"complete-frame-seal.json")
assert seal["status"] == "SEALED" and seal["bytes"] <= 33554432 and not seal["dataLossOccurred"]
gpu = bound(folder/"main-frame-gpu.json")
assert (gpu["frames"], gpu["created"], gpu["deleted"], gpu["live"]) == (32, 128, 128, 0)
assert not gpu["errors"]
for name in ("main-reentry-profile-capture.log",):
    bind(base/name)
bind(__file__)
summary = ("严格关联早期候选122个浏览器周期，保留LATE→IMMEDIATE→LATE转换。第一次积压前主帧排队8.401ms、"
           "执行8.544ms，提交晚于截止0.409ms；等待GC0.669ms、脚本包围7.273ms，不能排除GC对临界越期的贡献。"
           "第二长帧排队10.613ms含GC6.021ms，执行17.410ms含GC0.856ms，晚11.494ms。恢复前1227没有提交，"
           "不把缺提交的短帧当优化。另以未变生产构建完成4200回调/5394原生提交/12原负控/13进程正常回收，"
           "600预热后32GPU帧128查询全回收，27,164,209字节trace无丢失，124周期严格关联、118IMMEDIATE。"
           "2066.6ms窗口互斥分区：GC105.244ms(5.09%)、反序列化38.426ms(1.86%)、布局绘制81.309ms(3.93%)，"
           "脚本包围1296.552ms含原生调用/驱动等待，非纯JS CPU；未观察419.364ms不冒充idle。2489个CPU样本映射到"
           "实际bundle/source-map：getError主要来自绘制状态开始/结束检查及完成fence，矩阵/可见性缓存亦显著；"
           "(program)710.695ms仍未细分，采样不代表精确原生执行。首次分析器list/tuple排序失败修复后只重析原数据；"
           "原v1迭代结果保留，当前v2各3负控通过。采样有扰动，不能据此宣称新输入延迟或普通资格；没有删除校验、"
           "没有生产优化/启动hold推广，防闪烁参数及调度不变，N08仍NOT_RUN。")
next_work = ("继续针对持续准备/绘制工作和GC尖峰，不再优先改消息反序列化或重试启动hold。先从已绑定CPU栈的"
             "StudioMainDrawState开始/finish getError及ControllerGpuCandidate完成检查，核对哪些是必要错误边界、"
             "哪些工作可在相同校验语义下复用；不得删除错误检查或将当前已绘制的失败延迟到下一帧。矩阵/可见性"
             "缓存已有多层私有复用，不凭采样再次添加低收益key缓存；若需定位分配，只补有界JS分配采样，不能"
             "冒充仍暂缓的Windows原生堆验收。第一临界越期也可能受GC0.669ms影响，第二长等待有6.021ms大GC，"
             "保持这两个事实。只有可验证的重复工作候选才进入差分与普通入口输入/生命周期比较；本轮采样不能"
             "推广为普通延迟或因果。保持preserveDrawingBuffer=true/desynchronized=false、RAF-only、主fence、"
             "0/4ms最多2准备任务及全负载/校验。当前无生产改变，N08全部验收、Player/多DPI/长时、131忽略、"
             "听音和管理员堆暂缓均保留。")
record = dict(identity="n08-main-reentry-progress/1", status="REENTRY_TASK_GC_AND_DESERIALIZE_ATTRIBUTED",
              createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),
              prior=str(prior), priorProgress=prior_result["progress"], qualification="NOT_RUN",
              productionChanged=False, productionAdopted=False, summary=summary, next=next_work,
              earlyAnalysis=str(early_path), currentAnalysis=str(current_path), cpuAnalysis=str(cpu_path),
              gate=str(gate_path), originalNegativeControls=12, analysisControls=6,
              normalRetirement=raw["retirement"], window=current["window"],
              initialAnalyzerFailure="TypeError: '<' not supported between instances of 'tuple' and 'list' in union sorted(points); fixed with explicit numeric sort key; same trace reanalyzed, no capture retry.",
              supersededAnalysis=str(early_path.with_name("main-reentry-analysis.json")),
              limitations=["No optimization adopted: removing synchronous error boundaries is not authorized by a cost sample.",
                           "Profiler sampling and tracing perturb scheduling; no new ordinary input or temporal-flicker qualification.",
                           "Explicit context attributes verified, production sources unchanged, no visual redesign.",
                           "Earlier failures, rejected candidates and external device deferrals remain in prior progress."],
              hashes=hashes)
result = out/"result.json"
result.write_text(json.dumps(record, ensure_ascii=False, indent=2)+"\n", encoding="utf-8")
plan_path = root/"docs/development/ENGINE-PLAN.json"
plan = read(plan_path)
task = next(t for m in plan["milestones"] for t in m["tasks"] if t["id"] == "N08-02")
assert task["status"] == "IMPLEMENTING" and all(a["status"] == "NOT_RUN" for a in task["acceptance"])
snapshots = []
for parent in ("docs/development", "public/docs/development"):
    for name in ("ENGINE-PLAN.json", "ENGINE-DEVELOPMENT.md", "ENGINE-CHECKLIST.md",
                 "ENGINE-BASELINE.md", "ENGINE-BASELINE.json", "RESET-RECORD.md"):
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
                      qualification="NOT_RUN"), ensure_ascii=False))
