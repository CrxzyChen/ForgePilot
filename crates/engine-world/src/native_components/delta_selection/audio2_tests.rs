use super::ComponentDeltaSelection;
use crate::native_components::{
    ComponentData, ComponentKey, ComponentValidator, FieldWrite, ResidentComponents,
    StructuralChange,
};
use serde_json::{Value, json};
use std::rc::Rc;

#[derive(Debug)]
struct Allow;
impl ComponentValidator for Allow {
    fn schema_revision(&self) -> &str {
        "audio2-observation-fixture/1"
    }
    fn validate(&self, _: &ComponentKey, _: &Value) -> Result<(), String> {
        Ok(())
    }
    fn validate_typed(&self, _: &ComponentKey, _: Option<&str>, _: &Value) -> Result<(), String> {
        Ok(())
    }
}
fn key() -> ComponentKey {
    ComponentKey {
        object: "fixture:audio".into(),
        component: "instance:state".into(),
    }
}
fn data(kind: &str) -> ComponentData {
    ComponentData {
        enabled: false,
        component_type: Some(kind.into()),
        value: json!({"n":0}),
    }
}
fn scope(world: &mut ResidentComponents<Allow>) {
    world
        .begin_system_access(Rc::new([key()].into()), Some("fixture".into()))
        .unwrap();
}
fn replace(world: &mut ResidentComponents<Allow>, kind: &str) {
    scope(world);
    world
        .queue_structure(vec![StructuralChange::Remove { key: key() }])
        .unwrap();
    world.end_system().unwrap();
    scope(world);
    world
        .queue_structure(vec![StructuralChange::AddTyped {
            key: key(),
            data: data(kind),
        }])
        .unwrap();
    world.end_system().unwrap();
}

#[test]
fn audio2_observation_explicit_family_keeps_every_previous_selection() {
    let selected: ComponentDeltaSelection =
        serde_json::from_str("\"presentation-audio2-components/1\"").unwrap();
    assert_eq!(selected.marker(), Some("presentation-audio2-components/1"));
    assert_eq!(
        serde_json::to_value(selected).unwrap(),
        "presentation-audio2-components/1"
    );
    for kind in ["audio:bus", "audio:listener", "audio:emitter"] {
        assert!(selected.includes(Some(kind)));
        for old in [
            ComponentDeltaSelection::Presentation,
            ComponentDeltaSelection::PresentationAnimation,
            ComponentDeltaSelection::PresentationAudio,
            ComponentDeltaSelection::PresentationUi,
        ] {
            assert!(!old.includes(Some(kind)));
        }
    }
    for kind in [
        "render:unknown",
        "core:transform",
        "core:transform2d",
        "core:transform3d",
        "animation:clock",
        "audio:voice",
        "ui:state",
    ] {
        assert!(selected.includes(Some(kind)));
    }
    for kind in [
        None,
        Some("audio:private"),
        Some("fixture:private"),
        Some("ui:private"),
    ] {
        assert!(!selected.includes(kind));
    }
    assert!(
        serde_json::from_str::<ComponentDeltaSelection>("\"presentation-components/5\"").is_err()
    );
}

#[test]
fn audio2_observation_disabled_rows_authority_rollback_idle_and_type_transitions() {
    let selected = ComponentDeltaSelection::PresentationAudio2;
    for kind in ["audio:bus", "audio:listener", "audio:emitter"] {
        let mut world = ResidentComponents::open_typed(
            vec!["fixture:audio".into()],
            vec![(key(), data(kind))],
            Allow,
        )
        .unwrap();
        world.begin_tick(0).unwrap();
        scope(&mut world);
        world
            .write_batch(vec![FieldWrite {
                key: key(),
                pointer: "/n".into(),
                value: json!(7),
            }])
            .unwrap();
        world.end_system().unwrap();
        world.rollback_tick().unwrap();
        assert_eq!(world.typed_snapshot()[0].1.value["n"], 0);
        world.begin_tick(0).unwrap();
        scope(&mut world);
        world
            .write_batch(vec![FieldWrite {
                key: key(),
                pointer: "/n".into(),
                value: json!(8),
            }])
            .unwrap();
        world.end_system().unwrap();
        let delta = world.commit_selected_delta(selected).unwrap();
        assert_eq!(delta.components, vec![(key(), Some(json!({"n":8})))]);
        assert_eq!(delta.enabled, vec![(key(), Some(false))]);
        assert_eq!(delta.types, vec![(key(), Some(kind.into()))]);
        assert_eq!(world.typed_snapshot()[0].1.value["n"], 8);
        for tick in 1..129 {
            world.begin_tick(tick).unwrap();
            assert!(
                world
                    .commit_selected_delta(selected)
                    .unwrap()
                    .components
                    .is_empty()
            );
        }
        world.begin_tick(129).unwrap();
        replace(&mut world, "fixture:private");
        let removed = world.commit_selected_delta(selected).unwrap();
        assert_eq!(removed.components, vec![(key(), None)]);
        assert_eq!(removed.types, vec![(key(), None)]);
        assert_eq!(removed.enabled, vec![(key(), None)]);
        assert_eq!(
            world.typed_snapshot()[0].1.component_type.as_deref(),
            Some("fixture:private")
        );
        world.begin_tick(130).unwrap();
        replace(&mut world, kind);
        let added = world.commit_selected_delta(selected).unwrap();
        assert_eq!(added.types, vec![(key(), Some(kind.into()))]);
        assert_eq!(added.components, vec![(key(), Some(json!({"n":0})))]);
        world.begin_tick(131).unwrap();
        scope(&mut world);
        world
            .queue_structure(vec![StructuralChange::Destroy {
                object: "fixture:audio".into(),
            }])
            .unwrap();
        world.end_system().unwrap();
        let removed = world.commit_selected_delta(selected).unwrap();
        assert_eq!(removed.components, vec![(key(), None)]);
        assert_eq!(removed.objects, vec![("fixture:audio".into(), false)]);
        assert!(world.typed_snapshot().is_empty());
    }
}
