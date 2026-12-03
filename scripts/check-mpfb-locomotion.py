"""Blender background check for a Studio-generated character. Pass its output directory,
then the JSON evidence path, after "--". Reads the edited rig and the exported GLB."""
import json
import math
from pathlib import Path
import struct
import sys

import bpy
from mathutils import Vector


def measure(rig, clip, side):
    scene = bpy.context.scene
    rig.animation_data.action = bpy.data.actions[clip["name"]]
    bones = rig.pose.bones
    foot = bones["foot." + side]
    rest = foot.bone.head_local
    leg = sum((rig.data.bones["upperleg01." + s].head_local -
               rig.data.bones["foot." + s].head_local).length for s in ("L", "R")) / 2
    heel = Vector((rest.x, rest.y + .041 * leg, 0))
    toe = Vector((rest.x, rig.data.bones["toe1-2." + side].tail_local.y, 0))
    end = round(scene.render.fps * clip["durationSeconds"])
    stride, stance = clip["cycleDistanceMeters"], clip["stanceFraction"]
    samples, flex, swing_heights, ends = {}, [], [], []
    for i in range(end * 4 + 1):
        frame = i / 4
        scene.frame_set(int(frame), subframe=frame % 1)
        phase = frame / end + (.5 if side == "R" else 0)
        t = (phase % 1) / stance
        movement = Vector((0, -stride * frame / end, 0))
        matrix = rig.matrix_world @ foot.matrix @ foot.bone.matrix_local.inverted()
        if t <= 1:
            segment = int(phase), ("heel" if t < .18 else "toe")
            point = matrix @ (heel if t < .18 else toe) + movement
            samples.setdefault(segment, []).append(point.copy())
        else:
            swing_heights.append(min((matrix @ toe).z, (matrix @ heel).z))
        knee = bones["lowerleg01." + side].head
        upper = knee - bones["upperleg01." + side].head
        lower = foot.head - knee
        flex.append(math.degrees(upper.angle(lower)))
        for bone in rig.pose.bones:
            assert all(math.isfinite(value) for row in bone.matrix for value in row), bone.name
        if frame in (0, end):
            ends.append([bone.matrix.copy() for bone in rig.pose.bones])
    drift = max((p - group[0]).length for group in samples.values() for p in group)
    sole_height_error = max(abs(p.z) for group in samples.values() for p in group)
    seam = max(abs(a[i][j] - b[i][j]) for a, b in zip(*ends) for i in range(4) for j in range(4))
    return {"supportSamples": sum(map(len, samples.values())), "groundDriftMeters": drift,
            "soleHeightErrorMeters": sole_height_error, "swingClearanceMeters": max(swing_heights),
            "kneeFlexDegrees": [min(flex), max(flex)], "loopMatrixError": seam}


def check(folder):
    recipe = json.loads((folder / "recipe.json").read_text(encoding="utf-8"))
    clips = {clip["name"]: clip for clip in recipe["clips"]}
    legacy = {"eye_blink_test", "eye_gaze_test", "gentle_expression_test", "idle_with_face"}
    expected = legacy | ({"walk", "run"} if recipe["spec"].get("locomotion") else set())
    assert set(clips) == expected
    with (folder / "character.glb").open("rb") as handle:
        header = handle.read(20)
        assert header[:4] == b"glTF" and header[16:20] == b"JSON"
        gltf = json.loads(handle.read(struct.unpack_from("<I", header, 12)[0]))
    assert {action["name"] for action in gltf["animations"]} == expected
    bpy.ops.wm.open_mainfile(filepath=str(folder / "source.blend"))
    rig = next(obj for obj in bpy.context.scene.objects if obj.type == "ARMATURE")
    assert {track.strips[0].action.name for track in rig.animation_data.nla_tracks} == expected
    for track in rig.animation_data.nla_tracks:
        track.mute = True
    gait = {name: {side: measure(rig, clips[name], side) for side in ("L", "R")}
            for name in ("walk", "run") if name in clips}
    return {"clips": sorted(expected), "gait": gait}


if __name__ == "__main__":
    source, evidence = map(Path, sys.argv[sys.argv.index("--") + 1:])
    result = check(source.resolve())
    evidence.write_text(json.dumps(result, indent=2), encoding="utf-8")
    for feet in result["gait"].values():
        for data in feet.values():
            assert data["supportSamples"] >= 30
            assert data["groundDriftMeters"] < .004 and data["soleHeightErrorMeters"] < .004, data
            assert data["swingClearanceMeters"] > .045, data
            assert data["kneeFlexDegrees"][1] - data["kneeFlexDegrees"][0] > 24, data
            assert data["loopMatrixError"] < 1e-4, data
