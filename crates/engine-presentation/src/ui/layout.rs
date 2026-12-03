//! Layout/source caches and prepared UI results. Visible input is owned by
//! interaction::Model; no layout completion directly grants hit-test authority.
use ai_game_interaction::ui::{Fields, Model, View};
use ai_game_ui::{
    Rect,
    document::DocumentError,
    document_v2::retained::{Delta, RetainedLayout},
    interaction::{Control, Input, Routed},
    session::{Session, StatePatch},
};
use std::{collections::BTreeMap, sync::Arc};
pub trait Layout: std::fmt::Debug {
    const DPI_PAINT: bool;
    type Node: Clone + std::fmt::Debug;
    fn create(source: &[u8], viewport: Rect, observe: bool) -> Result<Self, DocumentError>
    where
        Self: Sized;
    fn nodes(&self) -> &[Self::Node];
    fn controls(nodes: &[Self::Node]) -> Vec<Control>;
    fn semantics(nodes:&[Self::Node])->Result<Vec<ai_game_core::accessibility::Node>, &'static str>;
    fn hits(nodes: &[Self::Node]) -> Vec<(String, Rect)>;
    fn wheel_target(
        &mut self,
        node: &str,
        delta: f64,
        unit: u8,
    ) -> Result<(bool, bool), DocumentError>;
    fn resize(&mut self, viewport: Rect) -> Result<bool, DocumentError>;
    fn patch(&mut self, patches: Vec<(&str, StatePatch)>) -> Result<bool, DocumentError>;
    fn defer(&mut self);
    fn reveal(
        &mut self,
        current: Option<&str>,
        reverse: bool,
    ) -> Result<Option<(String, bool)>, DocumentError>;
}
impl Layout for Session {
    const DPI_PAINT: bool = false;
    type Node = ai_game_ui::document::ResolvedNode;
    fn semantics(nodes:&[Self::Node])->Result<Vec<ai_game_core::accessibility::Node>, &'static str>{ai_game_ui::accessibility::legacy(nodes)}
    fn create(s: &[u8], v: Rect, _: bool) -> Result<Self, DocumentError> {
        Self::new(s, v)
    }
    fn nodes(&self) -> &[Self::Node] {
        self.nodes()
    }
    fn controls(n: &[Self::Node]) -> Vec<Control> {
        n.iter().filter_map(Self::Node::control).collect()
    }
    fn hits(nodes: &[Self::Node]) -> Vec<(String, Rect)> {
        nodes
            .iter()
            .filter(|n| n.visible && n.enabled)
            .map(|n| (n.id.clone(), n.clipped))
            .collect()
    }
    fn wheel_target(&mut self, n: &str, d: f64, u: u8) -> Result<(bool, bool), DocumentError> {
        self.wheel_target(n, d, u)
    }
    fn resize(&mut self, v: Rect) -> Result<bool, DocumentError> {
        self.resize(v)
    }
    fn patch(&mut self, p: Vec<(&str, StatePatch)>) -> Result<bool, DocumentError> {
        self.patch_document_states(p)
            .map(|d| !d.changed_ids.is_empty())
    }
    fn defer(&mut self) {
        self.defer_controls();
    }
    fn reveal(
        &mut self,
        current: Option<&str>,
        reverse: bool,
    ) -> Result<Option<(String, bool)>, DocumentError> {
        self.reveal_next(current, reverse)
    }
}
fn changed(d: Delta) -> bool {
    !d.removed.is_empty() || !d.updates.is_empty() || d.order.is_some()
}
impl Layout for RetainedLayout {
    const DPI_PAINT: bool = true;
    type Node = ai_game_ui::document_v2::ResolvedNode;
    fn semantics(nodes:&[Self::Node])->Result<Vec<ai_game_core::accessibility::Node>, &'static str>{ai_game_ui::accessibility::styled(nodes)}
    fn create(s: &[u8], v: Rect, o: bool) -> Result<Self, DocumentError> {
        Self::new(s, v, o, ai_game_text::select_metrics)
    }
    fn nodes(&self) -> &[Self::Node] {
        self.nodes()
    }
    fn controls(n: &[Self::Node]) -> Vec<Control> {
        n.iter().filter_map(Self::Node::control).collect()
    }
    fn hits(nodes: &[Self::Node]) -> Vec<(String, Rect)> {
        nodes
            .iter()
            .filter(|n| n.visible && n.enabled)
            .map(|n| (n.id.clone(), n.clipped))
            .collect()
    }
    fn wheel_target(&mut self, n: &str, d: f64, u: u8) -> Result<(bool, bool), DocumentError> {
        self.wheel_target(n, d, u).map(|(r, d)| (r, changed(d)))
    }
    fn resize(&mut self, v: Rect) -> Result<bool, DocumentError> {
        self.resize(v).map(changed)
    }
    fn patch(&mut self, p: Vec<(&str, StatePatch)>) -> Result<bool, DocumentError> {
        self.patch_document_states(p).map(changed)
    }
    fn defer(&mut self) {
        self.defer_controls();
    }
    fn reveal(
        &mut self,
        current: Option<&str>,
        reverse: bool,
    ) -> Result<Option<(String, bool)>, DocumentError> {
        self.reveal_next(current, reverse)
            .map(|v| v.map(|(id, d)| (id, changed(d))))
    }
}

#[derive(Debug)]
pub struct Preparation<L: Layout> {
    pub input: Model,
    pub state_limits: BTreeMap<String, usize>,
    layout: Option<L>,
    nodes: Option<Arc<Vec<L::Node>>>,
    view: Option<View>,
    version: u64,
    pub viewport: [f64; 2],
    pub dpi: f32,
}
impl<L: Layout> Preparation<L> {
    pub fn new(
        document: String,
        source: &[u8],
        bindings: BTreeMap<String, String>,
        state_limits: BTreeMap<String, usize>,
        observe: bool,
    ) -> Result<Self, String> {
        let layout = L::create(source, Rect::new(0., 0., 1280., 720.).unwrap(), observe)
            .map_err(|e| format!("NATIVE_UI_OPEN: {e:?}"))?;
        Ok(Self::with_layout(document, bindings, state_limits, layout))
    }
    pub fn with_layout(document:String,bindings:BTreeMap<String,String>,state_limits:BTreeMap<String,usize>,mut layout:L)->Self {
        layout.defer();
        Self {
            input: Model::new(document, bindings),
            state_limits,
            layout: Some(layout),
            nodes: None,
            view: None,
            version: 1,
            viewport: [1280., 720.],
            dpi: 1.,
        }
    }
    pub fn prepared(&self) -> bool {
        self.nodes.is_some()
    }
    pub fn layout(&self) -> Option<&L> {
        self.layout.as_ref()
    }
    pub fn prepared_version(&self) -> u64 {
        self.version
    }
    fn sync_automatic(&mut self) -> Result<(), String> {
        if !self.input.requires_presentation() {
            let view = self.capture()?.1;
            self.input.presented(&view)?;
        }
        Ok(())
    }
    fn invalidate(&mut self, changed: bool) {
        if changed {
            self.nodes = None;
            self.view = None;
            self.version += 1;
        }
    }
    pub fn commit(&mut self, rows: &BTreeMap<(String, String), Fields>) -> Result<bool, String> {
        let mut patches = vec![];
        for ((document, node), fields) in rows {
            if document != &self.input.document {
                continue;
            }
            if !self
                .state_limits
                .get(node)
                .is_some_and(|limit| fields.text.len() <= *limit)
            {
                return Err("NATIVE_UI_STATE_PATCH".into());
            }
            patches.push((
                node.as_str(),
                StatePatch {
                    text: Some(fields.text.clone()),
                    visible: Some(fields.visible),
                    enabled: Some(fields.enabled),
                },
            ));
        }
        let changed = self
            .layout
            .as_mut()
            .ok_or("NATIVE_UI_CLOSED")?
            .patch(patches)
            .map_err(|e| format!("NATIVE_UI_STATE_PATCH: {e:?}"))?;
        self.invalidate(changed);
        Ok(changed)
    }
    pub fn resize(&mut self, physical: [u32; 2], scale: f64) -> Result<(), String> {
        if physical.contains(&0) {
            return Ok(());
        }
        if !scale.is_finite() || scale <= 0. || !(scale as f32).is_finite() || scale as f32 <= 0. {
            return Err("NATIVE_UI_SCALE".into());
        }
        let size = [
            f64::from(physical[0]) / scale,
            f64::from(physical[1]) / scale,
        ];
        let changed = self
            .layout
            .as_mut()
            .ok_or("NATIVE_UI_CLOSED")?
            .resize(Rect::new(0., 0., size[0], size[1]).map_err(|_| "NATIVE_UI_VIEWPORT")?)
            .map_err(|e| format!("NATIVE_UI_RESIZE: {e:?}"))?;
        self.invalidate(
            changed || size != self.viewport || (L::DPI_PAINT && scale as f32 != self.dpi),
        );
        self.viewport = size;
        self.dpi = scale as f32;
        Ok(())
    }

    pub fn input(&mut self, event: Input) -> Result<(Routed, Option<String>), String> {
        self.input.ensure_open()?;
        self.sync_automatic()?;
        let reveal = match self.input.navigation(event)? {
            Some((current, reverse)) => self
                .layout
                .as_mut()
                .ok_or("NATIVE_UI_CLOSED")?
                .reveal(current.as_deref(), reverse)
                .map_err(|e| format!("NATIVE_UI_INPUT: {e:?}"))?,
            None => None,
        };
        if let Some((_, changed)) = &reveal {
            self.invalidate(*changed);
            self.sync_automatic()?;
        }
        let result = self.input.input(event)?;
        if let Some((id, _)) = reveal {
            self.input.focus_prepared(id, self.version);
        }
        Ok(result)
    }
    pub fn wheel(&mut self, point: [f64; 2], delta: f64, unit: u8) -> Result<bool, String> {
        self.input.ensure_open()?;
        self.sync_automatic()?;
        let (consumed, changed) = match self.input.wheel_target(point, delta, unit)? {
            Some(node) => self
                .layout
                .as_mut()
                .ok_or("NATIVE_UI_CLOSED")?
                .wheel_target(&node, delta, unit)
                .map_err(|e| format!("NATIVE_UI_WHEEL: {e:?}"))?,
            None => (false, false),
        };
        self.invalidate(changed);
        self.input.wheel_consumed(consumed);
        Ok(consumed)
    }
    pub fn capture(&mut self) -> Result<(Arc<Vec<L::Node>>, View), String> {
        self.input.ensure_open()?;
        let layout = self.layout.as_ref().ok_or("NATIVE_UI_CLOSED")?;
        let nodes = self
            .nodes
            .get_or_insert_with(|| Arc::new(layout.nodes().to_vec()))
            .clone();
        if self.view.is_none() {
            self.view = Some(self.input.prepare_semantic(
                self.version,
                L::controls(&nodes),
                L::hits(&nodes),
                L::semantics(&nodes),
            )?);
        }
        Ok((nodes, self.view.as_ref().unwrap().clone()))
    }
    pub fn close(&mut self) {
        self.layout = None;
        self.nodes = None;
        self.view = None;
        self.state_limits.clear();
        self.input.close();
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn accessibility_uses_presented_nodes_and_rejects_replaced_or_closed_actions() {
        use ai_game_core::accessibility::{Request,Action};
        let mut ui=menu();ui.input.require_presentation();let (_,view)=ui.capture().unwrap();
        assert!(ui.input.accessibility().is_none());ui.input.presented(&view).unwrap();
        let tree=ui.input.accessibility().unwrap();tree.validate().unwrap();
        assert!(tree.nodes.iter().any(|n|n.id=="menu:start" && n.label=="开始游戏"));
        let request=Request{owner:tree.owner,revision:tree.revision,target:"menu:start".into(),action:Action::Focus};
        ui.input.accessible_focus(&request).unwrap();assert_eq!(ui.input.focused(),Some("menu:start"));
        assert!(Arc::ptr_eq(&tree.nodes,&ui.input.accessibility().unwrap().nodes));
        let mut wrong=request.clone();wrong.owner+=1;assert!(ui.input.accessible_focus(&wrong).is_err());
        ui.resize([600,400],1.).unwrap();let (_,next)=ui.capture().unwrap();
        assert_eq!(ui.input.accessibility().unwrap().revision,tree.revision);
        ui.input.presented(&next).unwrap();assert_eq!(ui.input.accessible_focus(&request),Err("ACCESSIBILITY_STALE_ACTION".into()));
        ui.close();assert!(ui.input.accessibility().is_none());assert!(ui.input.accessible_focus(&request).is_err());
    }
    fn menu() -> Preparation<Session> {
        Preparation::new(
            "ui:menu".into(),
            include_bytes!("../../../../tests/fixtures/r10-ui-source/menu.ui.json"),
            [("menu:start".into(), "input:go".into())].into(),
            [("menu:start".into(), 128)].into(),
            false,
        )
        .unwrap()
    }
    #[test]
    fn prepared_layout_reuses_unchanged_nodes_and_retires_old_version_only_after_last_consumer() {
        let mut ui = menu();
        ui.input.require_presentation();
        let (first, view) = ui.capture().unwrap();
        let lease = Arc::downgrade(&first);
        let (same, same_view) = ui.capture().unwrap();
        assert!(Arc::ptr_eq(&first, &same));
        assert_eq!(view.version(), same_view.version());
        ui.resize([1280, 720], 1.).unwrap();
        assert!(Arc::ptr_eq(&first, &ui.capture().unwrap().0));
        ui.input.presented(&view).unwrap();
        ui.resize([640, 360], 1.).unwrap();
        let (second, next) = ui.capture().unwrap();
        assert!(!Arc::ptr_eq(&first, &second));
        assert!(next.version() > view.version());
        assert_eq!(ui.input.visible_version(), view.version());
        ui.close();
        assert!(lease.upgrade().is_some());
        drop(first);
        drop(same);
        assert!(lease.upgrade().is_none());
        assert!(ui.input.presented(&next).is_err());
        assert!(ui.capture().is_err());
    }
    #[test]
    fn future_focus_waits_for_its_own_presented_geometry_and_blur_cancels_it() {
        let mut ui = menu();
        ui.input.require_presentation();
        let (_, first) = ui.capture().unwrap();
        ui.input
            .focus_prepared("menu:start".into(), first.version() + 1);
        ui.input.presented(&first).unwrap();
        assert_eq!(ui.input.focused(), None);
        ui.resize([640, 360], 1.).unwrap();
        let (_, next) = ui.capture().unwrap();
        ui.input.presented(&next).unwrap();
        assert_eq!(ui.input.focused(), Some("menu:start"));
        ui.input.input(Input::Blur).unwrap();
        ui.input
            .focus_prepared("menu:start".into(), next.version() + 1);
        ui.input.input(Input::Blur).unwrap();
        ui.resize([1280, 720], 1.).unwrap();
        let (_, last) = ui.capture().unwrap();
        ui.input.presented(&last).unwrap();
        assert_eq!(ui.input.focused(), None);
    }
}
