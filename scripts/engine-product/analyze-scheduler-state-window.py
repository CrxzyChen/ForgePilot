"""Explain observed deadlines from exact frame-owned Chromium state snapshots."""
from pathlib import Path
import collections
import copy
import hashlib
import json
import sys

read = lambda p: json.loads(Path(p).read_text(encoding="utf-8-sig"))
sha = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()


def immediate_branch(major, minor):
    abort = (major["layer_tree_frame_sink_state"] == "LAYER_TREE_FRAME_NONE"
             or not minor["visible"] or minor["begin_frame_source_paused"])
    if abort and not minor["has_pending_tree"]:
        return "ABORT"
    # Zero outstanding submits establishes no ACK throttle independent of
    # NoCompositorFrameAcks / disable_frame_rate_limit configuration.
    if minor["pending_submit_frames"]:
        return "UNKNOWN_ACK_CONFIGURATION"
    if minor["processing_animation_worklets_for_active_tree"]:
        return "WAIT_ANIMATION_WORKLET"
    if minor["active_tree_needs_first_draw"]:
        return "ACTIVE_TREE_FIRST_DRAW"
    if not minor["needs_redraw"]:
        return "NO_REDRAW"
    wait_for_main = major["begin_main_frame_state"] != "BEGIN_MAIN_FRAME_IDLE" or minor["has_pending_tree"]
    if not wait_for_main:
        return "NO_PENDING_MAIN_OR_TREE"
    if minor["tree_priority"] == "TREE_PRIORITY_SMOOTHNESS_TAKES_PRIORITY":
        return "IMPL_LATENCY_PRIORITY"
    return "WAIT_PENDING_MAIN_OR_TREE"


def analyze(trace, browser, flow):
    pid = browser["clock"]["renderer"]["pid"]
    events = [e for e in trace["traceEvents"] if e["pid"] == pid]
    states = [e for e in events if e["name"] == "SchedulerStateMachine"]
    rows = []
    for frame in flow["joined"]:
        source = frame["beginFrame"]["source_id"]
        sequence = frame["beginFrame"]["sequence_number"]
        begins = [e for e in events if e["name"] == "Scheduler::BeginImplFrame"
                  and e["args"]["args"]["sequence_number"] == sequence]
        assert len(begins) == 1
        begin = begins[0]
        deadlines = [e for e in events if e["name"] == "Scheduler::ScheduleBeginImplFrameDeadline"
                     and e["tid"] == begin["tid"] and begin["ts"] <= e["ts"] < begin["ts"]+begin["dur"]]
        assert len(deadlines) == 1
        deadline = deadlines[0]
        owned = []
        for event in states:
            state = event["args"]["cc_scheduler_state"]
            args = state["begin_impl_frame_args"].get("last_args")
            if event["tid"] == begin["tid"] and args and (args["source_id"], args["sequence_number"]) == (source, sequence):
                assert args["frame_time_us"] == begin["args"]["args"]["frame_time_us"]
                owned.append(event)
        terminal = [e for e in owned
                    if begin["ts"] <= e["ts"] and e["ts"]+e["dur"] <= deadline["ts"]
                    and e["args"]["cc_scheduler_state"]["state_machine"]["major_state"]["next_action"] == "CC_SCHEDULER_ACTION_V2_NONE"
                    and e["args"]["cc_scheduler_state"]["state_machine"]["major_state"]["begin_impl_frame_state"] == "BEGIN_IMPL_FRAME_INSIDE_BEGIN_FRAME"]
        assert len(terminal) == 1, (sequence, "Missing or ambiguous terminal snapshot")
        snapshot = terminal[0]
        state = snapshot["args"]["cc_scheduler_state"]
        machine = state["state_machine"]
        major, minor = machine["major_state"], machine["minor_state"]
        assert minor["did_send_begin_main_frame_for_current_frame"]
        assert minor["last_frame_number_begin_main_frame_sent"] == minor["current_frame_number"]
        draws = [e for e in owned
                 if e["args"]["cc_scheduler_state"]["state_machine"]["major_state"]["next_action"] == "CC_SCHEDULER_ACTION_V2_DRAW_IF_POSSIBLE"]
        assert len(draws) == 1
        draw = draws[0]
        draw_state = draw["args"]["cc_scheduler_state"]
        dm = draw_state["state_machine"]
        assert deadline["ts"] <= draw["ts"]
        assert dm["major_state"]["begin_impl_frame_state"] == "BEGIN_IMPL_FRAME_INSIDE_DEADLINE"
        assert dm["minor_state"]["current_frame_number"] == minor["current_frame_number"]
        assert dm["minor_state"]["commit_count"] == minor["commit_count"]
        assert dm["minor_state"]["active_tree_needs_first_draw"] == minor["active_tree_needs_first_draw"]
        after = [e for e in owned if e["ts"] >= draw["ts"]+draw["dur"]
                 and e["args"]["cc_scheduler_state"]["state_machine"]["major_state"]["begin_impl_frame_state"] == "BEGIN_IMPL_FRAME_INSIDE_DEADLINE"
                 and e["args"]["cc_scheduler_state"]["state_machine"]["major_state"]["next_action"] == "CC_SCHEDULER_ACTION_V2_NONE"]
        assert len(after) == 1
        am = after[0]["args"]["cc_scheduler_state"]["state_machine"]["minor_state"]
        assert am["current_frame_number"] == minor["current_frame_number"]
        assert not am["active_tree_needs_first_draw"] and am["did_submit_in_last_frame"]
        assert am["commit_count"] == minor["commit_count"]
        branch = immediate_branch(major, minor)
        if branch in ["ACTIVE_TREE_FIRST_DRAW", "ABORT", "NO_PENDING_MAIN_OR_TREE", "IMPL_LATENCY_PRIORITY"]:
            assert deadline["args"]["deadline mode"] == "BeginImplFrameDeadlineMode::IMMEDIATE"
            assert draw_state["deadline_mode"] == "DEADLINE_MODE_IMMEDIATE"
        else:
            raise AssertionError(("Observed IMMEDIATE not explained", branch))
        rows.append(dict(
            gpu=frame["gpu"], browserFrame=frame["browserFrame"], source=source, sequence=sequence,
            currentFrame=minor["current_frame_number"], branch=branch,
            decisionSnapshot=dict(ts=snapshot["ts"], duration=snapshot["dur"], major=major, minor=minor),
            deadline=dict(ts=deadline["ts"], **deadline["args"]),
            draw=dict(ts=draw["ts"], duration=draw["dur"]),
            afterDraw=dict(ts=after[0]["ts"], minor=am),
            mainThreadFast=minor["critical_begin_main_frame_to_activate_is_fast"],
            postRenderParts=frame["parts"],
        ))
    assert len(rows) == flow["joinedFrames"]
    return dict(rows=rows, joinedFrames=len(rows), snapshots=len(states),
                branches=dict(collections.Counter(r["branch"] for r in rows)),
                mainThreadFast=sum(r["mainThreadFast"] for r in rows),
                priorities=dict(collections.Counter(r["decisionSnapshot"]["minor"]["tree_priority"] for r in rows)),
                pendingMainStates=dict(collections.Counter(r["decisionSnapshot"]["major"]["begin_main_frame_state"] for r in rows)))


if __name__ == "__main__":
    folder = Path(sys.argv[1]).resolve().parent
    trace = read(folder/"complete-frame-trace.json")
    browser = read(folder/"complete-frame-analysis.json")
    flow = read(folder/"viz-frame-flow.json")
    result = analyze(trace, browser, flow)
    controls = []
    first = result["rows"][0]
    for name in ["missing-terminal", "wrong-source", "wrong-sequence", "wrong-frame-number", "wrong-commit",
                 "unexplained-worklet", "not-cleared-after-draw", "wrong-deadline-mode"]:
        modified = copy.deepcopy(trace)
        event = next(e for e in modified["traceEvents"]
                     if e["name"] == "SchedulerStateMachine" and e["ts"] == first["decisionSnapshot"]["ts"])
        state = event["args"]["cc_scheduler_state"]
        if name == "missing-terminal":
            modified["traceEvents"].remove(event)
        elif name == "wrong-source":
            state["begin_impl_frame_args"]["last_args"]["source_id"] = -1
        elif name == "wrong-sequence":
            state["begin_impl_frame_args"]["last_args"]["sequence_number"] = -1
        elif name == "wrong-frame-number":
            state["state_machine"]["minor_state"]["current_frame_number"] += 1
        elif name == "wrong-commit":
            state["state_machine"]["minor_state"]["commit_count"] += 1
        elif name == "unexplained-worklet":
            state["state_machine"]["minor_state"]["processing_animation_worklets_for_active_tree"] = True
        elif name == "not-cleared-after-draw":
            next(e for e in modified["traceEvents"] if e["name"] == "SchedulerStateMachine"
                 and e["ts"] == first["afterDraw"]["ts"])["args"]["cc_scheduler_state"]["state_machine"]["minor_state"]["active_tree_needs_first_draw"] = True
        elif name == "wrong-deadline-mode":
            next(e for e in modified["traceEvents"] if e["name"] == "Scheduler::ScheduleBeginImplFrameDeadline"
                 and e["ts"] == first["deadline"]["ts"])["args"]["deadline mode"] = "BeginImplFrameDeadlineMode::LATE"
        try:
            analyze(modified, browser, flow)
        except AssertionError:
            controls.append(name)
        else:
            raise AssertionError(name)
    major = copy.deepcopy(first["decisionSnapshot"]["major"])
    minor = copy.deepcopy(first["decisionSnapshot"]["minor"])
    minor["active_tree_needs_first_draw"] = False
    assert immediate_branch(major, minor) == "WAIT_PENDING_MAIN_OR_TREE"
    minor["tree_priority"] = "TREE_PRIORITY_SMOOTHNESS_TAKES_PRIORITY"
    assert immediate_branch(major, minor) == "IMPL_LATENCY_PRIORITY"
    minor["active_tree_needs_first_draw"] = True
    assert immediate_branch(major, minor) == "ACTIVE_TREE_FIRST_DRAW"
    contract = Path("docs/development/contracts/N08-SCHEDULER-STATE-WINDOW.json").resolve()
    method = read(contract)["methodRecord"]
    sources = read(method)["upstream"]
    record = dict(
        identity="n08-scheduler-state-analysis/1",
        status="IMMEDIATE_EXPLAINED_BY_UNDRAWN_PREVIOUS_ACTIVE_TREE",
        qualification="NOT_RUN", **result, negativeControls=controls, branchOrderControls=3,
        limitations=[
            "Bounded instrumented diagnostic, not input or sustained frame qualification.",
            "This identifies the current immediate-deadline branch, not the original event that entered this state.",
            "Active-tree draw-before-next-activation protects Chromium frame delivery; do not bypass it with renderer flags.",
            "Counterfactual branch checks are analyzer tests, not evidence that an application scheduling intervention will recover latency.",
            "No production scheduling, synchronization, fixed ticks, workload or no-flicker settings changed.",
        ],
        hashes={str(p): sha(p) for p in [Path(__file__).resolve(), folder/"complete-frame-trace.json",
                                       folder/"complete-frame-analysis.json", folder/"viz-frame-flow.json",
                                       contract, Path(method)] + [Path(r["path"]) for r in sources]},
    )
    with (folder/"scheduler-state-analysis.json").open("x", encoding="utf-8") as stream:
        json.dump(record, stream, indent=2)
        stream.write("\n")
    print(json.dumps({k: v for k, v in record.items() if k not in ["rows", "hashes"]}))
