"""Keep zero-frame feedback unassociated; never join it to an authoritative frame."""
from pathlib import Path
import hashlib
import json
import subprocess
import sys
import tempfile

root = Path(__file__).resolve().parents[2]
folder = Path(sys.argv[1]).resolve().parent
derived = Path(tempfile.mkdtemp(prefix="frame-drain-analysis-v2-", dir=root/"artifacts/engine-product/N08"))
sha = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()
changes = []


def adapt(name, edits):
    source = root/"scripts/engine-product"/name
    text = source.read_text(encoding="utf-8")
    for before, after in edits:
        assert text.count(before) == 1, (name, before)
        text = text.replace(before, after)
    output = derived/name
    output.write_text(text, encoding="utf-8")
    changes.append(dict(source=str(source), sourceSha256=sha(source), derived=str(output),
                        derivedSha256=sha(output), edits=edits))
    return output


gpu = adapt("analyze-main-frame-gpu.py", [
    ("==128 and probe['created']==probe['deleted']==512", "==32 and probe['created']==probe['deleted']==128"),
    ("ALL128_MAIN_FRAMES", "ALL32_MAIN_FRAMES"),
    ("frames=128,intervals=512", "frames=32,intervals=128"),
    ("main-frame-gpu-analysis.json", "main-frame-gpu-analysis-drain-v2.json"),
])
zero_check = '''
zero = copy.deepcopy(trace)
zero_event = next(e for e in zero["traceEvents"] if e["name"] == "AnimationFrame::Presentation" and e["args"]["id"] == target)
zero_event["args"]["begin_frame_id"] = dict(source_id=0, sequence_number=0)
zero_result = analyze(raw, probe, seal, zero)
assert zero_result["joinedFrames"] == result["joinedFrames"]-1
assert any(r["id"] == target and r.get("reason") == "ZERO_FRAME_PRESENTATION" for r in zero_result["missingFeedback"])
foreign = copy.deepcopy(trace)
next(e for e in foreign["traceEvents"] if e["name"] == "AnimationFrame::Presentation" and e["args"]["id"] == target)["args"]["begin_frame_id"]["source_id"] = -1
try:
    analyze(raw, probe, seal, foreign)
except AssertionError:
    pass
else:
    raise AssertionError("foreign-nonzero-source")
'''
browser = adapt("analyze-complete-frame-window.py", [
    ('Path("scripts/engine-product/analyze-main-frame-gpu.py").resolve()', repr(str(gpu))),
    ('== [0, 128]', '== [0, 32]'),
    ('128 warm instrumented GPU frames', '32 warm instrumented GPU frames'),
    ('        assert first_id["source_id"] == last_id["source_id"]',
     '        if last_id == dict(source_id=0, sequence_number=0):\n'
     '            missing.append(dict(id=ident, begin=start["ts"], end=end["ts"], feedback=present["ts"], reason="ZERO_FRAME_PRESENTATION"))\n'
     '            continue\n'
     '        assert first_id["source_id"] == last_id["source_id"]'),
    ('paths = [folder / name for name in', zero_check+'\npaths = [folder / name for name in'),
    ('negativeControls=controls, missingFeedbackControl=True,',
     'negativeControls=controls, missingFeedbackControl=True, zeroFrameFeedbackControl=True, foreignSourceControl=True,'),
    ('complete-frame-analysis.json', 'complete-frame-analysis-drain-v2.json'),
])
intervention = adapt("analyze-frame-drain-window.py", [
    ('root = Path(__file__).resolve().parents[2]', 'root = Path('+repr(str(root))+')'),
    ('    subprocess.run([sys.executable, str(root/"scripts/engine-product/analyze-viz-frame-window.py"),\n'
     '                    str(folder/"result.json")], cwd=root, check=True, stdout=subprocess.DEVNULL)', ''),
    ('    browser = read(folder/"complete-frame-analysis.json")',
     '    browser = read(folder/"complete-frame-analysis-drain-v2.json")'),
    ('folder/"complete-frame-analysis.json",', 'folder/"complete-frame-analysis-drain-v2.json",'),
    ('frame-drain-analysis.json', 'frame-drain-analysis-v2.json'),
])
for analyzer in [gpu, browser, intervention]:
    subprocess.run([sys.executable, str(analyzer), str(folder/"result.json")], cwd=root, check=True,
                   stdout=subprocess.DEVNULL if analyzer != intervention else None)
record = dict(identity="n08-frame-drain-zero-feedback-adapter/1",
              expectedFrames=32, expectedQueries=128, changes=changes,
              reason="A zero source+sequence feedback is retained as unassociated, never matched to a GPU/main frame. Nonzero foreign sources still fail.",
              hashes={str(p): sha(p) for p in [Path(__file__).resolve(),
                      root/"docs/development/contracts/N08-FRAME-DRAIN-WINDOW.json"]})
with (folder/"frame-drain-analysis-v2-adapter.json").open("x", encoding="utf-8") as stream:
    json.dump(record, stream, indent=2)
    stream.write("\n")
