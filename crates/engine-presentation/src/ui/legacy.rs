//! Retained window presentation. Logical UI coordinates never enter simulation.

use ai_game_rendering::draw_types::GpuPrimitive;
use crate::projection::draw::RenderItem;
use ai_game_ui::{
    Rect,
    document::Kind,
    interaction::{Input, Routed},
    session::Session,
};
use serde_json::{Value, json};
use std::{collections::BTreeMap, sync::Arc};

struct CachedPaint {
    bounds: Rect,
    clipped: Rect,
    kind: Kind,
    enabled: bool,
    text: String,
    viewport: [f64; 2],
    focused: bool,
    pieces: Vec<GpuPrimitive>,
}
impl CachedPaint {
    fn matches(
        &self,
        node: &ai_game_ui::document::ResolvedNode,
        viewport: [f64; 2],
        focused: bool,
    ) -> bool {
        self.bounds == node.bounds
            && self.clipped == node.clipped
            && self.kind == node.kind
            && self.enabled == node.enabled
            && self.text == node.text
            && self.viewport == viewport
            && self.focused == focused
    }
}

#[derive(Clone)]
pub struct PaintInput {
    nodes: Arc<Vec<ai_game_ui::document::ResolvedNode>>,
    pub view: ai_game_interaction::ui::View,
    viewport: [f64; 2],
    focus: Option<String>,
}
impl PaintInput {
    pub fn same(&self, other: &Self) -> bool {
        Arc::ptr_eq(&self.nodes, &other.nodes)
            && self.viewport == other.viewport
            && self.focus == other.focus
    }
}

#[derive(Default)]
pub struct Painter {
    paint: Vec<GpuPrimitive>,
    backgrounds: BTreeMap<String, (usize, usize)>,
    paint_cache: Vec<Option<CachedPaint>>,
    focus_updates: u64,
    paint_rebuilds: u64,
    paint_nodes_built: u64,
    previous: Option<PaintInput>,
    viewport: [f64; 2],
}
pub struct Ui {
    paint_owner: Painter,
    detached: bool,
    paint_report: Value,
    model: crate::ui::layout::Preparation<Session>,
}
impl Ui {
    pub fn open(program: &Value) -> Result<Option<Self>, String> {
        let Some(bundle) = program.get("ui") else {
            return Ok(None);
        };
        let actions = serde_json::from_value(program["program"]["input_actions"].clone())
            .map_err(|_| "NATIVE_UI_BUNDLE_BINDING")?;
        crate::ui::bundle::validate_source(
            bundle,
            &actions,
            program.pointer("/program/registry"),
        )?;
        let Some(entry) = bundle["entry"].as_str() else {
            return Ok(None);
        };
        let source = bundle["documents"]
            .as_array()
            .and_then(|d| d.iter().find(|d| d["id"] == entry))
            .ok_or("NATIVE_UI_BUNDLE_ENTRY")?;
        let text = source["text"].as_str().ok_or("NATIVE_UI_BUNDLE_INVALID")?;
        let bindings = source["bindings"]
            .as_array()
            .unwrap()
            .iter()
            .map(|b| {
                (
                    b["node"].as_str().unwrap().to_owned(),
                    b["action"].as_str().unwrap().to_owned(),
                )
            })
            .collect();
        let state_limits = source["stateBindings"]
            .as_array()
            .into_iter()
            .flatten()
            .map(|b| {
                (
                    b["node"].as_str().unwrap().to_owned(),
                    b["maxTextBytes"].as_u64().unwrap() as usize,
                )
            })
            .collect();
        let mut result = Self {
            paint_owner: Painter::default(),
            detached: false,
            paint_report: Value::Null,
            model: crate::ui::layout::Preparation::new(
                entry.into(),
                text.as_bytes(),
                bindings,
                state_limits,
                false,
            )?,
        };
        if bundle["version"] == "native-ui-bundle/2" {
            let rows: Vec<((String, String), crate::ui::projection::Fields)> =
                serde_json::from_value(program["state"].clone())
                    .map_err(|_| "NATIVE_UI_STATE_INITIAL")?;
            let count = rows
                .iter()
                .filter(|((document, _), _)| document == entry)
                .count();
            let rows: BTreeMap<_, _> = rows.into_iter().collect();
            if count != result.model.state_limits.len()
                || rows
                    .keys()
                    .filter(|(document, _)| document == entry)
                    .count()
                    != count
            {
                return Err("NATIVE_UI_STATE_INITIAL".into());
            }
            result.commit(&rows)?;
        }
        Ok(Some(result))
    }
    pub fn commit(
        &mut self,
        rows: &BTreeMap<(String, String), crate::ui::projection::Fields>,
    ) -> Result<bool, String> {
        self.model.commit(rows)
    }
    pub fn resize(&mut self, physical: [u32; 2], scale: f64) -> Result<(), String> {
        self.model.resize(physical, scale)
    }
    pub fn input(&mut self, input: Input) -> Result<(Routed, Option<String>), String> {
        self.model.input(input)
    }
    pub fn wheel(&mut self, p: [f64; 2], d: f64, u: u8) -> Result<bool, String> {
        self.model.wheel(p, d, u)
    }
    pub fn accessibility(&self)->Option<ai_game_core::accessibility::Tree>{self.model.input.accessibility()}
    pub fn thumb_hit(&self, point: [f64; 2], action: Option<&str>) -> ai_game_interaction::thumb_controls::Hit<'_> {
        self.model.input.thumb_hit(point, action)
    }
    pub fn accessible_focus(&mut self,r:&ai_game_core::accessibility::Request)->Result<(),String>{self.model.input.accessible_focus(r)}
    pub fn target(&self, node: &str, session: &str) -> ai_game_runtime::input::UiTarget {
        self.model.input.target(node, session)
    }
    pub fn require_presentation(&mut self) {
        self.model.input.require_presentation();
    }
    pub fn presented(
        &mut self,
        view: &ai_game_interaction::ui::View,
    ) -> Result<bool, String> {
        self.model.input.presented(view)
    }
    pub fn paint_input(&mut self) -> PaintInput {
        let (nodes, view) = self.model.capture().expect("live legacy UI");
        PaintInput {
            nodes,
            view,
            viewport: self.model.viewport,
            focus: self.model.input.focused().map(str::to_owned),
        }
    }
    pub fn detach_painter(&mut self) -> Option<Painter> {
        if self.detached {
            return None;
        }
        self.detached = true;
        Some(std::mem::take(&mut self.paint_owner))
    }
    pub fn painted(&mut self, report: Value) {
        self.paint_report = report;
    }
    pub fn append(&mut self, items: &mut Vec<RenderItem>) -> Result<(), String> {
        if self.detached {
            return Err("NATIVE_UI_PAINT_OWNER_DETACHED".into());
        }
        let input = self.paint_input();
        self.paint_owner.append(input, items)
    }
    pub fn report(&self) -> Value {
        let paint = if self.detached {
            self.paint_report.clone()
        } else {
            self.paint_owner.report()
        };
        let state: Vec<_> = self.model.layout().unwrap().nodes().iter().filter(|node| self.model.state_limits.contains_key(&node.id)).map(|node| serde_json::json!({"node":node.id,"text":node.text,"visible":node.visible,"enabled":node.enabled})).collect();
        serde_json::json!({"version":"native-ui-window/1","document":self.model.input.document,"preparedView":self.model.prepared_version(),"visibleView":self.model.input.visible_version(),"bindings":self.model.input.bindings,"work":self.model.layout().unwrap().work(),"paintRebuilds":paint["paintRebuilds"],"paintNodesBuilt":paint["paintNodesBuilt"],"focusUpdates":paint["focusUpdates"],"lastPointer":self.model.input.last_pointer,"primitives":paint["primitives"],"accepted":self.model.input.accepted,"consumed":self.model.input.consumed,"activated":self.model.input.activated,"focus":self.model.input.focused(),"viewport":self.model.viewport,"state":state})
    }
}
impl Painter {
    pub fn view(&self) -> Option<ai_game_interaction::ui::View> {
        self.previous.as_ref().map(|p| p.view.clone())
    }

    pub fn report(&self) -> Value {
        json!({"paintRebuilds":self.paint_rebuilds,"paintNodesBuilt":self.paint_nodes_built,"focusUpdates":self.focus_updates,"primitives":self.paint.len()})
    }
    pub fn append(
        &mut self,
        input: PaintInput,
        items: &mut Vec<RenderItem>,
    ) -> Result<(), String> {
        let changed = self
            .previous
            .as_ref()
            .is_none_or(|p| !Arc::ptr_eq(&p.nodes, &input.nodes) || p.viewport != input.viewport);
        if changed {
            self.viewport = input.viewport;
            self.paint_cache.resize_with(input.nodes.len(), || None);
            self.rebuild(&input)?;
        } else if self.previous.as_ref().and_then(|p| p.focus.as_deref()) != input.focus.as_deref()
        {
            for id in self
                .previous
                .as_ref()
                .and_then(|p| p.focus.as_deref())
                .into_iter()
                .chain(input.focus.as_deref())
            {
                if let Some(&(index, node_index)) = self.backgrounds.get(id) {
                    let focused = input.focus.as_deref() == Some(id);
                    self.paint[index].color = if focused {
                        [0.42, 0.51, 0.3, 1.]
                    } else {
                        [0.2, 0.29, 0.35, 1.]
                    };
                    if let Some(cached) = &mut self.paint_cache[node_index] {
                        cached.focused = focused;
                        if let Some(background) = cached.pieces.first_mut() {
                            background.color = self.paint[index].color;
                        }
                    }
                    self.focus_updates += 1;
                }
            }
        }
        self.previous = Some(input);
        items.extend(self.paint.iter().copied().map(RenderItem::UiPrimitive));
        Ok(())
    }
    fn rebuild(&mut self, input: &PaintInput) -> Result<(), String> {
        self.paint.clear();
        self.backgrounds.clear();
        let height = self.viewport[1] as f32;
        for (index, node) in input.nodes.iter().enumerate() {
            if !node.visible || node.clipped.width <= 0. || node.clipped.height <= 0. {
                self.paint_cache[index] = None;
                continue;
            }
            let clip = node.clipped;
            if node.kind == Kind::Button {
                self.backgrounds
                    .insert(node.id.clone(), (self.paint.len(), index));
            }
            let focused = input.focus.as_deref() == Some(node.id.as_str());
            if let Some(cached) = self.paint_cache[index]
                .as_ref()
                .filter(|cached| cached.matches(node, self.viewport, focused))
            {
                if self.paint.len() + cached.pieces.len() > 262_144 {
                    return Err("NATIVE_UI_PAINT_LIMIT".into());
                }
                self.paint.extend_from_slice(&cached.pieces);
                continue;
            }
            self.paint_nodes_built += 1;
            let start = self.paint.len();
            let mut pieces = vec![];
            let layer = 20_000. + index as f32 * 2.;
            if node.kind != Kind::Label {
                pieces.push(GpuPrimitive {
                    position: [
                        node.bounds.x as f32,
                        height - (node.bounds.y + node.bounds.height) as f32,
                    ],
                    size: [node.bounds.width as f32, node.bounds.height as f32],
                    layer,
                    color: if focused {
                        [0.42, 0.51, 0.3, 1.]
                    } else if node.kind == Kind::Button {
                        [0.2, 0.29, 0.35, 1.]
                    } else {
                        [0.09, 0.14, 0.17, 1.]
                    },
                    basis: [1., 0., 0., 1.],
                });
            }
            if !node.text.is_empty() {
                let center = node.kind == Kind::Button;
                ai_game_rendering::unicode_text::push_text_bounded(
                    &mut pieces,
                    &node.text,
                    [
                        (node.bounds.x + if center { node.bounds.width / 2. } else { 0. }) as f32,
                        height - (node.bounds.y + node.bounds.height / 2.) as f32,
                    ],
                    24.,
                    [0.94, 0.96, 0.98, if node.enabled { 1. } else { 0.5 }],
                    if center { "center" } else { "left" },
                    layer + 1.,
                    262_144 - self.paint.len(),
                )?;
            }
            for mut piece in pieces {
                let left = piece.position[0].max(clip.x as f32);
                let bottom = piece.position[1].max(height - (clip.y + clip.height) as f32);
                let right = (piece.position[0] + piece.size[0]).min((clip.x + clip.width) as f32);
                let top = (piece.position[1] + piece.size[1]).min(height - clip.y as f32);
                if right <= left || top <= bottom {
                    continue;
                }
                piece.position = [
                    left * 1280. / self.viewport[0] as f32,
                    bottom * 720. / height,
                ];
                piece.size = [
                    (right - left) * 1280. / self.viewport[0] as f32,
                    (top - bottom) * 720. / height,
                ];
                if self.paint.len() >= 262_144 {
                    return Err("NATIVE_UI_PAINT_LIMIT".into());
                }
                self.paint.push(piece);
            }
            self.paint_cache[index] = Some(CachedPaint {
                bounds: node.bounds,
                clipped: node.clipped,
                kind: node.kind,
                enabled: node.enabled,
                text: node.text.clone(),
                viewport: self.viewport,
                focused,
                pieces: self.paint[start..].to_vec(),
            });
        }
        self.paint_rebuilds += 1;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use ai_game_ui::interaction::Key;
    use serde_json::json;
    use sha2::{Digest, Sha256};
    fn ui() -> Ui {
        let text = include_str!("../../../../tests/fixtures/r10-ui-source/menu.ui.json");
        Ui::open(&json!({"program":{"input_actions":{"input:start":"number"}},"ui":{"version":"native-ui-bundle/1","entry":"ui:menu","documents":[{"id":"ui:menu","text":text,"sha256":format!("{:x}",Sha256::digest(text.as_bytes())),"bindings":[{"node":"menu:start","action":"input:start"}]}]}})).unwrap().unwrap()
    }
    #[test]
    fn coalesced_ui_capture_preserves_initial_painter_and_latest_focus() {
        use crate::ui::context::PaintFrame;
        let mut ui = ui();
        let first = PaintFrame::V1(ui.paint_input(), ui.detach_painter());
        ui.input(Input::KeyDown {
            key: Key::Tab,
            shift: false,
        })
        .unwrap();
        ui.input(Input::KeyUp(Key::Tab)).unwrap();
        let mut latest = PaintFrame::V1(ui.paint_input(), ui.detach_painter());
        latest.inherit_owner(first).unwrap();
        let mut owner = None;
        let mut items = vec![];
        latest.append(&mut owner, &mut items).unwrap();
        assert!(!items.is_empty());
        assert!(owner.is_some());
        owner.unwrap().close().unwrap();
    }
    #[test]
    fn detached_legacy_painter_preserves_cached_focus_and_new_text() {
        let mut interaction = ui();
        let mut reference = ui();
        let first = interaction.paint_input();
        let same = interaction.paint_input();
        assert!(Arc::ptr_eq(&first.nodes, &same.nodes));
        let mut painter = interaction.detach_painter().unwrap();
        let mut items = vec![];
        painter.append(first, &mut items).unwrap();
        for state in [&mut interaction, &mut reference] {
            state
                .input(Input::KeyDown {
                    key: Key::Tab,
                    shift: false,
                })
                .unwrap();
            state.input(Input::KeyUp(Key::Tab)).unwrap();
        }
        let mut actual = vec![];
        painter
            .append(interaction.paint_input(), &mut actual)
            .unwrap();
        let mut expected = vec![];
        reference.append(&mut expected).unwrap();
        assert_eq!(format!("{actual:?}"), format!("{expected:?}"));
        assert_eq!(painter.paint_rebuilds, 1);
        assert_eq!(painter.focus_updates, 1);
        interaction.painted(painter.report());
        assert_eq!(interaction.report()["focusUpdates"], 1);
        assert_eq!(
            interaction.append(&mut vec![]).unwrap_err(),
            "NATIVE_UI_PAINT_OWNER_DETACHED"
        );
    }
    #[test]
    fn native_ui_single_text_change_rebuilds_only_affected_paint() {
        use crate::ui::projection::Fields;
        let mut ui = ui();
        ui.model.state_limits.insert("menu:title".into(), 128);
        ui.append(&mut vec![]).unwrap();
        let initial = ui.paint_owner.paint_nodes_built;
        assert!(initial > 1);
        let rows = [(
            (ui.model.input.document.clone(), "menu:title".into()),
            Fields {
                text: "一次更新".into(),
                visible: true,
                enabled: true,
            },
        )]
        .into();
        ui.commit(&rows).unwrap();
        ui.append(&mut vec![]).unwrap();
        assert_eq!(ui.paint_owner.paint_nodes_built - initial, 1);
        let after = ui.paint_owner.paint_nodes_built;
        for _ in 0..128 {
            ui.commit(&rows).unwrap();
            ui.append(&mut vec![]).unwrap();
        }
        assert_eq!(ui.paint_owner.paint_nodes_built, after);
    }
    #[test]
    fn native_ui_cached_paint_matches_full_generation_after_invalidation() {
        use crate::ui::projection::Fields;
        fn equivalent(ui: &mut Ui) {
            ui.append(&mut vec![]).unwrap();
            let cached: Vec<u8> = bytemuck::cast_slice(&ui.paint_owner.paint).to_vec();
            assert!(
                ui.paint_owner
                    .paint_cache
                    .iter()
                    .flatten()
                    .map(|cache| cache.pieces.len())
                    .sum::<usize>()
                    <= 262_144
            );
            for cache in &mut ui.paint_owner.paint_cache {
                *cache = None;
            }
            ui.paint_owner.previous = None;
            ui.append(&mut vec![]).unwrap();
            assert_eq!(
                bytemuck::cast_slice::<GpuPrimitive, u8>(&ui.paint_owner.paint),
                cached
            );
        }
        let mut ui = ui();
        ui.model.state_limits.insert("menu:title".into(), 128);
        ui.model.state_limits.insert("menu:start".into(), 128);
        equivalent(&mut ui);
        ui.input(Input::KeyDown {
            key: Key::Tab,
            shift: false,
        })
        .unwrap();
        ui.input(Input::KeyUp(Key::Tab)).unwrap();
        equivalent(&mut ui);
        for (node, text, visible, enabled) in [
            ("menu:title", "缓存中文", true, true),
            ("menu:start", "禁用", true, false),
            ("menu:start", "隐藏", false, true),
            ("menu:start", "重现", true, true),
        ] {
            let rows = [(
                (ui.model.input.document.clone(), node.into()),
                Fields {
                    text: text.into(),
                    visible,
                    enabled,
                },
            )]
            .into();
            ui.commit(&rows).unwrap();
            equivalent(&mut ui);
        }
        ui.resize([640, 360], 1.).unwrap();
        equivalent(&mut ui);
        ui.resize([1920, 1080], 1.5).unwrap();
        equivalent(&mut ui);
    }
    #[test]
    fn native_ui_state_patch_is_atomic_and_equal_updates_keep_paint() {
        use crate::ui::projection::Fields;
        let mut ui = ui();
        ui.model.state_limits.insert("menu:title".into(), 9);
        let fields = Fields {
            text: "九个字".into(),
            visible: true,
            enabled: true,
        };
        let mut rows: BTreeMap<_, _> = [(
            (ui.model.input.document.clone(), "menu:title".into()),
            fields.clone(),
        )]
        .into();
        ui.commit(&rows).unwrap();
        ui.append(&mut vec![]).unwrap();
        let before = ui.model.layout().unwrap().work().patched_nodes;
        for _ in 0..128 {
            ui.commit(&rows).unwrap();
            ui.append(&mut vec![]).unwrap();
        }
        assert_eq!(ui.paint_owner.paint_rebuilds, 1);
        assert_eq!(ui.model.layout().unwrap().work().patched_nodes, before);
        rows.values_mut().next().unwrap().text = "超过九字节".into();
        assert!(ui.commit(&rows).is_err());
        rows.values_mut().next().unwrap().text = "更新".into();
        rows.insert((ui.model.input.document.clone(), "unknown".into()), fields);
        assert!(ui.commit(&rows).is_err());
        assert_eq!(ui.model.layout().unwrap().work().patched_nodes, before);
        assert!(ui.model.prepared());
    }
    #[test]
    fn native_ui_window_retains_layout_and_paint_between_frames() {
        let mut ui = ui();
        for _ in 0..120 {
            ui.append(&mut vec![]).unwrap();
        }
        assert_eq!(ui.paint_owner.paint_rebuilds, 1);
        assert_eq!(ui.model.layout().unwrap().work().parse_attempts, 1);
        ui.resize([1920, 1080], 1.5).unwrap();
        ui.append(&mut vec![]).unwrap();
        assert_eq!(ui.paint_owner.paint_rebuilds, 1);
        assert_eq!(ui.model.layout().unwrap().work().layout_attempts, 1);
        ui.input(Input::KeyDown {
            key: Key::Tab,
            shift: false,
        })
        .unwrap();
        ui.input(Input::KeyUp(Key::Tab)).unwrap();
        ui.append(&mut vec![]).unwrap();
        assert_eq!(ui.paint_owner.paint_rebuilds, 1);
        assert_eq!(ui.paint_owner.focus_updates, 1);
        ui.input(Input::KeyDown {
            key: Key::Enter,
            shift: false,
        })
        .unwrap();
        assert_eq!(
            ui.input(Input::KeyUp(Key::Enter)).unwrap().1.as_deref(),
            Some("input:start")
        );
        assert_eq!(ui.input(Input::KeyUp(Key::Enter)).unwrap().1, None);
        ui.input(Input::Blur).unwrap();
        assert_eq!(ui.input(Input::PointerUp([180., 210.])).unwrap().1, None);
    }
    #[test]
    fn native_ui_window_bounds_resize_and_clipping() {
        let mut ui = ui();
        ui.resize([640, 360], 1.).unwrap();
        ui.append(&mut vec![]).unwrap();
        for p in &ui.paint_owner.paint {
            assert!(p.position[0] >= 0. && p.position[1] >= 0.);
            assert!(p.position[0] + p.size[0] <= 1280.01 && p.position[1] + p.size[1] <= 720.01);
        }
        assert!(ui.resize([1280, 720], f64::NAN).is_err());
        ui.resize([0, 0], 1.).unwrap();
        assert_eq!(ui.model.viewport, [640., 360.]);
        assert!(
            ui.input(Input::PointerDown([180., 210.]))
                .unwrap()
                .0
                .consumed
        );
        assert_eq!(
            ui.input(Input::PointerUp([180., 210.]))
                .unwrap()
                .1
                .as_deref(),
            Some("input:start")
        );
    }
    #[test]
    fn native_ui_window_text_budget_stops_emission() {
        let mut out = vec![];
        assert!(
            ai_game_rendering::unicode_text::push_text_bounded(
                &mut out,
                "中文",
                [0., 0.],
                24.,
                [1.; 4],
                "left",
                1.,
                10
            )
            .is_err()
        );
        assert_eq!(out.len(), 10);
    }
}
