//! Bounded observations at static resource CPU upload call sites.
//! Resource identities never imply a unique scene object or import-time Tick.
use crate::{renderer_diagnostics::Activity, sprite_upload_events::charge};
use serde_json::{Value, json};

pub const MAX_EVENTS: usize = 256;
pub const MAX_BYTES: usize = 524288;

#[derive(Clone, Copy)]
pub struct Resource<'a> {
    pub path: &'a str,
    pub hash: Option<&'a str>,
}
impl Resource<'_> {
    fn valid_path(&self) -> bool {
        !self.path.is_empty()
            && self.path.len() <= 4096
            && !self.path.contains(['\\', ':'])
            && !self.path.chars().any(char::is_control)
            && !self
                .path
                .split('/')
                .any(|p| p.is_empty() || matches!(p, "." | "..") || p.ends_with(['.', ' ']))
    }
    fn valid_hash(&self) -> bool {
        self.hash.is_some_and(|s| {
            s.len() == 64
                && s.bytes()
                    .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
        })
    }
}

#[derive(Debug)]
pub struct Capture {
    activity: Option<Activity>,
    context: Value,
    events: Vec<Value>,
    charged: usize,
    dropped: u64,
    unavailable: u64,
}
impl Capture {
    pub fn new(
        source: Option<&Value>,
        device: u64,
        attempt: u64,
        activity: Option<Activity>,
    ) -> Self {
        let binding = source
            .and_then(|s| s.pointer("/uploadProvenance/source"))
            .filter(|v| charge(v) <= MAX_BYTES / 4)
            .cloned()
            .unwrap_or_else(|| json!({"unavailable":"UPLOAD_SOURCE_UNAVAILABLE_OR_BUDGET"}));
        let context = json!({"source":binding,"sourceTick":source.and_then(|s|s["tick"].as_u64()),
            "sourceSession":source.and_then(|s|s["sessionId"].as_str()).filter(|s|s.len()<=4096),
            "sourceGeneration":source.and_then(|s|s["generation"].as_u64()),"deviceGeneration":device,"renderAttempt":attempt});
        Self {
            activity,
            charged: 16384 + charge(&context),
            context,
            events: Vec::new(),
            dropped: 0,
            unavailable: 0,
        }
    }
    pub fn active(&self) -> bool {
        self.activity.as_ref().is_none_or(Activity::active)
    }
    fn record(
        &mut self,
        resource: Resource<'_>,
        category: &'static str,
        bytes: usize,
        texture: Option<[u32; 3]>,
        linear: bool,
    ) {
        if !self.active() {
            self.events.clear();
            return;
        }
        let path_ok = resource.valid_path();
        let hash_ok = resource.valid_hash();
        let cost = 1536usize.saturating_add(if path_ok {
            resource.path.len().saturating_mul(6)
        } else {
            0
        });
        if self.events.len() >= MAX_EVENTS || self.charged.saturating_add(cost) > MAX_BYTES {
            self.dropped = self.dropped.saturating_add(1);
            return;
        }
        self.charged += cost;
        if !path_ok || !hash_ok {
            self.unavailable += 1;
        }
        self.events.push(json!({"operation":if texture.is_some(){"texture-write"}else{"buffer-initialize"},
            "category":category,"payloadBytes":bytes,
            "resource":{"path":path_ok.then_some(resource.path),"contentSha256":if path_ok && hash_ok{resource.hash}else{None},
                "unavailable":if !path_ok{Some("RESOURCE_PATH_UNAVAILABLE")}else if !hash_ok{Some("RESOURCE_CONTENT_HASH_UNAVAILABLE")}else{None}},
            "texture":texture.map(|[width,height,mip]|json!({"width":width,"height":height,"mipLevel":mip,"colorSpace":if linear{"linear"}else{"srgb"}})),
            "attribution":"RESOURCE_CALL_NOT_UNIQUE_SCENE_REFERRER"}));
    }
    pub fn texture(
        &mut self,
        resource: Resource<'_>,
        embedded: bool,
        bytes: usize,
        dimensions: [u32; 3],
        linear: bool,
    ) {
        self.record(
            resource,
            if embedded {
                "static-mesh-texture"
            } else {
                "static-texture"
            },
            bytes,
            Some(dimensions),
            linear,
        );
    }
    pub fn vertices(&mut self, resource: Resource<'_>, bytes: usize) {
        self.record(resource, "static-mesh-vertices", bytes, None, false);
    }
    pub fn material(&mut self, resource: Resource<'_>, bytes: usize) {
        self.record(
            resource,
            "static-mesh-material-settings",
            bytes,
            None,
            false,
        );
    }
    pub fn finish(self, outcome: &Result<bool, String>) -> Result<Value, String> {
        if !self.active() {
            return Err("PLAYER_CONTROL_RENDERER_TIMEOUT".into());
        }
        // Error text is untrusted and may contain a long filesystem path.
        let error = outcome
            .as_ref()
            .err()
            .map(|e| e.chars().take(1024).collect::<String>());
        let value = json!({"format":"native-player-static-upload-events/1","events":self.events,"context":self.context,
            "contextAppliesTo":"all-events-in-this-attempt","contextMeaning":"COMMITTED_PRESENTATION_NOT_RESOURCE_IMPORT_TIME_OR_CAUSAL_REFERRER",
            "complete":self.dropped==0,"droppedEvents":self.dropped,"unavailableResourceEvents":self.unavailable,
            "maxEvents":MAX_EVENTS,"maxReturnedBytes":MAX_BYTES,"timing":"CPU_API_CALLS_NOT_GPU_COMPLETION",
            "outcome":match outcome{Ok(true)=>"PRESENTED_OR_OFFSCREEN_RENDERED",Ok(false)=>"DEFERRED",Err(_)=>"FAILED"},
            "error":error,"errorTruncated":outcome.as_ref().err().is_some_and(|e|e.chars().take(1025).count()>1024),
            "unaccountedCategories":["sprite-instance-and-affine","mesh-instance-and-dynamic-material","controller-and-dynamic-geometry","internal-default-resources","ui-raster-and-other-uploads"],
            "qualification":"NOT_EVALUATED"});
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

#[cfg(test)]
#[path = "gpu_wgpu/static_upload_events_tests.rs"]
pub mod tests;
