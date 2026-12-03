use super::*;
use serde_json::json;

fn wire() -> Value {
    json!({
        "schemaVersion":"1.9.0", "descriptorPath":null,
        "sourcePath":"animations/neutral.animation.json", "sourceHash":"a".repeat(64),
        "skinId":"skin:neutral", "state":{
            "schemaVersion":"1.0.0", "instanceId":"animation-instance:neutral",
            "animationId":"animation:neutral", "clipId":"clip:idle",
            "simulationTicksPerSecond":60, "anchorTick":0, "positionTick":0,
            "speed":{"numerator":1,"denominator":1}, "playing":true, "loop":true
        }
    })
}
fn draw(wire: Value) -> AnimationDraw {
    AnimationDraw {
        binding: wire.into(),
        root_motion: None,
        constraints: None,
        morph: None,
        lod: None,
        bone_lod: None,
        mesh_id: "mesh:neutral".into(),
        mesh_hash: "b".repeat(64),
        tick: 10,
    }
}

#[test]
fn typed_admission_is_shared_immutable_and_released_with_the_draw_version() {
    let input = draw(wire());
    assert!(input.binding.admission.scene.get().is_none());
    assert!(input.binding.admission.control.get().is_none());
    let clone = input.clone();
    assert!(Arc::ptr_eq(
        &input.binding.admission,
        &clone.binding.admission
    ));
    let weak = Arc::downgrade(&input.binding.admission);
    let state_weak = {
        let selected = selected_input(&input).unwrap();
        let cold = selected_input(&clone).unwrap();
        let control = clone.binding.control().unwrap();
        assert!(Arc::ptr_eq(selected.state, cold.state));
        assert!(Arc::ptr_eq(selected.state, &control.state));
        let same = input.binding.control().unwrap();
        assert!(std::ptr::eq(control, same));
        assert_eq!(
            control.identity,
            serde_json::to_string(&(
                &input.binding["sourcePath"],
                &input.binding["sourceHash"],
                &input.binding["state"]
            ))
            .unwrap()
        );
        Arc::downgrade(selected.state)
    };
    drop(input);
    assert!(weak.upgrade().is_some());
    drop(clone);
    assert!(weak.upgrade().is_none());
    assert!(state_weak.upgrade().is_none());
}

#[test]
fn immutable_replacement_readmits_control_and_dynamic_options_are_not_cached() {
    let mut input = draw(wire());
    let previous = input.clone();
    selected_input(&input).unwrap();
    let previous_control = previous.binding.control().unwrap();
    input.tick += 1;
    input.root_motion = Some(json!({}));
    assert_eq!(
        selected_input(&input).err().unwrap(),
        "NATIVE_ANIMATION_SELECTED_ADVANCED_UNAVAILABLE"
    );
    input.root_motion = None;
    selected_input(&input).unwrap();
    let mut replacement = (*input.binding).clone();
    replacement["state"]["speed"] = json!({"numerator":3,"denominator":1});
    input.binding = replacement.into();
    let next = input.binding.control().unwrap();
    assert!(!Arc::ptr_eq(
        &input.binding.admission,
        &previous.binding.admission
    ));
    assert!(!Arc::ptr_eq(&next.state, &previous_control.state));
    assert_eq!(next.state.playback_rate().unwrap(), 3.0);
    assert_eq!(previous_control.state.playback_rate().unwrap(), 1.0);
    assert_ne!(next.identity, previous_control.identity);
}

#[test]
fn controller_ownership_does_not_parse_unused_protocols_or_mutate_wire() {
    let original = draw(wire());
    let mut controller = original.clone();
    controller.binding.mark_controller();
    assert_eq!(
        controller.binding.schema_version(),
        Some(crate::native_controller_presentation::BINDING)
    );
    assert_eq!(original.binding.schema_version(), Some("1.9.0"));
    assert_eq!(controller.binding["schemaVersion"], "1.9.0");
    assert_eq!(*controller.binding, *original.binding);
    assert!(Arc::ptr_eq(
        &controller.binding.admission,
        &original.binding.admission
    ));
    assert!(controller.binding.admission.scene.get().is_none());
    assert!(controller.binding.admission.control.get().is_none());
    assert!(!controller.binding.is_selected());
    assert_eq!(
        selected_input(&controller).err().unwrap(),
        "Invalid animation scene binding version/path"
    );
    selected_input(&original).unwrap();
}

#[test]
fn original_stage_errors_survive_warm_admission_and_partial_protocols() {
    let mut missing_descriptor = wire();
    missing_descriptor
        .as_object_mut()
        .unwrap()
        .remove("descriptorPath");
    let input = draw(missing_descriptor);
    // Cadence's original state-only protocol remains distinct from full draw admission.
    input.binding.control().unwrap();
    for _ in 0..2 {
        assert_eq!(
            selected_input(&input).err().unwrap(),
            "Invalid animation scene binding version/path"
        );
    }
    let mut unknown = wire();
    unknown["unexpected"] = true.into();
    let input = draw(unknown);
    input.binding.control().unwrap();
    assert!(
        selected_input(&input)
            .err()
            .unwrap()
            .starts_with("Invalid animation draw: unknown field")
    );

    let mut invalid = wire();
    invalid["sourcePath"] = "../invalid".into();
    invalid["state"]["speed"] = "bad".into();
    let input = draw(invalid.clone());
    let old_draw_error = SceneBinding::deserialize(&invalid)
        .err()
        .unwrap()
        .to_string();
    let old_cadence_error = Instance::deserialize(&invalid["state"])
        .err()
        .unwrap()
        .to_string();
    for _ in 0..2 {
        assert_eq!(
            selected_input(&input).err().unwrap(),
            format!("Invalid animation draw: {old_draw_error}")
        );
        assert_eq!(
            input.binding.control().err().unwrap(),
            format!("NATIVE_ANIMATION_CADENCE_INPUT_INVALID: {old_cadence_error}")
        );
    }
}

#[test]
fn cadence_parts_share_one_control_and_changed_parts_keep_their_error_order() {
    let part = |id: &str, binding: Value| {
        Arc::new(crate::visual::snapshot::snapshot_mesh_draw(&json!({
            "id":id, "primitive":"mesh3d", "space":"3d",
            "asset":{"id":"mesh:neutral","projectPath":"mesh.glb","sourceHash":"b".repeat(64)},
            "animation":binding
        }), 10).unwrap())
    };
    let first = part("draw:first", wire());
    let second = part("draw:second", wire());
    let mut cadence = crate::animation_selected_cadence::Cadence::default();
    let items = [first.clone(), second.clone()].map(crate::visual::draw::RenderItem::Mesh3D);
    cadence
        .begin_draws(&items, std::path::Path::new("neutral"), [0.; 4])
        .unwrap();
    assert!(
        first
            .animation
            .as_ref()
            .unwrap()
            .binding
            .admission
            .control
            .get()
            .is_some()
    );
    assert!(
        second
            .animation
            .as_ref()
            .unwrap()
            .binding
            .admission
            .control
            .get()
            .is_none()
    );
    assert!(
        second
            .animation
            .as_ref()
            .unwrap()
            .binding
            .admission
            .scene
            .get()
            .is_none()
    );
    cadence.commit().unwrap();

    let mut invalid = wire();
    invalid["state"]["speed"] = json!({"numerator":1,"denominator":0});
    let invalid = part("draw:second", invalid);
    let items = [first, invalid].map(crate::visual::draw::RenderItem::Mesh3D);
    assert_eq!(
        cadence
            .begin_draws(&items, std::path::Path::new("neutral"), [0.; 4])
            .unwrap_err(),
        "Invalid native animation instance"
    );
    assert!(cadence.commit().is_err());
}
