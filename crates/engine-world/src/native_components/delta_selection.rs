//! Host-owned, versioned projection policy. It never filters authoritative state.
use serde::{Deserialize, Serialize};

#[derive(Debug, Default, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum ComponentDeltaSelection {
    #[default]
    #[serde(rename = "all-components/1")]
    All,
    #[serde(rename = "presentation-components/1")]
    Presentation,
    #[serde(rename = "presentation-components/2")]
    PresentationAnimation,
    #[serde(rename = "presentation-components/3")]
    PresentationAudio,
    #[serde(rename = "presentation-components/4")]
    PresentationUi,
    #[serde(rename = "presentation-audio2-components/1")]
    PresentationAudio2,
}

#[cfg(test)]
mod audio2_tests;

#[cfg(test)]
mod tests {
    use super::*;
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
            "selected-delta-test/1"
        }
        fn validate(&self, _: &ComponentKey, _: &Value) -> Result<(), String> {
            Ok(())
        }
        fn validate_typed(
            &self,
            _: &ComponentKey,
            _: Option<&str>,
            _: &Value,
        ) -> Result<(), String> {
            Ok(())
        }
    }
    fn key(component: &str) -> ComponentKey {
        ComponentKey {
            object: "fixture:object".into(),
            component: component.into(),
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
            .begin_system_access(
                Rc::new([key("instance:render"), key("instance:custom")].into()),
                Some("fixture".into()),
            )
            .unwrap();
    }
    fn replace(world: &mut ResidentComponents<Allow>, kind: &str) {
        scope(world);
        world
            .queue_structure(vec![StructuralChange::Remove {
                key: key("instance:render"),
            }])
            .unwrap();
        world.end_system().unwrap();
        scope(world);
        world
            .queue_structure(vec![StructuralChange::AddTyped {
                key: key("instance:render"),
                data: data(kind),
            }])
            .unwrap();
        world.end_system().unwrap();
    }
    #[test]
    fn native_animation_selection_is_versioned_and_does_not_filter_authority() {
        let old = ComponentDeltaSelection::Presentation;
        let new: ComponentDeltaSelection =
            serde_json::from_str("\"presentation-components/2\"").unwrap();
        assert!(!old.includes(Some("animation:clock")));
        assert!(new.includes(Some("animation:clock")));
        assert!(!new.includes(Some("animation:private")));
        assert_eq!(new.marker(), Some("presentation-components/2"));
        for selection in [old, new] {
            let mut world = ResidentComponents::open_typed(
                vec!["fixture:object".into()],
                vec![(key("instance:render"), data("animation:clock"))],
                Allow,
            )
            .unwrap();
            world.begin_tick(0).unwrap();
            scope(&mut world);
            world
                .write_batch(vec![FieldWrite {
                    key: key("instance:render"),
                    pointer: "/n".into(),
                    value: json!(4),
                }])
                .unwrap();
            world.end_system().unwrap();
            let delta = world.commit_selected_delta(selection).unwrap();
            assert_eq!(delta.components.len(), usize::from(selection == new));
            assert_eq!(world.typed_snapshot()[0].1.value["n"], 4);
            world.begin_tick(1).unwrap();
            assert!(
                world
                    .commit_selected_delta(selection)
                    .unwrap()
                    .components
                    .is_empty()
            );
        }
    }
    #[test]
    fn native_audio_selection_preserves_old_versions_and_idle_cost() {
        let audio: ComponentDeltaSelection =
            serde_json::from_str("\"presentation-components/3\"").unwrap();
        assert_eq!(audio.marker(), Some("presentation-components/3"));
        assert!(audio.includes(Some("animation:clock")));
        assert!(!audio.includes(Some("audio:private")));
        for selection in [
            ComponentDeltaSelection::Presentation,
            ComponentDeltaSelection::PresentationAnimation,
            audio,
        ] {
            let mut world = ResidentComponents::open_typed(
                vec!["fixture:object".into()],
                vec![(key("instance:render"), data("audio:voice"))],
                Allow,
            )
            .unwrap();
            world.begin_tick(0).unwrap();
            scope(&mut world);
            world
                .write_batch(vec![FieldWrite {
                    key: key("instance:render"),
                    pointer: "/n".into(),
                    value: json!(4),
                }])
                .unwrap();
            world.end_system().unwrap();
            let delta = world.commit_selected_delta(selection).unwrap();
            assert_eq!(delta.components.len(), usize::from(selection == audio));
            assert_eq!(world.typed_snapshot()[0].1.value["n"], 4);
            for tick in 1..129 {
                world.begin_tick(tick).unwrap();
                assert!(
                    world
                        .commit_selected_delta(selection)
                        .unwrap()
                        .components
                        .is_empty()
                );
            }
            world.begin_tick(129).unwrap();
            replace(&mut world, "fixture:state");
            let delta = world.commit_selected_delta(selection).unwrap();
            if selection == audio {
                assert_eq!(delta.components, vec![(key("instance:render"), None)]);
            } else {
                assert!(delta.components.is_empty());
            }
        }
    }
    #[test]
    fn native_ui_selection_keeps_committed_state_and_old_wire_contracts() {
        let ui: ComponentDeltaSelection =
            serde_json::from_str("\"presentation-components/4\"").unwrap();
        assert_eq!(ui.marker(), Some("presentation-components/4"));
        assert_eq!(
            serde_json::to_value(ui).unwrap(),
            "presentation-components/4"
        );
        for kind in [
            "animation:clock",
            "audio:voice",
            "render:sprite",
            "core:transform3d",
            "ui:state",
        ] {
            assert!(ui.includes(Some(kind)));
        }
        for kind in [None, Some("ui:private"), Some("fixture:state")] {
            assert!(!ui.includes(kind));
        }
        for selection in [
            ComponentDeltaSelection::Presentation,
            ComponentDeltaSelection::PresentationAnimation,
            ComponentDeltaSelection::PresentationAudio,
            ui,
        ] {
            let mut world = ResidentComponents::open_typed(
                vec!["fixture:object".into()],
                vec![
                    (key("instance:render"), data("ui:state")),
                    (key("instance:custom"), data("fixture:state")),
                ],
                Allow,
            )
            .unwrap();
            world.begin_tick(0).unwrap();
            scope(&mut world);
            world
                .write_batch(vec![FieldWrite {
                    key: key("instance:render"),
                    pointer: "/n".into(),
                    value: json!(4),
                }])
                .unwrap();
            world.end_system().unwrap();
            world.rollback_tick().unwrap();
            assert_eq!(world.typed_snapshot()[1].1.value["n"], 0);
            world.begin_tick(0).unwrap();
            scope(&mut world);
            world
                .write_batch(vec![FieldWrite {
                    key: key("instance:render"),
                    pointer: "/n".into(),
                    value: json!(5),
                }])
                .unwrap();
            world.end_system().unwrap();
            let delta = world.commit_selected_delta(selection).unwrap();
            assert_eq!(delta.components.len(), usize::from(selection == ui));
            assert_eq!(world.typed_snapshot()[1].1.value["n"], 5);
            for tick in 1..129 {
                world.begin_tick(tick).unwrap();
                assert!(
                    world
                        .commit_selected_delta(selection)
                        .unwrap()
                        .components
                        .is_empty()
                );
            }
            world.begin_tick(129).unwrap();
            replace(&mut world, "fixture:state");
            let delta = world.commit_selected_delta(selection).unwrap();
            if selection == ui {
                assert_eq!(delta.components, vec![(key("instance:render"), None)]);
            } else {
                assert!(delta.components.is_empty());
            }
        }
    }
    #[test]
    fn native_selected_delta_preserves_membership_transitions_and_validation() {
        let selected = ComponentDeltaSelection::Presentation;
        for kind in [
            "render:unknown",
            "core:transform",
            "core:transform2d",
            "core:transform3d",
        ] {
            assert!(selected.includes(Some(kind)));
        }
        assert!(!selected.includes(Some("fixture:state")));
        assert!(!selected.includes(None));
        assert!(
            serde_json::from_str::<ComponentDeltaSelection>("\"presentation-components/5\"")
                .is_err()
        );
        let mut world = ResidentComponents::open_typed(
            vec!["fixture:object".into()],
            vec![
                (key("instance:render"), data("render:unknown")),
                (key("instance:custom"), data("fixture:state")),
            ],
            Allow,
        )
        .unwrap();
        world.begin_tick(0).unwrap();
        scope(&mut world);
        world
            .write_batch(vec![
                FieldWrite {
                    key: key("instance:custom"),
                    pointer: "/n".into(),
                    value: json!(1),
                },
                FieldWrite {
                    key: key("instance:render"),
                    pointer: "/n".into(),
                    value: json!(2),
                },
            ])
            .unwrap();
        assert!(world.commit_selected_delta(selected).is_err());
        world.end_system().unwrap();
        let delta = world.commit_selected_delta(selected).unwrap();
        assert_eq!(
            delta.components,
            vec![(key("instance:render"), Some(json!({"n":2})))]
        );
        assert_eq!(delta.enabled, vec![(key("instance:render"), Some(false))]);
        assert_eq!(
            world.observe_components(&[key("instance:custom")]).unwrap()[0]
                .component
                .as_ref()
                .unwrap()
                .value,
            json!({"n":1})
        );
        world.begin_tick(1).unwrap();
        replace(&mut world, "fixture:state");
        let delta = world.commit_selected_delta(selected).unwrap();
        assert_eq!(delta.components, vec![(key("instance:render"), None)]);
        assert_eq!(delta.types, vec![(key("instance:render"), None)]);
        assert_eq!(delta.enabled, vec![(key("instance:render"), None)]);
        world.begin_tick(2).unwrap();
        replace(&mut world, "render:unknown");
        let delta = world.commit_selected_delta(selected).unwrap();
        assert_eq!(
            delta.types,
            vec![(key("instance:render"), Some("render:unknown".into()))]
        );
        let saved = world.typed_snapshot();
        world.begin_tick(3).unwrap();
        scope(&mut world);
        assert!(
            world
                .write_batch(vec![FieldWrite {
                    key: key("instance:custom"),
                    pointer: "/n".into(),
                    value: json!("x".repeat(65536))
                }])
                .is_err()
        );
        world.end_system().unwrap();
        world.rollback_tick().unwrap();
        assert_eq!(saved, world.typed_snapshot());
        world.begin_tick(3).unwrap();
        scope(&mut world);
        world
            .queue_structure(vec![StructuralChange::Destroy {
                object: "fixture:object".into(),
            }])
            .unwrap();
        world.end_system().unwrap();
        let delta = world.commit_selected_delta(selected).unwrap();
        assert_eq!(delta.components, vec![(key("instance:render"), None)]);
        assert_eq!(delta.objects, vec![("fixture:object".into(), false)]);
        assert!(world.typed_snapshot().is_empty());
    }
}

impl ComponentDeltaSelection {
    #[must_use]
    pub fn includes(self, kind: Option<&str>) -> bool {
        if self == Self::PresentationAudio2 {
            return Self::PresentationUi.includes(kind)
                || matches!(kind, Some("audio:bus" | "audio:listener" | "audio:emitter"));
        }
        self == Self::All
            || (matches!(
                self,
                Self::PresentationAnimation | Self::PresentationAudio | Self::PresentationUi
            ) && kind == Some("animation:clock"))
            || (matches!(self, Self::PresentationAudio | Self::PresentationUi)
                && kind == Some("audio:voice"))
            || (self == Self::PresentationUi && kind == Some("ui:state"))
            || kind.is_some_and(|kind| {
                kind.starts_with("render:") || kind==ai_game_core::terrain::TYPE
                    || matches!(
                        kind,
                        "core:transform" | "core:transform2d" | "core:transform3d"
                    )
            })
    }

    /// Complete mode preserves the existing wire shape; partial mode is explicit.
    #[must_use]
    pub fn marker(self) -> Option<&'static str> {
        match self {
            Self::All => None,
            Self::Presentation => Some("presentation-components/1"),
            Self::PresentationAnimation => Some("presentation-components/2"),
            Self::PresentationAudio => Some("presentation-components/3"),
            Self::PresentationUi => Some("presentation-components/4"),
            Self::PresentationAudio2 => Some("presentation-audio2-components/1"),
        }
    }
}
