//! Explicit, bounded observations of CPU upload calls, never GPU completion.

use crate::{gpu_wgpu::drawing::GpuSprite, renderer_diagnostics::Activity};
use serde_json::{Value, json};

pub const MAX_EVENTS: usize = 256;
pub const MAX_BYTES: usize = 524288;
#[derive(Debug, Clone)]
pub struct Identity {
    render: String,
    object: String,
    component: Option<String>,
}
pub fn identity(draw: &Value, selected: bool) -> Option<Identity> {
    if !selected {
        return None;
    }
    let render = draw["id"].as_str()?;
    let object = draw["objectId"].as_str()?;
    let component = draw["uploadComponentId"].as_str();
    if [Some(render), Some(object), component]
        .into_iter()
        .flatten()
        .any(|s| s.is_empty() || s.len() > 4096)
    {
        return None;
    }
    Some(Identity {
        render: render.into(),
        object: object.into(),
        component: component.map(str::to_owned),
    })
}
// Charge before cloning. Six bytes per UTF-8 byte overbounds JSON escaping;
// this also bounds untrusted private snapshot metadata used in test adapters.
pub fn charge(value: &Value) -> usize {
    match value {
        Value::String(s) => 16usize.saturating_add(s.len().saturating_mul(6)),
        Value::Array(a) => a.iter().fold(32usize, |n, v| n.saturating_add(charge(v))),
        Value::Object(o) => o.iter().fold(32usize, |n, (k, v)| {
            n.saturating_add(16 + k.len().saturating_mul(6))
                .saturating_add(charge(v))
        }),
        _ => 32,
    }
}
#[derive(Debug)]
pub struct Capture {
    activity: Option<Activity>,
    context: Value,
    events: Vec<Value>,
    charged: usize,
    dropped: u64,
    unattributed: u64,
}
impl Capture {
    pub fn new(
        source: Option<&Value>,
        device: u64,
        attempt: u64,
        activity: Option<Activity>,
    ) -> Self {
        let source_value = source.and_then(|s| s.pointer("/uploadProvenance/source"));
        let binding = source_value
            .filter(|v| charge(v) <= MAX_BYTES / 4)
            .cloned()
            .unwrap_or_else(|| json!({"unavailable":"UPLOAD_SOURCE_UNAVAILABLE_OR_BUDGET"}));
        let context = json!({"source":binding,"sourceTick":source.and_then(|s|s["tick"].as_u64()),
            "sourceSession":source.and_then(|s|s["sessionId"].as_str()).filter(|s|s.len()<=4096),
            "sourceGeneration":source.and_then(|s|s["generation"].as_u64()),"deviceGeneration":device,"renderAttempt":attempt});
        let context_charge = charge(&context);
        Self {
            activity,
            context,
            events: Vec::new(),
            charged: 16384 + context_charge,
            dropped: 0,
            unattributed: 0,
        }
    }
    pub fn active(&self) -> bool {
        self.activity.as_ref().is_none_or(Activity::active)
    }
    pub fn record(
        &mut self,
        identity: Option<&Identity>,
        operation: &str,
        category: &str,
        fields: &[&str],
        bytes: u64,
    ) {
        if !self.active() {
            self.events.clear();
            return;
        }
        let strings = identity.map_or(0, |i| {
            i.render.len() + i.object.len() + i.component.as_ref().map_or(0, String::len)
        });
        // Dependencies inherit this event's object/component; every event inherits
        // the single immutable attempt context. Do not repeat source paths.
        let cost = 1792usize.saturating_add(strings.saturating_mul(6));
        if self.events.len() == MAX_EVENTS || self.charged.saturating_add(cost) > MAX_BYTES {
            self.dropped = self.dropped.saturating_add(1);
            return;
        }
        self.charged += cost;
        let mut dependencies = Vec::new();
        if identity.is_some_and(|i| i.component.is_some()) {
            for field in fields {
                let names: &[&str] = match *field {
                    "size" => &["size"],
                    "layer" => &["layer"],
                    "tint" => &["tint"],
                    "pivot" => &["pivot"],
                    "uvOrigin" | "uvSize" => &["atlasRegion", "texture"],
                    _ => &[],
                };
                for name in names {
                    let dependency = json!({"componentType":"render:sprite2d","field":name});
                    if !dependencies.contains(&dependency) {
                        dependencies.push(dependency);
                    }
                }
            }
        }
        let missing = identity.is_none_or(|i| i.component.is_none())
            || self.context["source"]["format"] != "native-scene-source-address/1";
        if missing {
            self.unattributed += 1;
        }
        self.events.push(json!({"operation":operation,"category":category,"payloadBytes":bytes,
            "renderId":identity.map(|i|&i.render),"objectId":identity.map(|i|&i.object),"componentId":identity.and_then(|i|i.component.as_ref()),
            "changedOutputFields":fields,"sourceDependencies":dependencies,
            "unresolvedDependencies":if fields.iter().any(|f|matches!(*f,"position"|"rotation"|"basis")){vec!["world-transform-ancestors-constraints-and-attachments"]}else{vec![]},
            "attribution":if missing{"PARTIAL_OR_UNAVAILABLE"}else{"KNOWN_DEPENDENCIES_NOT_CAUSAL_PROOF"}}));
    }
    pub fn finish(self, outcome: &Result<bool, String>) -> Result<Value, String> {
        if !self.active() {
            return Err("PLAYER_CONTROL_RENDERER_TIMEOUT".into());
        }
        let value = json!({"format":"native-player-sprite-upload-events/1","events":self.events,
            "context":self.context,"contextAppliesTo":"all-events-in-this-attempt","complete":self.dropped==0,"droppedEvents":self.dropped,"unattributedEvents":self.unattributed,
            "maxEvents":MAX_EVENTS,"maxReturnedBytes":MAX_BYTES,"timing":"CPU_API_CALLS_NOT_GPU_COMPLETION",
            "outcome":match outcome{Ok(true)=>"PRESENTED_OR_OFFSCREEN_RENDERED",Ok(false)=>"DEFERRED",Err(_)=>"FAILED"},
            "error":outcome.as_ref().err(),"unaccountedCategories":["static-textures-and-meshes","mesh-instances-and-materials","controllers-and-dynamic-geometry","other-uploads"],"qualification":"NOT_EVALUATED"});
        if serde_json::to_vec(&value)
            .map_err(|_| "PLAYER_CONTROL_SERIALIZE")?
            .len()
            > MAX_BYTES
        {
            return Err("PLAYER_CONTROL_REPLY_LIMIT".into());
        }
        Ok(value)
    }
}
pub fn changed(before: Option<&GpuSprite>, after: &GpuSprite) -> Vec<&'static str> {
    let mut fields = Vec::new();
    macro_rules! field {
        ($name:ident,$label:literal) => {
            if before
                .is_none_or(|b| bytemuck::bytes_of(&b.$name) != bytemuck::bytes_of(&after.$name))
            {
                fields.push($label);
            }
        };
    }
    field!(position, "position");
    field!(size, "size");
    field!(layer, "layer");
    field!(rotation, "rotation");
    field!(tint, "tint");
    field!(pivot, "pivot");
    field!(uv_origin, "uvOrigin");
    field!(uv_size, "uvSize");
    fields
}

#[cfg(test)]
#[path = "sprite_upload_events_tests.rs"]
mod tests;
