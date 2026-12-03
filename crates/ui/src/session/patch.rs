use super::{BTreeMap, DocumentError, Session};
use crate::{document::Kind, interaction::ControlPatch};
use std::collections::BTreeSet;

#[derive(Debug, Default)]
pub struct StatePatch {
    pub text: Option<String>,
    pub visible: Option<bool>,
    pub enabled: Option<bool>,
}

#[derive(Debug, Default, PartialEq, Eq)]
pub struct PatchResult {
    pub visited: usize,
    pub changed_ids: Vec<String>,
    pub control_updates: usize,
}

struct StagedPatches {
    patches: BTreeMap<usize, (StatePatch, bool)>,
    text_bytes: usize,
    affected: BTreeSet<usize>,
    pending: Vec<usize>,
}

impl Session {
    /// Change one node through the shared atomic state transaction.
    /// # Errors
    /// Rejects invalid IDs, text and total text capacity without changing state.
    pub fn patch_state(
        &mut self,
        id: &str,
        patch: StatePatch,
    ) -> Result<PatchResult, DocumentError> {
        self.patch_states(std::iter::once((id, patch)))
    }

    fn stage_patches<'a>(
        &self,
        patches: impl IntoIterator<Item = (&'a str, StatePatch)>,
        limit: usize,
    ) -> Result<StagedPatches, DocumentError> {
        let mut seen = std::collections::BTreeSet::new();
        let mut staged = BTreeMap::new();
        let mut text_bytes = self.text_bytes;
        let mut affected = std::collections::BTreeSet::new();
        let mut pending = Vec::new();
        for (count, (id, patch)) in patches.into_iter().enumerate() {
            if count >= limit {
                return Err(DocumentError::InvalidSource);
            }
            let &i = self
                .index
                .get(id)
                .ok_or_else(|| DocumentError::InvalidNode(id.into()))?;
            if !seen.insert(i) {
                return Err(DocumentError::InvalidNode(id.into()));
            }
            let source = &self.document.nodes[i];
            let text = patch.text.as_deref().unwrap_or(&source.text);
            if text.len() > 65536 || (source.kind == Kind::Panel && !text.is_empty()) {
                return Err(DocumentError::InvalidNode(id.into()));
            }
            text_bytes = text_bytes - source.text.len() + text.len();
            let text_changed = text != source.text;
            let state_changed = patch.visible.unwrap_or(source.visible) != source.visible
                || patch.enabled.unwrap_or(source.enabled) != source.enabled;
            if text_changed || state_changed {
                affected.insert(i);
                if state_changed {
                    pending.push(i);
                }
                staged.insert(i, (patch, text_changed));
            }
        }
        if text_bytes > 65536 {
            if let Some(&only) = seen.first().filter(|_| seen.len() == 1) {
                return Err(DocumentError::InvalidNode(
                    self.document.nodes[only].id.clone(),
                ));
            }
            return Err(DocumentError::InvalidSource);
        }
        Ok(StagedPatches {
            patches: staged,
            text_bytes,
            affected,
            pending,
        })
    }

    /// Apply up to 256 distinct node patches as one presentation transaction.
    /// Visits the union of changed state subtrees and directly changed text nodes.
    /// No source reparse, full layout or unrelated-node clone is performed.
    /// # Errors
    /// Rejects duplicates, unknown IDs, panel text and final UTF-8 capacity above
    /// 65536 bytes before changing source, presentation, focus or held input.
    pub fn patch_states<'a>(
        &mut self,
        patches: impl IntoIterator<Item = (&'a str, StatePatch)>,
    ) -> Result<PatchResult, DocumentError> {
        self.patch_states_limit(patches, 256)
    }

    /// Atomically project up to one complete document of committed engine state.
    /// # Errors
    /// Rejects more than 4096 entries and the same invalid nodes/text as `patch_states`.
    pub fn patch_document_states<'a>(
        &mut self,
        patches: impl IntoIterator<Item = (&'a str, StatePatch)>,
    ) -> Result<PatchResult, DocumentError> {
        self.patch_states_limit(patches, 4096)
    }

    fn patch_states_limit<'a>(
        &mut self,
        patches: impl IntoIterator<Item = (&'a str, StatePatch)>,
        limit: usize,
    ) -> Result<PatchResult, DocumentError> {
        let StagedPatches {
            patches: staged,
            text_bytes,
            mut affected,
            mut pending,
        } = self.stage_patches(patches, limit)?;
        if staged.is_empty() {
            return Ok(PatchResult::default());
        }
        let mut expanded = std::collections::BTreeSet::new();
        while let Some(i) = pending.pop() {
            if expanded.insert(i) {
                affected.insert(i);
                pending.extend(self.children[i].iter().copied());
            }
        }
        let mut states: BTreeMap<usize, (bool, bool)> = BTreeMap::new();
        let mut controls = Vec::new();
        let mut changed_ids = Vec::new();
        for &i in &affected {
            let node = &self.document.nodes[i];
            let inherited = node.parent.as_ref().map_or((true, true), |parent| {
                let p = self.index[parent];
                states
                    .get(&p)
                    .copied()
                    .unwrap_or((self.nodes[p].visible, self.nodes[p].enabled))
            });
            let patch = staged.get(&i);
            let state = (
                inherited.0 && patch.and_then(|(p, _)| p.visible).unwrap_or(node.visible),
                inherited.1 && patch.and_then(|(p, _)| p.enabled).unwrap_or(node.enabled),
            );
            states.insert(i, state);
            if state != (self.nodes[i].visible, self.nodes[i].enabled) {
                if node.kind == Kind::Button {
                    controls.push(ControlPatch {
                        id: node.id.clone(),
                        bounds: None,
                        visible: Some(state.0),
                        enabled: Some(state.1),
                    });
                }
                changed_ids.push(node.id.clone());
            } else if patch.is_some_and(|(_, text_changed)| *text_changed) {
                changed_ids.push(node.id.clone());
            }
        }
        let control_work = if self.deferred_controls {
            crate::interaction::UpdateWork{validated:controls.len(),changed:controls.len()}
        } else { self.interaction.patch(&controls).map_err(|_|DocumentError::InvalidSource)? };
        for (i, (v, e)) in states {
            self.nodes[i].visible = v;
            self.nodes[i].enabled = e;
        }
        for (i, (patch, _)) in staged {
            if let Some(text) = patch.text {
                self.document.nodes[i].text.clone_from(&text);
                self.nodes[i].text = text;
            }
            if let Some(visible) = patch.visible {
                self.document.nodes[i].visible = visible;
            }
            if let Some(enabled) = patch.enabled {
                self.document.nodes[i].enabled = enabled;
            }
        }
        self.text_bytes = text_bytes;
        self.work.patch_visited_nodes += affected.len() as u64;
        self.work.patched_nodes += changed_ids.len() as u64;
        Ok(PatchResult {
            visited: affected.len(),
            changed_ids,
            control_updates: control_work.changed,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{
        Rect,
        interaction::{Input, Routed},
    };
    use serde_json::json;
    fn source() -> Vec<u8> {
        let mut nodes = Vec::new();
        for (id, parent, kind) in [
            ("root", None, "panel"),
            ("child", Some("root"), "button"),
            ("other", None, "label"),
        ] {
            nodes.push(json!({"id":id,"parent":parent,"kind":kind,"anchors_min":[0,0],"anchors_max":[1,1],"offsets":[0,0,0,0],"visible":true,"enabled":true,"clip_children":true,"text":""}));
        }
        serde_json::to_vec(&json!({"version":"native-ui-document/1","nodes":nodes})).unwrap()
    }
    fn viewport() -> Rect {
        Rect::new(0.0, 0.0, 1280.0, 720.0).unwrap()
    }

    #[test]
    fn batch_failure_preserves_source_focus_and_pending_activation() {
        let mut ui = Session::new(&source(), viewport()).unwrap();
        ui.route(Input::PointerDown([1.0, 1.0]));
        let work = ui.work();
        assert!(
            ui.patch_states([
                (
                    "child",
                    StatePatch {
                        text: Some("changed".into()),
                        visible: Some(false),
                        enabled: None
                    }
                ),
                ("missing", StatePatch::default()),
            ])
            .is_err()
        );
        assert_eq!(ui.work(), work);
        assert!(ui.nodes().iter().all(|n| n.visible && n.text.is_empty()));
        assert_eq!(
            ui.route(Input::PointerUp([1.0, 1.0])).activated,
            Some("child".into())
        );
        assert!(
            ui.patch_states([
                ("other", StatePatch::default()),
                ("other", StatePatch::default())
            ])
            .is_err()
        );
        assert!(
            ui.patch_states([
                (
                    "child",
                    StatePatch {
                        text: Some("good".into()),
                        ..StatePatch::default()
                    }
                ),
                (
                    "root",
                    StatePatch {
                        text: Some("bad".into()),
                        ..StatePatch::default()
                    }
                )
            ])
            .is_err()
        );
        assert!(ui.nodes()[1].text.is_empty());
    }

    #[test]
    fn batch_parent_child_order_and_local_work_match_rebuild() {
        for reverse in [false, true] {
            let mut ui = Session::new(&source(), viewport()).unwrap();
            let work = ui.work();
            let storage = ui.nodes().as_ptr();
            let mut patches = vec![
                (
                    "root",
                    StatePatch {
                        visible: Some(false),
                        ..StatePatch::default()
                    },
                ),
                (
                    "child",
                    StatePatch {
                        enabled: Some(false),
                        text: Some("中文".into()),
                        ..StatePatch::default()
                    },
                ),
            ];
            if reverse {
                patches.reverse();
            }
            let result = ui.patch_states(patches).unwrap();
            assert_eq!(result.visited, 2);
            assert_eq!(result.changed_ids, vec!["root", "child"]);
            assert_eq!(result.control_updates, 1);
            assert_eq!(ui.nodes().as_ptr(), storage);
            assert!(ui.nodes()[2].visible);
            assert_eq!(ui.work().layout_attempts, work.layout_attempts);
            assert_eq!(ui.work().parse_attempts, work.parse_attempts);
            let rebuilt = ui.document.resolve(viewport()).unwrap();
            assert_eq!(
                serde_json::to_value(ui.nodes()).unwrap(),
                serde_json::to_value(rebuilt).unwrap()
            );
            assert_eq!(
                ui.patch_states([
                    (
                        "root",
                        StatePatch {
                            visible: Some(false),
                            ..StatePatch::default()
                        }
                    ),
                    (
                        "child",
                        StatePatch {
                            enabled: Some(false),
                            text: Some("中文".into()),
                            ..StatePatch::default()
                        }
                    )
                ])
                .unwrap(),
                PatchResult::default()
            );
        }
    }

    #[test]
    fn batch_text_budget_uses_final_state_and_rejects_overflow() {
        let mut ui = Session::new(&source(), viewport()).unwrap();
        ui.patch_state(
            "other",
            StatePatch {
                text: Some("x".repeat(65536)),
                ..StatePatch::default()
            },
        )
        .unwrap();
        let moved = ui
            .patch_states([
                (
                    "child",
                    StatePatch {
                        text: Some("y".repeat(65536)),
                        ..StatePatch::default()
                    },
                ),
                (
                    "other",
                    StatePatch {
                        text: Some(String::new()),
                        ..StatePatch::default()
                    },
                ),
            ])
            .unwrap();
        assert_eq!(moved.visited, 2);
        assert_eq!(ui.nodes()[1].text.len(), 65536);
        assert!(ui.nodes()[2].text.is_empty());
        let work = ui.work();
        assert!(
            ui.patch_states([
                (
                    "root",
                    StatePatch {
                        visible: Some(false),
                        ..StatePatch::default()
                    }
                ),
                (
                    "other",
                    StatePatch {
                        text: Some("z".into()),
                        ..StatePatch::default()
                    }
                )
            ])
            .is_err()
        );
        assert!(ui.nodes()[0].visible);
        assert!(ui.nodes()[2].text.is_empty());
        assert_eq!(ui.work(), work);
        ui.resize(Rect::new(0., 0., 1920., 1080.).unwrap()).unwrap();
        assert_eq!(ui.nodes()[1].text.len(), 65536);
    }

    #[test]
    fn batch_capacity_and_unrelated_nodes_are_bounded() {
        let mut document: serde_json::Value = serde_json::from_slice(&source()).unwrap();
        let template = document["nodes"][2].clone();
        document["nodes"] = json!(
            (0..4096)
                .map(|i| {
                    let mut n = template.clone();
                    n["id"] = json!(format!("node:{i}"));
                    n
                })
                .collect::<Vec<_>>()
        );
        let mut ui = Session::new(&serde_json::to_vec(&document).unwrap(), viewport()).unwrap();
        let ids = (0..257).map(|i| format!("node:{i}")).collect::<Vec<_>>();
        let work = ui.work();
        assert!(
            ui.patch_states(ids.iter().map(|id| (
                id.as_str(),
                StatePatch {
                    text: Some("text".into()),
                    ..StatePatch::default()
                }
            )))
            .is_err()
        );
        assert_eq!(ui.work(), work);
        assert!(ui.nodes().iter().all(|n| n.text.is_empty()));
        let result = ui
            .patch_states(ids[..256].iter().map(|id| {
                (
                    id.as_str(),
                    StatePatch {
                        text: Some("text".into()),
                        ..StatePatch::default()
                    },
                )
            }))
            .unwrap();
        assert_eq!(result.visited, 256);
        assert_eq!(result.changed_ids.len(), 256);
        assert!(ui.nodes()[256..].iter().all(|n| n.text.is_empty()));
        assert_eq!(ui.work().layout_attempts, work.layout_attempts);
        assert_eq!(ui.work().control_replacements, work.control_replacements);
        let all = (0..4096).map(|i| format!("node:{i}")).collect::<Vec<_>>();
        let patches = || all.iter().map(|id| (id.as_str(), StatePatch {
            text: Some("committed".into()), ..StatePatch::default()
        }));
        let before = ui.work();
        assert!(ui.patch_document_states(patches().chain(std::iter::once(("missing", StatePatch::default())))).is_err());
        assert_eq!(ui.work(), before);
        assert_eq!(ui.nodes()[0].text, "text");
        let result = ui.patch_document_states(patches()).unwrap();
        assert_eq!(result.visited, 4096);
        assert_eq!(result.changed_ids.len(), 4096);
        assert!(ui.nodes().iter().all(|node| node.text == "committed"));
        assert_eq!(ui.patch_document_states(patches()).unwrap().visited, 0);
        assert_eq!(ui.work().layout_attempts, before.layout_attempts);
    }

    #[test]
    fn text_patch_is_local_and_persists_through_resize() {
        let mut ui = Session::new(&source(), viewport()).unwrap();
        let work = ui.work();
        let storage = ui.nodes().as_ptr();
        let result = ui
            .patch_state(
                "other",
                StatePatch {
                    text: Some("中文菜单".into()),
                    ..StatePatch::default()
                },
            )
            .unwrap();
        assert_eq!(
            result,
            PatchResult {
                visited: 1,
                changed_ids: vec!["other".into()],
                control_updates: 0
            }
        );
        assert_eq!(ui.nodes().as_ptr(), storage);
        assert_eq!(ui.work().layout_attempts, work.layout_attempts);
        assert_eq!(ui.work().control_replacements, work.control_replacements);
        assert_eq!(
            ui.patch_state(
                "other",
                StatePatch {
                    text: Some("中文菜单".into()),
                    ..StatePatch::default()
                }
            )
            .unwrap(),
            PatchResult::default()
        );
        ui.resize(Rect::new(0.0, 0.0, 1920.0, 1080.0).unwrap())
            .unwrap();
        assert_eq!(ui.nodes()[2].text, "中文菜单");
    }

    #[test]
    fn parent_patch_matches_rebuild_and_preserves_release_ownership() {
        let mut ui = Session::new(&source(), viewport()).unwrap();
        ui.route(Input::PointerDown([1.0, 1.0]));
        let result = ui
            .patch_state(
                "root",
                StatePatch {
                    visible: Some(false),
                    ..StatePatch::default()
                },
            )
            .unwrap();
        assert_eq!(
            result,
            PatchResult {
                visited: 2,
                changed_ids: vec!["root".into(), "child".into()],
                control_updates: 1
            }
        );
        let rebuilt = ui.document.resolve(viewport()).unwrap();
        for (a, b) in ui.nodes().iter().zip(&rebuilt) {
            assert_eq!(
                (a.visible, a.enabled, a.bounds),
                (b.visible, b.enabled, b.bounds)
            );
        }
        assert!(ui.nodes()[2].visible);
        assert_eq!(
            ui.route(Input::PointerUp([1.0, 1.0])),
            Routed {
                consumed: true,
                activated: None
            }
        );
    }

    #[test]
    fn rejected_patch_and_source_replacement_keep_index_consistent() {
        let mut ui = Session::new(&source(), viewport()).unwrap();
        for (id, text) in [
            ("missing", "x".into()),
            ("root", "x".into()),
            ("other", "x".repeat(65537)),
        ] {
            assert!(
                ui.patch_state(
                    id,
                    StatePatch {
                        text: Some(text),
                        visible: Some(false),
                        ..StatePatch::default()
                    }
                )
                .is_err()
            );
            assert!(ui.nodes().iter().all(|n| n.visible && n.text.is_empty()));
        }
        ui.patch_state(
            "other",
            StatePatch {
                text: Some("x".repeat(65536)),
                ..StatePatch::default()
            },
        )
        .unwrap();
        assert!(
            ui.patch_state(
                "child",
                StatePatch {
                    text: Some("x".into()),
                    ..StatePatch::default()
                }
            )
            .is_err()
        );
        assert_eq!(ui.nodes()[2].text.len(), 65536);
        assert!(ui.nodes()[1].text.is_empty());
        ui.replace_source(br#"{"version":"native-ui-document/1","nodes":[]}"#)
            .unwrap();
        assert!(ui.patch_state("other", StatePatch::default()).is_err());
    }
}
