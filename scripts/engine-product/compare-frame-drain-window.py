"""Compare the frozen control/hold/control order without discarding the hold cost."""
from pathlib import Path
import copy
import hashlib
import json
import statistics

base = Path("artifacts/engine-product/N08").resolve()
read = lambda p: json.loads(Path(p).read_text(encoding="utf-8-sig"))
sha = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()
modes = ["control-a", "hold", "control-b"]


def compare(rows):
    assert [r["analysis"]["mode"] for r in rows] == modes
    for index, row in enumerate(rows):
        analysis, drain, raw, browser = [row[k] for k in ["analysis", "drain", "raw", "browser"]]
        assert drain["mode"] == modes[index] and drain["enabled"] == (index == 1)
        assert raw["status"] == "PASS" and raw["exit"] == dict(code=0, signal=None)
        assert not raw.get("forcedCleanup") and raw["retirement"] == dict(checked=13, alive=[])
        assert raw["measurement"]["drawCallbacks"] == 4200
        assert raw["measurement"]["drawWindow"]["samples"] == 3600
        assert drain["functionsRestored"] and not drain["pending"] and drain["phase"] == "RESTORED"
        assert len(analysis["negativeControls"]) == 6 and not analysis["missingStates"]
        assert browser["zeroFrameFeedbackControl"] and browser["foreignSourceControl"]
        assert analysis["gpuGroups"]["after"]["frames"] == 24
        assert analysis["wholeWindow"] == raw["measurement"]
        if index == 1:
            assert analysis["holdActualMs"] >= 50 and analysis["nativeTicksDuringHold"] > 0
            assert drain["heldCallbacks"] > 0 and drain["deferrals"] > 0
            assert analysis["interventionGaps"] and max(g["ms"] for g in analysis["interventionGaps"]) >= analysis["holdActualMs"]
            assert any(m.get("reason") == "ZERO_FRAME_PRESENTATION" for m in browser["missingFeedback"])
        else:
            assert analysis["holdActualMs"] == 0 and drain["deferrals"] == drain["heldCallbacks"] == 0
    control_means = [rows[i]["analysis"]["gpuGroups"]["after"]["submissionStartToFeedbackMs"]["mean"] for i in [0, 2]]
    hold = rows[1]["analysis"]
    after_mean = hold["gpuGroups"]["after"]["submissionStartToFeedbackMs"]["mean"]
    before_mean = hold["gpuGroups"]["before"]["submissionStartToFeedbackMs"]["mean"]
    after_states = hold["groups"]["after"]
    # Report the measured causal response, with no performance acceptance label.
    return dict(
        controlAfterMeansMs=control_means, holdBeforeMeanMs=before_mean, holdAfterMeanMs=after_mean,
        withinHoldArmReductionMs=before_mean-after_mean,
        differenceFromBracketingControlMeanMs=statistics.mean(control_means)-after_mean,
        holdAfterP95Ms=hold["gpuGroups"]["after"]["submissionStartToFeedbackMs"]["p95"],
        holdActualMs=hold["holdActualMs"], nativeTicksDuringHold=hold["nativeTicksDuringHold"],
        heldCallbacks=rows[1]["drain"]["heldCallbacks"], deferredInvocations=rows[1]["drain"]["deferrals"],
        longestInterventionDrawGapMs=max(g["ms"] for g in hold["interventionGaps"]),
        stableObservedAfterCycles=after_states["frames"]-after_states["undrawnActiveTree"],
        afterCyclesWithUndrawnTree=after_states["undrawnActiveTree"],
        observedAfterDurationMs=max(r["sinceReleaseMs"] for r in hold["afterWithoutUndrawnActiveTree"]),
        perArm=[dict(mode=r["analysis"]["mode"], groups=r["analysis"]["groups"],
                     gpuGroups=r["analysis"]["gpuGroups"], callbackCadenceMs=r["analysis"]["callbackCadenceMs"],
                     wholeWindow=r["raw"]["measurement"], gpuUnassociated=r["browser"]["unassociatedGpuFrames"],
                     browserMissingFeedback=r["browser"]["missingFeedback"]) for r in rows],
    )


rows, paths = [], [Path(__file__).resolve(), Path("docs/development/contracts/N08-FRAME-DRAIN-WINDOW.json").resolve()]
for mode in modes:
    log = base/f"frame-drain-{mode}.log"
    raw = json.loads(next(s for s in log.read_text(encoding="utf-8-sig").splitlines() if s.startswith("{")))["raw"]
    folder = Path(raw).parent
    names = dict(raw="result.json", drain="frame-drain.json", analysis="frame-drain-analysis-v2.json",
                 browser="complete-frame-analysis-drain-v2.json")
    rows.append({k: read(folder/v) for k, v in names.items()})
    paths.extend([log]+[folder/v for v in names.values()])
result = compare(rows)
controls = []
for name in ["wrong-order", "hidden-gap", "no-native-progress", "unrestored-raf", "relabelled-control", "lost-zero-feedback"]:
    modified = copy.deepcopy(rows)
    if name == "wrong-order":
        modified[0], modified[2] = modified[2], modified[0]
    elif name == "hidden-gap":
        modified[1]["analysis"]["interventionGaps"] = []
    elif name == "no-native-progress":
        modified[1]["analysis"]["nativeTicksDuringHold"] = 0
    elif name == "unrestored-raf":
        modified[1]["drain"]["functionsRestored"] = False
    elif name == "relabelled-control":
        modified[0]["drain"]["enabled"] = True
    elif name == "lost-zero-feedback":
        modified[1]["browser"]["missingFeedback"] = []
    try:
        compare(modified)
    except AssertionError:
        controls.append(name)
    else:
        raise AssertionError(name)
record = dict(
    identity="n08-frame-drain-comparison/1", status="PIPELINE_BACKLOG_RECOVERABLE_WITH_MEASURED_ONE_SHOT_STALL",
    qualification="NOT_RUN", productionAdopted=False, **result, negativeControls=controls,
    limitations=[
        "32 instrumented GPU frames per arm, 24 after activation; this is a causal diagnostic, not end-to-end input qualification.",
        "The one-shot hold caused an actual visible-update gap; it cannot be hidden or called an ordinary performance improvement.",
        "Only about 1.8 seconds of post-release compositor state was traced, not the complete 3600-callback window.",
        "Control B briefly cleared its backlog spontaneously. Preserve all such states and machine/load variability.",
        "RAF globals are restored in all arms. No production queue-drain policy, Chromium flag or asynchronous presentation change is adopted.",
    ], hashes={str(p): sha(p) for p in paths})
out = base/"frame-drain-comparison.json"
with out.open("x", encoding="utf-8") as stream:
    json.dump(record, stream, indent=2)
    stream.write("\n")
print(json.dumps({k: v for k, v in record.items() if k not in ["perArm", "hashes"]}))
