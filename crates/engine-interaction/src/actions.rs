//! Device state and action admission. Submitted batches belong to the consumer;
//! this owner retains only startup input and unsent cancellation fences.
use crate::audit::NativeInputAudit;
use serde_json::{Value, json};
use std::collections::{BTreeMap, BTreeSet};

pub const INPUT_LIMIT: usize = 256;
pub use ai_game_runtime::input::DeviceAction as Action;
pub type Sink<'a> = dyn Fn(&[Action], &str) -> Result<Vec<u64>, String> + 'a;

pub struct Actions {
    game_route: Option<ai_game_runtime::input::GameRoute>,
    suppressed: BTreeSet<String>,
    mapping_revision: u64,
    mapping_identity: String,
    recording: Option<crate::recording::Recorder>,
    restores: BTreeMap<String,f64>,
    bindings: Vec<(String, Vec<String>)>,
    declarations: Value,
    native: bool,
    held: BTreeMap<String, Action>,
    releases: BTreeSet<String>,
    pointer_position: Option<[f64; 2]>,
    surface: Option<crate::gestures::Gestures>,
    point_reported: bool,
    point_cancel_fence: Vec<Action>,
    thumbs: Option<crate::thumb_controls::Controls>,
    pub pending: Vec<Value>,
    pub audit: NativeInputAudit,
    pub last_receipt: Option<Value>,
    pub rejections: u64,
    pub shift: bool,
}
impl Actions {
    pub fn new(bindings: Vec<(String, Vec<String>)>, declarations: Option<Value>) -> Self {
        let mapping_identity=identity(&bindings,declarations.as_ref().unwrap_or(&Value::Null));
        let surface = Self::surface_mapping(&bindings);
        let thumbs = Self::thumb_mapping(&bindings);
        Self {
            game_route: None,
            suppressed: BTreeSet::new(),
            mapping_revision: 1,
            mapping_identity,
            recording: None,
            restores: BTreeMap::new(),
            bindings,
            native: declarations.is_some(),
            declarations: declarations.unwrap_or_default(),
            held: BTreeMap::new(),
            releases: BTreeSet::new(),
            pointer_position: None,
            surface,
            point_reported: false,
            point_cancel_fence: Vec::new(),
            thumbs,
            pending: vec![],
            audit: Default::default(),
            last_receipt: None,
            rejections: 0,
            shift: false,
        }
    }
    pub fn kind(&self, action: &str) -> Option<&str> {
        self.declarations[action].as_str()
    }
    /// Derived routing identity. Transition releases accepted device state;
    /// repeated physical-down samples cannot become a new press after resume.
    pub fn sync_game_route(&mut self, route: Option<ai_game_runtime::input::GameRoute>) {
        if route != self.game_route {
            if route.is_some() || self.game_route.is_some() {
                let mut suppressed = std::mem::take(&mut self.suppressed);
                suppressed.extend(self.held.keys().cloned());
                self.cancel_devices();
                // A thumb capture was retired with the old route. Only a fresh
                // contact start can supply these source values again.
                for axis in crate::thumb_controls::STICK { suppressed.remove(axis); }
                self.suppressed = suppressed;
            }
            self.game_route = route;
        }
    }
    pub fn game_route(&self) -> Option<&ai_game_runtime::input::GameRoute> { self.game_route.as_ref() }
    pub fn mapping_revision(&self) -> u64 {self.mapping_revision}
    pub fn mapping_identity(&self) -> &str {&self.mapping_identity}
    pub fn begin_recording(&mut self)->Result<(),&'static str> {
        if self.recording.is_some() || self.point_reported || !self.point_cancel_fence.is_empty() || !self.held.is_empty() || !self.releases.is_empty() || !self.restores.is_empty() {return Err("INPUT_RECORD_BUSY");}
        self.recording=Some(crate::recording::Recorder::new(self.mapping_revision,self.mapping_identity.clone()));Ok(())
    }
    pub fn finish_recording(&mut self)->Result<crate::recording::Tape,&'static str> {self.recording.take().map(|r|r.tape).ok_or("INPUT_RECORD_MISSING")}
    fn record(&mut self,actions:&[Action],tick:u64) {if let Some(t)=&mut self.recording {
        for a in actions {if a.ui.is_some() {t.tape.truncated=true;}else{t.push(crate::recording::Entry{tick,action:a.action.clone(),value:a.value});}}
    }}
    /// Compare-and-swap after complete validation. Old held actions enter the
    /// existing ordered release fence before any input under the new mapping.
    pub fn rebind(&mut self,expected:u64,bindings:Vec<(String,Vec<String>)>)->Result<u64,&'static str> {
        if self.recording.is_some() {return Err("INPUT_RECORD_BUSY");}
        if expected!=self.mapping_revision || expected==u64::MAX {return Err("INPUT_MAPPING_STALE");}
        let mut ids=BTreeSet::new();
        if bindings.len()>256 || bindings.iter().any(|(a,keys)|a.len()>240 || !self.supports(a) || !ids.insert(a) || keys.len()>32 || keys.iter().any(|k|k.is_empty() || k.len()>96 || k.chars().any(char::is_control) || (crate::devices::is_device_binding(k) && !crate::devices::valid_binding(k,self.kind(a))) || (crate::gestures::is_binding(k) && !crate::gestures::valid_binding(k,self.kind(a))))) {return Err("INPUT_MAPPING_INVALID");}
        self.cancel_devices();self.surface=Self::surface_mapping(&bindings);self.thumbs=Self::thumb_mapping(&bindings);self.bindings=bindings;self.mapping_revision+=1;self.mapping_identity=identity(&self.bindings,&self.declarations);Ok(self.mapping_revision)
    }
    /// Continuous controls aggregate the strongest source (stable source order
    /// resolves ties). Admission failure cannot partially change held state.
    pub fn sample(&mut self,source:&str,physical:&str,value:f64,tick:u64,blocked:Option<&str>,sink:Option<&Sink<'_>>)->bool {
        let Some(action)=self.held.get(source).map(|a|a.action.clone()).or_else(||self.binding(physical)) else{return false;};
        if crate::devices::is_device_binding(physical) && !crate::devices::valid_binding(physical,self.kind(&action)) {return false;}
        if physical == crate::devices::SPEECH_OUTPUT_LEVEL && value < 0. { return false; }
        if physical == crate::devices::SPEECH_OUTPUT_VISEME && !matches!(value, 0. | 0.125 | 0.25 | 0.5 | 0.75 | 1.) { return false; }
        if !(-1. ..=1.).contains(&value){return false;}
        self.sample_action(source,action,value,tick,blocked,sink)
    }
    pub fn replay_sample(&mut self,action:&str,value:f64,tick:u64,blocked:Option<&str>,sink:Option<&Sink<'_>>)->bool {
        self.sample_action(&format!("replay:{action}"),action.into(),value,tick,blocked,sink)
    }
    fn sample_action(&mut self,source:&str,action:String,value:f64,tick:u64,blocked:Option<&str>,sink:Option<&Sink<'_>>)->bool {
        if self.suppressed.contains(source) {
            if value == 0. { self.suppressed.remove(source); } else { return false; }
        }
        if !self.supports(&action) || !value.is_finite() || (self.kind(&action)==Some("boolean") && value!=0. && value!=1.) {return false;}
        if blocked.is_some() && value!=0. {return self.enqueue(&action,value,tick,blocked,sink);}
        let strongest=|skip:Option<&str>|self.held.iter().filter(|(s,a)|Some(s.as_str())!=skip && a.action==action).map(|(s,a)|(s.as_str(),a.value)).fold(("",0f64),|a,b|if b.1.abs()>a.1.abs(){b}else{a});
        let previous=strongest(None).1;let other=strongest(Some(source));let next=if value.abs()>other.1.abs() || (value.abs()==other.1.abs() && source<other.0){value}else{other.1};
        if next!=previous && !self.enqueue(&action,next,tick,blocked,sink) {
            if value==0. {
                self.held.remove(source);
                if matches!(self.last_receipt.as_ref().and_then(|r|r["code"].as_str()),Some("NATIVE_WORLD_TRANSITION"|"NATIVE_INPUT_QUEUE_LIMIT")) {if next==0. {self.restores.remove(&action);self.releases.insert(action);}else{self.releases.remove(&action);self.restores.insert(action,next);}}
            }
            return false;
        }
        if value==0. {self.held.remove(source);}else{self.hold(source,&action,value);}
        true
    }
    pub fn supports(&self, action: &str) -> bool {
        !self.native || matches!(self.kind(action), Some("number" | "boolean"))
    }
    pub fn binding(&self, physical: &str) -> Option<String> {
        self.bindings
            .iter()
            .find(|(id, keys)| keys.iter().any(|key| key == physical) && self.supports(id))
            .map(|(id, _)| id.clone())
            .or_else(|| (!self.native).then(|| format!("input:{physical}")))
    }
    pub fn is_bound(&self,physical:&str)->bool {self.bindings.iter().any(|(_,keys)|keys.iter().any(|k|k==physical))}
    pub fn press(
        &mut self,
        source: &str,
        action: &str,
        value: f64,
        tick: u64,
        blocked: Option<&str>,
        sink: Option<&Sink<'_>>,
    ) -> bool {
        if self.suppressed.contains(source) { return false; }
        if self.held.contains_key(source) {
            return true;
        }
        if self
            .held
            .values()
            .any(|a| a.action == action && a.value == value)
        {
            self.hold(source, action, value);
            return true;
        }
        if self.enqueue(action, value, tick, blocked, sink) {
            self.hold(source, action, value);
            true
        } else {
            false
        }
    }
    pub fn hold(&mut self, source: &str, action: &str, value: f64) {
        self.held.insert(
            source.into(),
            Action {
                action: action.into(),
                value,
                ui: None,
            },
        );
    }
    pub fn held(&self, source: &str) -> bool {
        self.held.contains_key(source)
    }
    pub fn held_count(&self) -> usize {
        self.held.len() + usize::from(self.point_reported)
    }
    /// Window-relative samples produce ordered deltas, never a held velocity.
    /// First samples after focus/viewport/world boundaries only establish origin.
    pub fn reset_pointer_motion(&mut self) {
        self.pointer_position = None;
        self.cancel_surface();
    }
    fn surface_mapping(bindings: &[(String, Vec<String>)]) -> Option<crate::gestures::Gestures> {
        let keys = || bindings.iter().flat_map(|(_, keys)| keys);
        let points = keys().any(|key| crate::gestures::is_point_binding(key));
        keys().any(|key| crate::gestures::is_binding(key) && !crate::thumb_controls::is_binding(key))
            .then(|| crate::gestures::Gestures::with_points(points))
    }
    fn thumb_mapping(bindings: &[(String, Vec<String>)]) -> Option<crate::thumb_controls::Controls> {
        bindings.iter().flat_map(|(_, keys)| keys).any(|key| crate::thumb_controls::is_binding(key)).then(Default::default)
    }
    pub fn thumbs_enabled(&self) -> bool { self.thumbs.is_some() }
    pub fn stick_visual(&self) -> Option<(&str, [f64; 2])> {
        self.thumbs.as_ref().and_then(|t| t.visual())
    }
    pub fn reset_thumbs(&mut self) {
        if let Some(thumbs) = &mut self.thumbs {
            *thumbs = Default::default();
            for source in crate::thumb_controls::STICK {
                if let Some(held) = self.held.remove(source) {
                    let remaining = self.held.values().filter(|a| a.action == held.action)
                        .map(|a| a.value).fold(0f64, |v, n| if n.abs() > v.abs() { n } else { v });
                    if remaining == 0. { self.releases.insert(held.action); }
                    else { self.restores.insert(held.action, remaining); }
                }
            }
        }
    }
    pub fn thumb_event(&mut self, finger: crate::thumb_controls::Finger, phase: ai_game_platform_api::input::devices::Phase,
        point: [f64; 2], height: f64, hit: crate::thumb_controls::Hit<'_>, tick: u64, blocked: Option<&str>,
        sink: Option<&Sink<'_>>) -> Option<ai_game_ui::interaction::Input> {
        use crate::thumb_controls::{LOOK, STICK};
        let result = self.thumbs.as_mut()?.pointer(finger, phase, point, height, hit);
        if let Some(values) = result.stick {
            for (key, value) in STICK.into_iter().zip(values) {
                if self.binding(key).is_some_and(|a| self.kind(&a) == Some("number")) {
                    self.sample(key, key, value, tick, blocked, sink);
                }
            }
        }
        if let Some(values) = result.look {
            let mut deltas = Vec::with_capacity(4);
            for (key, value) in LOOK.into_iter().zip(values) {
                if value != 0. && let Some(action) = self.binding(key) && self.kind(&action) == Some("number") {
                    deltas.push(Action { action: action.clone(), value, ui: None });
                    deltas.push(Action { action, value: 0., ui: None });
                }
            }
            if !deltas.is_empty() { self.enqueue_batch(&deltas, tick, blocked, sink); }
        }
        result.ui
    }
    pub fn surface_enabled(&self) -> bool { self.surface.is_some() }
    pub fn surface_points_enabled(&self) -> bool {
        self.surface.as_ref().is_some_and(|s| s.points)
    }

    // A release fence retains both actions atomically across a blocked or full queue.
    // The cancellation bit stays asserted until the next accepted press resets it.
    pub fn cancel_surface(&mut self) {
        if let Some(surface) = &mut self.surface { surface.cancel(); }
        if std::mem::take(&mut self.point_reported) {
            let mut fence = Vec::new();
            self.map_surface(&[(crate::gestures::POINT_CANCEL, 1.), (crate::gestures::POINT_DOWN, 0.)], &mut fence);
            self.point_cancel_fence = fence;
        }
    }

    fn map_surface(&self, samples: &[(&str, f64)], output: &mut Vec<Action>) -> bool {
        for &(key, value) in samples {
            if let Some(action) = self.binding(key) {
                if !crate::gestures::valid_binding(key, self.kind(&action)) { return false; }
                output.push(Action { action, value, ui: None });
            }
        }
        true
    }

    pub fn surface_event(&mut self, source: crate::gestures::Source, phase: ai_game_platform_api::input::devices::Phase,
        position: [f64; 2], size: [u32; 2], ui_owned: bool, tick: u64, blocked: Option<&str>, sink: Option<&Sink<'_>>) -> bool {
        use crate::gestures::{Gesture, Point, POINT_CANCEL, POINT_DOWN, POINT_X, POINT_Y, TAP, TAP_X, TAP_Y};
        let Some(surface) = self.surface.as_mut() else { return false; };
        let update = surface.observe(source, phase, position, size, ui_owned || blocked.is_some());
        if matches!(update.point, Some(Point::Cancel)) {
            self.cancel_surface();
            self.flush(tick, blocked, sink);
            return false;
        }
        if update.point.is_none() && update.gesture.is_none() { return false; }
        let mut actions = Vec::new();
        let point_samples: &[_] = match update.point {
            Some(Point::Start([x, y])) => &[(POINT_CANCEL, 0.), (POINT_X, x), (POINT_Y, y), (POINT_DOWN, 1.)],
            Some(Point::Move([x, y])) => &[(POINT_X, x), (POINT_Y, y)],
            Some(Point::End([x, y])) => &[(POINT_X, x), (POINT_Y, y), (POINT_DOWN, 0.)],
            _ => &[],
        };
        let gesture_samples: &[_] = match update.gesture {
            Some(Gesture::Tap([x,y])) => &[(TAP_X,x),(TAP_Y,y),(TAP,1.),(TAP,0.),(TAP_X,0.),(TAP_Y,0.)],
            Some(Gesture::Swipe(key)) => &[(key,1.), (key,0.)],
            None => &[],
        };
        let mapped = self.map_surface(point_samples,&mut actions) && self.map_surface(gesture_samples,&mut actions);
        let accepted = mapped && !actions.is_empty() && self.enqueue_batch(&actions,tick,blocked,sink);
        match update.point {
            Some(Point::Start(_)) if accepted => self.point_reported = true,
            Some(Point::Start(_)) => self.cancel_surface(),
            Some(Point::End(_)) if accepted || (mapped && actions.is_empty()) => self.point_reported = false,
            Some(Point::End(_)) => self.cancel_surface(),
            _ => {}
        }
        accepted
    }
    pub fn pointer_motion(
        &mut self,
        position: [f64; 2],
        tick: u64,
        blocked: Option<&str>,
        sink: Option<&Sink<'_>>,
    ) -> bool {
        if blocked.is_some() || position.iter().any(|v| !v.is_finite() || !(0. ..=1.).contains(v)) {
            self.reset_pointer_motion();
            return false;
        }
        let Some(previous) = self.pointer_position.replace(position) else { return true; };
        let mut actions = Vec::with_capacity(2);
        for (axis, physical) in ["MouseDeltaX", "MouseDeltaY"].iter().enumerate() {
            let value = position[axis] - previous[axis];
            if value == 0. { continue; }
            let Some(action) = self.bindings.iter()
                .find(|(_, keys)| keys.iter().any(|key| key == physical))
                .map(|(id, _)| id.clone()) else { continue; };
            let action = Action { action, value, ui: None };
            if self.kind(&action.action) != Some("number") {
                self.reject(&action, tick, "NATIVE_POINTER_INPUT_TYPE");
                return false;
            }
            actions.push(action);
        }
        actions.is_empty() || self.enqueue_batch(&actions, tick, blocked, sink)
    }
    pub fn pending_releases(&self) -> &BTreeSet<String> {
        &self.releases
    }
    pub fn release(
        &mut self,
        source: &str,
        tick: u64,
        blocked: Option<&str>,
        sink: Option<&Sink<'_>>,
    ) {
        self.suppressed.remove(source);
        if let Some(action)=self.held.get(source).map(|a|a.action.clone()) {
            self.sample_action(source,action,0.,tick,blocked,sink);
        }
    }

    pub fn cancel_devices(&mut self) {
        // Focus/context loss retires the physical sources. Route changes alone
        // preserve their release fence through sync_game_route above.
        self.suppressed.clear();
        self.releases.extend(self.restores.keys().cloned());self.restores.clear();
        self.reset_pointer_motion();
        if let Some(thumbs) = &mut self.thumbs { *thumbs = Default::default(); }
        self.releases
            .extend(self.held.values().map(|a| a.action.clone()));
        self.held.clear();
        self.shift = false;
    }
    /// Failed/closed sessions cannot receive releases; their accepted batches
    /// are cancelled by their execution owner, never replayed into a new world.
    pub fn terminate(&mut self) {
        self.suppressed.clear();
        self.game_route = None;
        self.restores.clear();
        self.reset_pointer_motion();
        if let Some(thumbs) = &mut self.thumbs { *thumbs = Default::default(); }
        self.held.clear();
        self.releases.clear();
        self.point_cancel_fence.clear();
        self.shift = false;
    }
    pub fn clear_release_fence(&mut self) {
        self.point_cancel_fence.clear();
        self.restores.clear();
        self.releases.clear();
    }
    pub fn replace_context(&mut self, declarations: Value) {
        self.mapping_revision=self.mapping_revision.saturating_add(1);
        self.mapping_identity=identity(&self.bindings,&declarations);
        if let Some(t)=&mut self.recording {t.tape.truncated=true;}
        self.restores.clear();
        self.reset_pointer_motion();
        self.reset_thumbs();
        self.restores.clear();
        self.held.retain(|_, a| {
            self.declarations[&a.action] == declarations[&a.action]
                && matches!(declarations[&a.action].as_str(), Some("number" | "boolean"))
        });
        self.declarations = declarations;
        self.releases.clear();
        self.point_cancel_fence.clear();
        self.shift = false;
    }
    pub fn resample(&self) -> Vec<Action> {
        let mut ids: BTreeSet<_> = self.bindings.iter().map(|(id, _)| id.clone()).collect();
        ids.extend(self.held.values().map(|a| a.action.clone()));
        ids.into_iter()
            .filter(|id| self.supports(id))
            .map(|action| {
                let value = self
                    .held
                    .values()
                    .filter(|a| a.action == action)
                    .map(|a| a.value).fold(0f64,|a,b|if b.abs()>a.abs(){b}else{a});
                Action {
                    action,
                    value,
                    ui: None,
                }
            })
            .collect()
    }
    fn reject(&mut self, action: &Action, tick: u64, code: &str) {
        self.rejections = self.rejections.saturating_add(1);
        self.audit.reject(&action.action, action.value, tick, code);
        self.last_receipt =
            Some(json!({"accepted":false,"code":code,"action":action.action,"value":action.value}));
    }
    fn send(
        &mut self,
        actions: &[Action],
        tick: u64,
        origin: &str,
        sink: Option<&Sink<'_>>,
    ) -> Result<Vec<u64>, String> {
        if let Some(sink) = sink {
            let result=sink(actions, origin);
            if result.is_ok(){self.record(actions,tick);}
            return result;
        }
        if self.pending.len() + actions.len() > INPUT_LIMIT {
            return Err("NATIVE_INPUT_QUEUE_LIMIT".into());
        }
        let mut ids = vec![];
        for action in actions {
            let sequence = self.audit.accept(
                &action.action,
                action.value,
                tick,
                self.pending.len() + 1,
                origin,
            );
            let mut input = serde_json::to_value(action).expect("finite admitted action");
            if let Some(route) = &self.game_route { input["gameRoute"] = json!(route); }
            input["tick"] = json!(tick);
            input["auditSequence"] = json!(sequence);
            self.pending.push(input);
            ids.push(sequence);
        }
        self.record(actions,tick);
        Ok(ids)
    }
    pub fn flush(&mut self, tick: u64, blocked: Option<&str>, sink: Option<&Sink<'_>>) {
        if blocked.is_some() {
            return;
        }
        if !self.point_cancel_fence.is_empty() {
            let cancel = std::mem::take(&mut self.point_cancel_fence);
            if self.send(&cancel, tick, "surface_cancel", sink).is_err() {
                self.point_cancel_fence = cancel;
                return;
            }
        }
        while let Some(action) = self.releases.first().cloned() {
            if self
                .send(
                    &[Action {
                        action: action.clone(),
                        value: 0.,
                        ui: None,
                    }],
                    tick,
                    "focus_release",
                    sink,
                )
                .is_err()
            {
                break;
            }
            self.releases.remove(&action);
        }
        while let Some((action,value))=self.restores.first_key_value().map(|(a,v)|(a.clone(),*v)) {
            if self.send(&[Action{action:action.clone(),value,ui:None}],tick,"device_release",sink).is_err(){break;}
            self.restores.remove(&action);
        }
    }
    pub fn enqueue(
        &mut self,
        action: &str,
        value: f64,
        tick: u64,
        blocked: Option<&str>,
        sink: Option<&Sink<'_>>,
    ) -> bool {
        self.enqueue_batch(
            &[Action {
                action: action.into(),
                value,
                ui: None,
            }],
            tick,
            blocked,
            sink,
        )
    }
    pub fn activate(
        &mut self,
        action: &str,
        target: ai_game_runtime::input::UiTarget,
        tick: u64,
        blocked: Option<&str>,
        sink: Option<&Sink<'_>>,
    ) -> bool {
        let held = self
            .held
            .values()
            .filter(|a| a.action == action)
            .map(|a|a.value).fold(0f64,|a,b|if b.abs()>a.abs(){b}else{a});
        if held == 1. {
            return self.enqueue_batch(
                &[Action {
                    action: action.into(),
                    value: 1.,
                    ui: Some(target),
                }],
                tick,
                blocked,
                sink,
            );
        }
        self.enqueue_batch(
            &[
                Action {
                    action: action.into(),
                    value: 1.,
                    ui: Some(target.clone()),
                },
                Action {
                    action: action.into(),
                    value: held,
                    ui: Some(target),
                },
            ],
            tick,
            blocked,
            sink,
        )
    }
    fn enqueue_batch(
        &mut self,
        actions: &[Action],
        tick: u64,
        blocked: Option<&str>,
        sink: Option<&Sink<'_>>,
    ) -> bool {
        for action in actions {
            let code = blocked
                .or_else(|| {
                    (!self.supports(&action.action)).then_some("NATIVE_PLAYER_INPUT_UNDECLARED")
                })
                .or_else(|| {
                    (!action.value.is_finite()
                        || (self.kind(&action.action) == Some("boolean")
                            && action.value != 0.
                            && action.value != 1.))
                        .then_some("NATIVE_PLAYER_INPUT_INVALID")
                });
            if let Some(code) = code {
                self.reject(action, tick, code);
                return false;
            }
        }
        self.flush(tick, blocked, sink);
        let ready = self.point_cancel_fence.is_empty() && self.releases.is_empty() && self.restores.is_empty();
        let used_sink = ready && sink.is_some();
        let result = if ready {
            self.send(actions, tick, "window", sink)
        } else {
            Err("NATIVE_INPUT_QUEUE_LIMIT".into())
        };
        match result {
            Ok(ids) => {
                self.last_receipt = Some(
                    json!({"accepted":true,"sequence":ids[0],"sequences":ids,"action":actions[0].action,"value":actions[0].value}),
                );
                true
            }
            Err(code) => {
                if used_sink {
                    self.rejections += 1;
                    self.last_receipt = Some(
                        json!({"accepted":false,"code":code,"action":actions[0].action,"value":actions[0].value}),
                    );
                } else {
                    self.reject(&actions[0], tick, &code);
                }
                false
            }
        }
    }
}
fn identity(bindings:&[(String,Vec<String>)],declarations:&Value)->String {
    use sha2::{Digest,Sha256};
    format!("{:x}",Sha256::digest(serde_json::to_vec(&(bindings,declarations)).expect("mapping is JSON")))
}
