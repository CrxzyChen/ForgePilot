"""Optional authoring-only MPFB adapter, launched by Studio in an isolated Blender.

The request is data, never Python. No network, package installation, user preference
save, or project-authority mutation occurs here. The editable source is retained;
only the export duplicate freezes the character's static modelling targets.
"""

import hashlib
import importlib
import json
import math
from pathlib import Path
import sys
import traceback

import bpy
from mathutils import Quaternion, Vector


PROTOCOL = "external-character/1"
RECIPE = "mpfb-character/1"
ADAPTER = "studio-mpfb-bone-character/1"
PARAMETERS = ("gender", "age", "height", "weight", "muscle")
EXPECTED_MPFB = "2.0.18"


def write_json(path, value):
    temporary = path.with_suffix(path.suffix + ".tmp")
    temporary.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    temporary.replace(path)


def read_request():
    args = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    if len(args) != 1:
        raise ValueError("EXTERNAL_ART_REQUEST_INVALID: expected one request JSON file")
    request_path = Path(args[0]).resolve(strict=True)
    if request_path.stat().st_size > 65536:
        raise ValueError("EXTERNAL_ART_REQUEST_INVALID: request exceeds 64 KiB")
    request = json.loads(request_path.read_text(encoding="utf-8"))
    if request.get("version") != PROTOCOL or request.get("operation") not in ("probe", "generate"):
        raise ValueError("EXTERNAL_ART_REQUEST_INVALID: unsupported version or operation")
    output = Path(request["outputDirectory"]).resolve(strict=True)
    if not output.is_dir():
        raise ValueError("EXTERNAL_ART_REQUEST_INVALID: allocated output directory missing")
    return request, output


def load_mpfb(request):
    addon_path = Path(request["mpfbAddonPath"]).resolve(strict=True)
    assets_path = Path(request["mpfbAssetsPath"]).resolve(strict=True)
    if not (addon_path / "__init__.py").is_file() or not (addon_path / "blender_manifest.toml").is_file():
        raise ValueError("EXTERNAL_ART_MPFB_INVALID: select the extracted MPFB extension directory")
    if not addon_path.name.isidentifier():
        raise ValueError("EXTERNAL_ART_MPFB_INVALID: extension directory must have a Python identifier name")
    if bpy.app.version < (4, 2, 0):
        raise ValueError("EXTERNAL_ART_BLENDER_VERSION: MPFB requires Blender 4.2 or later")
    bpy.context.preferences.use_preferences_save = False
    repo = bpy.context.preferences.extensions.repos.new(
        name="Studio External Art", module="studio_external", custom_directory=str(addon_path.parent)
    )
    package = "bl_ext." + repo.module + "." + addon_path.name
    import addon_utils
    # This enables only the process-local preference entry. Preferences are never
    # saved, and the host launches Blender with isolated user-resource directories.
    module = addon_utils.enable(package, default_set=True, persistent=False)
    if module is None:
        raise RuntimeError("EXTERNAL_ART_MPFB_LOAD_FAILED: extension could not be enabled")
    version = ".".join(str(part) for part in module.VERSION)
    if version != EXPECTED_MPFB:
        raise ValueError("EXTERNAL_ART_MPFB_VERSION: expected " + EXPECTED_MPFB + ", found " + version)
    preferences = bpy.context.preferences.addons[package].preferences
    preferences.mpfb_second_root = str(assets_path)
    preferences.mh_auto_user_data = False
    location = importlib.import_module(package + ".services.locationservice").LocationService
    location.update_second_root()
    return package, version, assets_path


def service(package, module, symbol):
    return getattr(importlib.import_module(package + ".services." + module), symbol)


def available_assets(asset_service):
    required = {
        "maleSkin": ("skins", "young_asian_male.mhmat"),
        "femaleSkin": ("skins", "young_asian_female.mhmat"),
        "eyes": ("eyes", "low-poly.mhclo"),
        "eyebrows": ("eyebrows", "eyebrow001.mhclo"),
        "eyelashes": ("eyelashes", "eyelashes01.mhclo"),
        "tongue": ("tongue", "tongue01.mhclo"),
        "teeth": ("teeth", "teeth_base.mhclo"),
        "hair": ("hair", "short01.mhclo"),
        "clothes": ("clothes", "male_casualsuit01.mhclo"),
        "shoes": ("clothes", "shoes02.mhclo"),
    }
    found = {key: asset_service.find_asset_absolute_path(name, asset_subdir=folder)
             for key, (folder, name) in required.items()}
    return found


def validate_spec(value):
    if not isinstance(value, dict) or value.get("version") != RECIPE:
        raise ValueError("EXTERNAL_ART_RECIPE_INVALID: unsupported character recipe")
    name = value.get("name")
    if not isinstance(name, str) or not 1 <= len(name.strip()) <= 80:
        raise ValueError("EXTERNAL_ART_RECIPE_INVALID: character name must contain 1–80 characters")
    for key in PARAMETERS:
        number = value.get(key)
        if isinstance(number, bool) or not isinstance(number, (float, int)) or not math.isfinite(number) or not 0 <= number <= 1:
            raise ValueError("EXTERNAL_ART_RECIPE_INVALID: " + key + " must be in [0,1]")
    if "locomotion" in value and value["locomotion"] != "walk-run/1":
        raise ValueError("EXTERNAL_ART_RECIPE_INVALID: unsupported locomotion preset")
    return {"version": RECIPE, "name": name.strip(), **{key: float(value[key]) for key in PARAMETERS},
            **({"locomotion": value["locomotion"]} if "locomotion" in value else {})}


def asset_hashes(paths):
    result = {}
    reference_keys = {"obj_file", "material", "vertexboneweights_file", "diffuseTexture",
                      "normalmapTexture", "bumpmapTexture", "displacementmapTexture",
                      "specularmapTexture", "transparencymapTexture", "aomapTexture"}
    for key, path in paths.items():
        if not path:
            continue
        source = Path(path).resolve(strict=True)
        pending = [source]
        visited = set()
        files = []
        while pending:
            dependency = pending.pop()
            if dependency in visited:
                continue
            visited.add(dependency)
            payload = dependency.read_bytes()
            files.append({"file": dependency.name, "sha256": hashlib.sha256(payload).hexdigest(), "bytes": len(payload)})
            if dependency.suffix in (".mhclo", ".mhmat"):
                for line in payload.decode("utf-8-sig").splitlines():
                    pair = line.strip().split(maxsplit=1)
                    if len(pair) == 2 and pair[0] in reference_keys:
                        referenced = (dependency.parent / pair[1]).resolve()
                        if not referenced.is_file():
                            raise ValueError("EXTERNAL_ART_ASSET_DEPENDENCY_MISSING: " + dependency.name + ": " + pair[1])
                        pending.append(referenced)
        result[key] = {"entry": source.name, "files": sorted(files, key=lambda item: item["file"])}
    return result


def asset_licenses(paths, package):
    # Use the asset declarations, not the extension's GPL software license.
    # An arbitrary user-supplied asset root must never inherit the core-pack label.
    addon = Path(importlib.import_module(package).__file__).parent
    declarations = [Path(path) for path in paths.values() if path]
    declarations.extend((addon / "data/3dobjs/base.obj", addon / "data/rigs/standard/weights.default.json"))
    for path in declarations:
        with path.open("r", encoding="utf-8-sig") as handle:
            header = handle.read(2048)
        if "CC0" not in header:
            return []
    return ["CC0-1.0"]


def world_rotation(bone, axis, radians):
    # Express an armature-space rotation in the bone's own rest coordinate frame.
    local_axis = bone.bone.matrix_local.to_3x3().inverted() @ Vector(axis)
    return Quaternion(local_axis.normalized(), radians)


def reset_pose(rig):
    for bone in rig.pose.bones:
        bone.rotation_mode = "QUATERNION"
        bone.rotation_quaternion = (1, 0, 0, 0)
        bone.location = (0, 0, 0)
        bone.scale = (1, 1, 1)


def apply_face(rig, blink=0.0, gaze_x=0.0, gaze_y=0.0, smile=0.0):
    for side in ("L", "R"):
        eye = rig.pose.bones["eye." + side]
        eye.rotation_quaternion = world_rotation(eye, (0, 0, 1), gaze_x) @ world_rotation(eye, (1, 0, 0), gaze_y)
        upper = rig.pose.bones["orbicularis03." + side]
        lower = rig.pose.bones["orbicularis04." + side]
        # Native MPFB lid bones pivot at the eye centre. Compute their rest
        # elevation from actual fitted bones instead of assuming a fixed face size.
        up = upper.bone.tail_local - upper.bone.head_local
        down = lower.bone.tail_local - lower.bone.head_local
        upper_angle = math.atan2(up.z, -up.y)
        lower_angle = math.atan2(down.z, -down.y)
        closure_angle = lower_angle * 0.65 + upper_angle * 0.35
        upper.rotation_quaternion = world_rotation(upper, (1, 0, 0), (upper_angle - closure_angle) * blink)
        lower.rotation_quaternion = world_rotation(lower, (1, 0, 0), (lower_angle - closure_angle) * blink)
        if smile:
            corner = rig.pose.bones["oris03." + side]
            world_delta = Vector(((1 if side == "L" else -1) * 0.0012, 0.0002, 0.0015)) * smile
            corner.location = corner.bone.matrix_local.to_3x3().inverted() @ world_delta


def interpolate_keys(time, keys):
    for index in range(1, len(keys)):
        right_t, right_value = keys[index]
        left_t, left_value = keys[index - 1]
        if time <= right_t:
            factor = max(0.0, min(1.0, (time - left_t) / (right_t - left_t)))
            factor = factor * factor * (3 - 2 * factor)
            return left_value + (right_value - left_value) * factor
    return keys[-1][1]


def retain_action(rig, action, end_frame):
    track = rig.animation_data.nla_tracks.new()
    track.name = action.name
    strip = track.strips.new(action.name, 0, action)
    strip.action_frame_start = 0
    strip.action_frame_end = end_frame
    track.mute = True
    action.use_fake_user = True


def gait_foot(phase, stance, stride, leg, heel, toe, running):
    # +Y is rearward in the MPFB armature. During support the in-place sole
    # moves rearward at the same constant speed as the controller moves forward.
    half_step = stride * stance / 2
    toe_off = math.radians(31 if running else 24)
    contact = math.radians(-7 if running else -13)
    if phase < stance:
        t = phase / stance
        pitch = interpolate_keys(t, [(0, contact), (.18, 0), (.72, 0), (1, toe_off)])
        return -half_step + stride * phase, 0, pitch, heel if t < .18 else toe
    t = (phase - stance) / (1 - stance)
    smooth = t * t * (3 - 2 * t)
    # Cubic Hermite with the support velocity at both ends, avoiding foot pops.
    y = half_step - 2 * half_step * smooth + stride * (1 - stance) * t * (1 - t) * (1 - 2 * t)
    lift = (.20 if running else .105) * leg * math.sin(math.pi * t) ** 2
    pitch = interpolate_keys(t, [(0, toe_off), (.27, toe_off * 1.12), (.72, contact * .65), (1, contact)])
    return y, lift, pitch, toe + (heel - toe) * smooth


def aim_gait_leg(rig, side, root_shift, target, pitch):
    # MPFB divides each long limb into two aligned deform bones. Rotating the
    # first bone in each pair carries its fitted twist segments without a stretch.
    thigh, shin, foot = [rig.pose.bones[name + "." + side] for name in ("upperleg01", "lowerleg01", "foot")]
    hip, knee, ankle = (bone.bone.head_local for bone in (thigh, shin, foot))
    upper, lower = knee - hip, ankle - knee
    reach = target - (hip + root_shift)
    ray = reach.normalized()
    distance = min(upper.length + lower.length - 1e-7,
                   max(abs(upper.length - lower.length) + 1e-7, reach.length))
    along = (upper.length_squared - lower.length_squared + distance * distance) / (2 * distance)
    pole = Vector((.045 if side == "L" else -.045, -1, 0))
    pole = (pole - ray * pole.dot(ray)).normalized()
    upper_target = along * ray + math.sqrt(max(0, upper.length_squared - along * along)) * pole
    lower_target = distance * ray - upper_target
    thigh_delta = upper.rotation_difference(upper_target)
    shin_delta = (thigh_delta @ lower).rotation_difference(lower_target) @ thigh_delta
    foot_delta = Quaternion((1, 0, 0), pitch)
    parent = Quaternion()
    for bone, delta in ((thigh, thigh_delta), (shin, shin_delta), (foot, foot_delta)):
        rest = bone.bone.matrix_local.to_quaternion()
        bone.rotation_quaternion = (rest.inverted() @ parent.inverted() @ delta @ rest).normalized()
        parent = delta
    return [thigh, shin, foot]


def make_gait_cycle(rig, kind, fps):
    running = kind == "run"
    end = 22 if running else 32
    stance = .41 if running else .61
    hips = [rig.data.bones["upperleg01." + side].head_local for side in ("L", "R")]
    ankles = [rig.data.bones["foot." + side].head_local for side in ("L", "R")]
    leg = sum((hip - ankle).length for hip, ankle in zip(hips, ankles)) / 2
    stride = leg * (2.18 if running else 1.36)
    action = bpy.data.actions.new(kind)
    rig.animation_data.action = action
    reset_pose(rig)
    root = rig.pose.bones["root"]
    # Mid-frame samples preserve the heel/toe trajectories between presentation
    # frames, including when the game changes playback speed.
    for sample in range(2 * end + 1):
        frame = sample / 2
        phase = (frame % end) / end
        angle = phase * math.tau
        drop = (-.159 - .038 * math.cos(2 * angle - .80 * math.pi)) if running else (-.084 - .022 * math.cos(2 * angle))
        shift = Vector((leg * (.019 if running else .029) * math.sin(angle), 0, leg * drop))
        root.location = root.bone.matrix_local.to_3x3().inverted() @ shift
        root.keyframe_insert(data_path="location", frame=frame)
        chest = rig.pose.bones["spine02"]
        chest.rotation_quaternion = (world_rotation(chest, (0, 0, 1), (.13 if running else .075) * math.cos(angle))
                                     @ world_rotation(chest, (1, 0, 0), (.11 if running else .032) + .016 * math.sin(2 * angle))
                                     @ world_rotation(chest, (0, 1, 0), -.025 * math.sin(angle)))
        head = rig.pose.bones["head"]
        head.rotation_quaternion = (world_rotation(head, (0, 0, 1), -.045 * math.cos(angle))
                                    @ world_rotation(head, (1, 0, 0), -.018 * math.sin(2 * angle)))
        moving = [chest, head]
        for i, side in enumerate(("L", "R")):
            sign = 1 if i == 0 else -1
            ankle = ankles[i]
            leg_phase = (phase + .5 * i) % 1
            toe = rig.data.bones["toe1-2." + side].tail_local.y - ankle.y
            y, lift, pitch, pivot = gait_foot(leg_phase, stance, stride, leg, .041 * leg, toe, running)
            target = Vector((hips[i].x + sign * .018 * leg, hips[i].y + y, ankle.z + lift))
            # Roll about the planted heel/toe at sole level rather than rotating
            # the ankle in place and driving the toe through the ground.
            arm = Vector((0, -pivot, ankle.z))
            target += Quaternion((1, 0, 0), pitch) @ arm - arm
            moving.extend(aim_gait_leg(rig, side, shift, target, pitch))
            upper = rig.pose.bones["upperarm01." + side]
            forearm = rig.pose.bones["lowerarm01." + side]
            swing = math.cos(leg_phase * math.tau - .1)
            upper.rotation_quaternion = (world_rotation(upper, (1, 0, 0), (.57 if running else .34) * swing)
                                         @ world_rotation(upper, (0, 1, 0), sign * .54))
            forearm.rotation_quaternion = world_rotation(forearm, (1, 0, 0),
                                                        (-.76 if running else -.18) + .13 * swing)
            moving.extend((upper, forearm))
        for bone in moving:
            bone.keyframe_insert(data_path="rotation_quaternion", frame=frame)
    # Direct Blender key insertion may keep Bezier handles even when the editor
    # preference is linear. In particular, easing the first ankle key slides
    # the planted heel at the loop seam. Set interpolation on this action only.
    if hasattr(action, "layers"):
        curves = (curve for layer in action.layers for strip in layer.strips
                  for bag in strip.channelbags for curve in bag.fcurves)
    else:
        curves = action.fcurves
    for curve in curves:
        for point in curve.keyframe_points:
            point.interpolation = "LINEAR"
        curve.update()
    retain_action(rig, action, end)
    return {"name": kind, "kind": "in-place-locomotion", "durationSeconds": end / fps,
            "stanceFraction": stance, "cycleDistanceMeters": stride, "speedMetersPerSecond": stride * fps / end}


def make_actions(rig, locomotion=None):
    fps = 30
    bpy.context.scene.render.fps = fps
    rig.animation_data_create()
    clips = []
    names = ("eye_blink_test", "eye_gaze_test", "gentle_expression_test", "idle_with_face")
    for name in names:
        duration = 4.0 if name != "idle_with_face" else 6.0
        action = bpy.data.actions.new(name)
        rig.animation_data.action = action
        moving = {"orbicularis03.L", "orbicularis03.R", "orbicularis04.L", "orbicularis04.R"}
        if name == "eye_gaze_test":
            moving = {"eye.L", "eye.R"}
        elif name == "gentle_expression_test":
            moving |= {"oris03.L", "oris03.R"}
        elif name == "idle_with_face":
            moving |= {"head", "spine02", "spine05"}
        static_pose = set()
        if name == "idle_with_face":
            static_pose = {part + "." + side for side in ("L", "R")
                           for part in ("upperarm01", "lowerarm01")}
            static_pose |= {f"finger{finger}-{part}.{side}" for side in ("L", "R")
                            for finger in range(2, 6) for part in (1, 2)}
        for frame in range(int(duration * fps) + 1):
            time = frame / fps
            reset_pose(rig)
            blink = interpolate_keys(time, [(0, 0), (0.8, 0), (0.90, 1), (0.96, 1), (1.14, 0), (duration, 0)])
            gaze_x = gaze_y = smile = 0.0
            if name == "eye_gaze_test":
                blink = 0
                gaze_x = interpolate_keys(time, [(0, 0), (.5, 0), (.61, -.18), (1.25, -.18), (1.37, .18), (2.03, .18), (2.14, 0), (4, 0)])
                gaze_y = interpolate_keys(time, [(0, 0), (2.25, 0), (2.36, -.10), (2.95, -.10), (3.07, .10), (3.55, .10), (3.67, 0), (4, 0)])
            elif name == "gentle_expression_test":
                smile = interpolate_keys(time, [(0, 0), (.5, 0), (1.2, 1), (2.5, 1), (3.3, 0), (4, 0)])
            elif name == "idle_with_face":
                blink = max(blink, interpolate_keys(time, [(0, 0), (4.1, 0), (4.20, 1), (4.26, 1), (4.44, 0), (6, 0)]))
                head = rig.pose.bones["head"]
                head.rotation_quaternion = world_rotation(head, (0, 0, 1), math.sin(time * math.tau / 6) * .035)
                chest = rig.pose.bones["spine02"]
                chest.rotation_quaternion = world_rotation(chest, (1, 0, 0), math.sin(time * math.tau / 3) * .006)
                waist = rig.pose.bones["spine05"]
                waist.rotation_quaternion = world_rotation(waist, (0, 1, 0), math.sin(time * math.tau / 6) * .004)
                for side, sign in (("L", 1), ("R", -1)):
                    arm = rig.pose.bones["upperarm01." + side]
                    arm.rotation_quaternion = world_rotation(arm, (0, 1, 0), sign * .55)
                    forearm = rig.pose.bones["lowerarm01." + side]
                    forearm.rotation_quaternion = world_rotation(forearm, (1, 0, 0), -.08)
                    for finger in range(2, 6):
                        for part in (1, 2):
                            rig.pose.bones[f"finger{finger}-{part}.{side}"].rotation_quaternion = Quaternion((1, 0, 0), .18 if part == 1 else .25)
            apply_face(rig, blink, gaze_x, gaze_y, smile)
            for bone_name in sorted(moving):
                bone = rig.pose.bones[bone_name]
                if bone.name.startswith("oris03."):
                    bone.keyframe_insert(data_path="location", frame=frame)
                else:
                    bone.keyframe_insert(data_path="rotation_quaternion", frame=frame)
            if frame in (0, int(duration * fps)):
                for bone_name in sorted(static_pose):
                    rig.pose.bones[bone_name].keyframe_insert(data_path="rotation_quaternion", frame=frame)
        clips.append({"name": name, "durationSeconds": duration, "kind": "bone-animation-review"})
        retain_action(rig, action, duration * fps)
    if locomotion == "walk-run/1":
        clips.extend(make_gait_cycle(rig, kind, fps) for kind in ("walk", "run"))
    rig.animation_data.action = None
    reset_pose(rig)
    bpy.context.scene.frame_set(0)
    return clips


def configure_pbr(objects_by_role):
    for role, obj in objects_by_role.items():
        for material in obj.data.materials:
            if not material:
                continue
            nodes = material.node_tree.nodes
            links = material.node_tree.links
            material["studio_export_texture_limit"] = (
                2048 if role in ("skin", "clothes") else 512 if role in ("eyebrows", "eyelashes", "teeth", "tongue") else 1024
            )
            principled = next(node for node in nodes if node.type == "BSDF_PRINCIPLED")
            alpha = principled.inputs["Alpha"]
            if role == "hair" and alpha.is_linked:
                source = alpha.links[0].from_socket
                for link in list(alpha.links):
                    links.remove(link)
                clip = nodes.new("ShaderNodeMath")
                clip.name = "Exportable alpha coverage"
                clip.operation = "GREATER_THAN"
                clip.inputs[1].default_value = .35
                links.new(source, clip.inputs[0])
                links.new(clip.outputs[0], alpha)
            elif role not in ("eyebrows", "eyelashes"):
                for link in list(alpha.links):
                    links.remove(link)
                alpha.default_value = 1.0
            if role == "hair":
                principled.inputs["Roughness"].default_value = .85
            elif role == "shoes":
                principled.inputs["Roughness"].default_value = .7
            elif role == "eyes":
                principled.inputs["Roughness"].default_value = .3


def prepare_export_materials(objects):
    images = {}
    for obj in objects:
        if obj.type != "MESH":
            continue
        for material in obj.data.materials:
            if material and material.use_nodes:
                for node in material.node_tree.nodes:
                    if node.type == "TEX_IMAGE" and node.image:
                        images[node.image] = max(images.get(node.image, 0), material.get("studio_export_texture_limit", 2048))
    resized = []
    for image, maximum in images.items():
        width, height = image.size
        if max(width, height) > maximum:
            scale = maximum / max(width, height)
            image.scale(max(1, round(width * scale)), max(1, round(height * scale)))
            resized.append({"image": image.name, "from": [width, height], "to": list(image.size)})
        image.pack()
    return resized


def measure_skin_influence_reduction(objects, rig):
    bone_names = set(rig.data.bones.keys())
    result = []
    for obj in objects:
        if obj.type != "MESH":
            continue
        bone_groups = {group.index for group in obj.vertex_groups if group.name in bone_names}
        discarded = []
        for vertex in obj.data.vertices:
            weights = sorted((group.weight for group in vertex.groups if group.group in bone_groups and group.weight > 0), reverse=True)
            if len(weights) > 4:
                discarded.append(sum(weights[4:]) / sum(weights))
        if discarded:
            discarded.sort()
            result.append({"mesh": obj.name, "affectedVertices": len(discarded),
                           "vertexCount": len(obj.data.vertices), "maxDiscardedWeight": discarded[-1],
                           "p95DiscardedWeight": discarded[min(len(discarded)-1, int(len(discarded)*.95))]})
    return result


def generate(request, output, package, version, assets):
    spec = validate_spec(request.get("spec"))
    human = service(package, "humanservice", "HumanService")
    target = service(package, "targetservice", "TargetService")
    exporter = service(package, "exportservice", "ExportService")
    objects = service(package, "objectservice", "ObjectService")
    asset_service = service(package, "assetservice", "AssetService")
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)
    macro = target.get_default_macro_info_dict()
    macro.update({key: spec[key] for key in PARAMETERS})
    macro["race"] = {"asian": 1.0, "african": 0.0, "caucasian": 0.0}
    base = human.create_human(macro_detail_dict=macro)
    base.name = spec["name"] + ".body"
    assets["skin"] = assets["maleSkin"] if spec["gender"] >= 0.5 else assets["femaleSkin"]
    human.set_character_skin(assets["skin"], base, skin_type="GAMEENGINE", material_instances=False)
    rig = human.add_builtin_rig(base, "default")
    rig.name = spec["name"] + ".rig"
    objects_by_role = {"skin": base}
    for key, kind in (("eyes", "Eyes"), ("eyebrows", "Eyebrows"), ("eyelashes", "Eyelashes"), ("tongue", "Tongue"), ("teeth", "Teeth")):
        objects_by_role[key] = human.add_mhclo_asset(assets[key], base, asset_type=kind, subdiv_levels=0, material_type="GAMEENGINE")
    for key, kind in (
        ("hair", "Hair"),
        ("clothes", "Clothes"),
        ("shoes", "Clothes"),
    ):
        objects_by_role[key] = human.add_mhclo_asset(assets[key], base, asset_type=kind, subdiv_levels=0, material_type="GAMEENGINE")
    configure_pbr(objects_by_role)
    clips = make_actions(rig, spec.get("locomotion"))
    # Retain procedural/editable inputs in the source; the game consumes the GLB only.
    bpy.ops.file.pack_all()
    bpy.ops.wm.save_as_mainfile(filepath=str(output / "source.blend"), check_existing=False)
    export_root = exporter.create_character_copy(base, name_suffix="_export")
    export_base = objects.find_object_of_type_amongst_nearest_relatives(export_root, "Basemesh")
    export_objects = [export_root] + list(objects.get_list_of_children(export_root))
    baked = []
    for obj in export_objects:
        if obj.type == "MESH" and obj.data.shape_keys:
            keys = obj.data.shape_keys
            if keys.animation_data and (keys.animation_data.action or keys.animation_data.nla_tracks or keys.animation_data.drivers):
                raise ValueError("EXTERNAL_ART_DYNAMIC_MORPH_UNSUPPORTED: facial motion must be bone animation in this preset")
            baked.append({"object": obj.name, "targets": len(keys.key_blocks), "reason": "freeze static modelling parameters in export duplicate only"})
            target.bake_targets(obj)
    exporter.bake_modifiers_remove_helpers(export_base, bake_masks=True, bake_subdiv=False, remove_helpers=True, also_proxy=True)
    for obj in export_objects:
        if obj.type == "MESH":
            for modifier in list(obj.modifiers):
                if modifier.type == "SUBSURF":
                    obj.modifiers.remove(modifier)
            for polygon in obj.data.polygons:
                polygon.use_smooth = True
    resized = prepare_export_materials(export_objects)
    influence_reduction = measure_skin_influence_reduction(export_objects, export_root)
    bpy.ops.object.select_all(action="DESELECT")
    for obj in export_objects:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = export_root
    bpy.ops.export_scene.gltf(
        filepath=str(output / "character.glb"), check_existing=False, export_format="GLB",
        use_selection=True, export_yup=True, export_texcoords=True, export_normals=True,
        # Blender 5.2 rounds authored tangents to four decimals, which can break
        # their required orthogonality. Keep UVs/normals/normal maps; the existing
        # strict project importer prepares MikkTSpace tangent frames from them.
        export_tangents=False, export_materials="EXPORT", export_image_format="AUTO",
        export_animations=True, export_animation_mode="ACTIONS", export_frame_range=False,
        export_force_sampling=False, export_optimize_animation_size=True,
        export_optimize_animation_keep_anim_armature=False,
        export_skins=True, export_all_influences=False, export_influence_nb=4,
        export_morph=False, export_morph_animation=False, export_extras=False,
        export_cameras=False, export_lights=False, export_leaf_bone=False,
    )
    recipe = {"version": RECIPE, "adapter": ADAPTER, "spec": spec,
              "blenderVersion": bpy.app.version_string, "mpfbVersion": version,
              "preset": "asian-indoor-technician", "rig": "default",
              "materialMode": "GAMEENGINE", "assets": asset_hashes(assets),
              "materialAdjustments": {"opaque": ["skin", "clothes", "shoes", "eyes", "teeth", "tongue"],
                                      "alphaMask": {"roles": ["hair"], "cutoff": .35},
                                      "alphaBlend": ["eyebrows", "eyelashes"]},
              "staticTargetsBaked": baked, "exportTextureResizing": resized, "clips": clips,
              "tangentPreparation": "project-import-mikktspace-from-preserved-uv-normal",
              "skinInfluences": {"maximum": 4, "normalization": "four-largest-weights-normalized", "reduction": influence_reduction},
              "sourceEditable": True, "gameRuntimeDependencies": [],
              "assetLicenses": asset_licenses(assets, package)}
    write_json(output / "recipe.json", recipe)
    limitations = [("原地步行与跑步按绑定腿长生成，角色位移由游戏控制；农具握持和坡地落脚需在场景中校对。"
                    if spec.get("locomotion") else "预置骨骼审阅动作，不是完整农业工作或行走动作库。"),
                   "形体参数保留于源工程；导出副本将静态捏人形态固化，未导出运行时捏人功能。",
                   "基础衣装与发型来自 MakeHuman 核心资源，需要与项目美术参考继续比较。"]
    if influence_reduction:
        limitations.append("导出副本按现有每顶点4骨骼权重契约保留并归一最大权重；原权重保留于源工程，裁切量记录在 recipe.json。")
    return {"version": PROTOCOL, "operation": "generate", "blenderVersion": bpy.app.version_string,
            "mpfbVersion": version, "outputs": {"model": "character.glb", "source": "source.blend", "recipe": "recipe.json"},
            "clips": clips, "assetLicenses": recipe["assetLicenses"], "limitations": limitations}


def main():
    request, output = read_request()
    try:
        package, version, _ = load_mpfb(request)
        asset_service = service(package, "assetservice", "AssetService")
        assets = available_assets(asset_service)
        missing = [key for key, path in assets.items() if not path]
        if not missing:
            # MPFB otherwise accepts an absent material/image and can silently
            # produce an untextured object. Fail before starting the model.
            asset_hashes(assets)
        if request["operation"] == "probe":
            result = {"version": PROTOCOL, "operation": "probe", "blenderVersion": bpy.app.version_string,
                      "mpfbVersion": version, "assetsReady": not missing,
                      "message": "核心资源就绪" if not missing else "缺少核心资源: " + ", ".join(missing)}
        else:
            if missing:
                raise ValueError("EXTERNAL_ART_ASSET_MISSING: " + ", ".join(missing))
            result = generate(request, output, package, version, assets)
        write_json(output / "report.json", result)
        print("STUDIO_EXTERNAL_ART_RESULT " + json.dumps(result, ensure_ascii=False))
    except Exception as error:
        write_json(output / "report.json", {"version": PROTOCOL, "operation": request["operation"],
                   "error": str(error), "blenderVersion": bpy.app.version_string})
        traceback.print_exc()
        raise


if __name__ == "__main__":
    main()
