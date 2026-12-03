//! Input ownership and visibility admission. Layout and prepared nodes belong
//! to the visual owner; only a presented view grants hit-test authority.
use ai_game_ui::{
    Rect,
    interaction::{Control, Input, Interaction, Key, Routed},
};
use std::{
    collections::BTreeMap,
    sync::{
        Arc,
        atomic::{AtomicU64, Ordering},
    },
};

#[derive(Clone, Debug, PartialEq, serde::Serialize, serde::Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Fields {
    pub text: String,
    pub visible: bool,
    pub enabled: bool,
}

#[derive(Clone, Debug)]
pub struct View {
    owner: u64,
    version: u64,
    controls: Arc<Vec<Control>>,
    hits: Arc<Vec<(String, Rect)>>,
    semantics: Arc<Vec<ai_game_core::accessibility::Node>>,
    semantic_error:Option<&'static str>,
}
impl View {
    /// Opaque owner/version identity for matching presentation receipts, never authority to forge geometry.
    pub fn identity(&self) -> (u64,u64) { (self.owner,self.version) }
    pub fn version(&self) -> u64 {
        self.version
    }
}
static OWNERS: AtomicU64 = AtomicU64::new(1);

#[derive(Debug)]
pub struct Model {
    pub document: String,
    pub bindings: BTreeMap<String, String>,
    routing: Interaction,
    owner: u64,
    prepared: u64,
    visible: u64,
    shown: Option<View>,
    pending_focus: Option<(String, u64)>,
    deferred: bool,
    closed: bool,
    pub accepted: u64,
    pub consumed: u64,
    pub activated: u64,
    pub last_pointer: Option<[f64; 2]>,
}
impl Model {
    pub fn new(document: String, bindings: BTreeMap<String, String>) -> Self {
        Self {
            document,
            bindings,
            routing: Default::default(),
            owner: OWNERS.fetch_add(1, Ordering::Relaxed),
            prepared: 0,
            visible: 0,
            shown: None,
            pending_focus: None,
            deferred: false,
            closed: false,
            accepted: 0,
            consumed: 0,
            activated: 0,
            last_pointer: None,
        }
    }
    pub fn ensure_open(&self) -> Result<(), String> {
        if self.closed {
            Err("NATIVE_UI_CLOSED".into())
        } else {
            Ok(())
        }
    }
    pub fn focused(&self) -> Option<&str> {
        self.routing.focused()
    }
    pub fn pressed(&self) -> Option<&str> {
        self.routing.pressed()
    }
    pub fn visible_version(&self) -> u64 {
        self.visible
    }
    /// Query the top visible control using the same eligibility and stacking
    /// rules as primary-pointer routing. Prepared-but-unpresented controls
    /// cannot claim a touch.
    pub fn thumb_hit(&self, point: [f64; 2], stick_action: Option<&str>) -> crate::thumb_controls::Hit<'_> {
        use crate::thumb_controls::Hit;
        let target = self.shown.as_ref().and_then(|v| v.controls.iter().rev().find(|c| c.visible && c.enabled && c.bounds.contains(point)));
        match target {
            Some(c) if stick_action.is_some() && self.bindings.get(&c.id).map(String::as_str) == stick_action => Hit::Stick(&c.id, c.bounds),
            Some(_) => Hit::Button,
            None => Hit::Background,
        }
    }
    pub fn requires_presentation(&self) -> bool {
        self.deferred
    }
    pub fn require_presentation(&mut self) {
        self.deferred = true;
        self.visible = 0;
        self.shown = None;
        self.pending_focus = None;
        self.routing.replace(vec![]).expect("empty controls");
    }
    pub fn target(&self, node: &str, session: &str) -> ai_game_runtime::input::UiTarget {
        ai_game_runtime::input::UiTarget {
            session: session.into(),
            document: self.document.clone(),
            node: node.into(),
            view: self.visible,
        }
    }
    /// Register an immutable prepared result without installing its geometry.
    pub fn prepare(
        &mut self,
        version: u64,
        controls: Vec<Control>,
        hits: Vec<(String, Rect)>,
    ) -> Result<View, String> {
        self.ensure_open()?;
        if version <= self.prepared {
            return Err("NATIVE_UI_VIEW_ORDER".into());
        }
        let view = View {
            owner: self.owner,
            version,
            controls: Arc::new(controls),
            hits: Arc::new(hits),
            semantics: Arc::new(Vec::new()),
            semantic_error:None,
        };
        self.prepared = version;
        Ok(view)
    }
    pub fn prepare_semantic(&mut self, version:u64, controls:Vec<Control>, hits:Vec<(String,Rect)>, nodes:Result<Vec<ai_game_core::accessibility::Node>, &'static str>) -> Result<View,String> {
        let mut view=self.prepare(version,controls,hits)?;match nodes{Ok(nodes)=>view.semantics=Arc::new(nodes),Err(error)=>view.semantic_error=Some(error)};Ok(view)
    }
    pub fn accessibility(&self) -> Option<ai_game_core::accessibility::Tree> {
        if self.closed {return None;}
        self.shown.as_ref().map(|v|ai_game_core::accessibility::Tree{diagnostic:v.semantic_error,owner:v.owner,revision:v.version,nodes:v.semantics.clone(),focus:self.focused().map(str::to_owned)})
    }
    pub fn accessible_focus(&mut self, request:&ai_game_core::accessibility::Request) -> Result<(),String> {
        self.ensure_open()?;
        let v=self.shown.as_ref().ok_or("ACCESSIBILITY_NOT_PRESENTED")?;
        if request.owner!=v.owner || request.revision!=v.version {return Err("ACCESSIBILITY_STALE_ACTION".into());}
        if !v.semantics.iter().any(|n|n.id==request.target && n.enabled && n.role==ai_game_core::accessibility::Role::Button) {return Err("ACCESSIBILITY_ACTION_TARGET".into());}
        self.routing.focus_control(&request.target);
        if self.focused()!=Some(request.target.as_str()){return Err("ACCESSIBILITY_ACTION_TARGET".into());} Ok(())
    }
    /// Install visible hit-test authority. The result requests another paint
    /// only when this admission changes focus, not merely the visible version.
    pub fn presented(&mut self, view: &View) -> Result<bool, String> {
        self.ensure_open()?;
        if view.owner != self.owner {
            return Err("NATIVE_UI_VIEW_OWNER".into());
        }
        if view.version < self.visible {
            return Err("NATIVE_UI_VIEW_ORDER".into());
        }
        if view.version == self.visible {
            return Ok(false);
        }
        if view.version > self.prepared {
            return Err("NATIVE_UI_VIEW_FUTURE".into());
        }
        let previous_focus=self.routing.focused().map(str::to_owned);
        self.routing
            .replace((*view.controls).clone())
            .map_err(|_| "NATIVE_UI_VIEW_INVALID")?;
        if self
            .pending_focus
            .as_ref()
            .is_some_and(|(_, version)| *version <= view.version)
        {
            let (id, _) = self.pending_focus.take().unwrap();
            self.routing.focus_control(&id);
        }
        self.visible = view.version;
        self.shown = Some(view.clone());
        Ok(previous_focus.as_deref()!=self.routing.focused())
    }
    /// Semantic traversal asks geometry to reveal a target. Key ownership stays here.
    pub fn navigation(&self, input: Input) -> Result<Option<(Option<String>, bool)>, String> {
        self.ensure_open()?;
        Ok(match input {
            Input::Navigate { previous } => Some((self.focused().map(str::to_owned),previous)),
            Input::KeyDown {
                key: Key::Tab,
                shift,
            } if !self.routing.tab_held() => Some((self.focused().map(str::to_owned), shift)),
            _ => None,
        })
    }
    pub fn focus_prepared(&mut self, id: String, version: u64) {
        if self.visible >= version {
            self.routing.focus_control(&id);
        } else {
            self.pending_focus = Some((id, version));
        }
    }
    pub fn input(&mut self, input: Input) -> Result<(Routed, Option<String>), String> {
        self.ensure_open()?;
        if let Input::PointerDown(p) | Input::PointerUp(p) = input {
            self.last_pointer = Some(p);
        }
        if matches!(input, Input::Blur) {
            self.pending_focus = None;
        }
        let routed = self.routing.route(input);
        let action = routed
            .activated
            .as_ref()
            .and_then(|id| self.bindings.get(id))
            .cloned();
        self.accepted += 1;
        self.consumed += u64::from(routed.consumed);
        self.activated += u64::from(action.is_some());
        Ok((routed, action))
    }
    pub fn wheel_target(
        &self,
        point: [f64; 2],
        delta: f64,
        unit: u8,
    ) -> Result<Option<String>, String> {
        self.ensure_open()?;
        if point
            .iter()
            .any(|n| !n.is_finite() || n.abs() > ai_game_ui::LIMIT)
            || !delta.is_finite()
            || delta.abs() > ai_game_ui::LIMIT
            || unit > 2
        {
            return Err("NATIVE_UI_WHEEL".into());
        }
        Ok(self
            .shown
            .as_ref()
            .and_then(|v| v.hits.iter().rev().find(|(_, r)| r.contains(point)))
            .map(|(id, _)| id.clone()))
    }
    pub fn wheel_consumed(&mut self, consumed: bool) {
        self.accepted += 1;
        self.consumed += u64::from(consumed);
    }
    pub fn close(&mut self) {
        self.closed = true;
        self.routing = Default::default();
        self.shown = None;
        self.pending_focus = None;
        self.bindings.clear();
    }
}
