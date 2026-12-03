//! Request-scoped CPU calls for engine frame data and UI raster uploads.
use crate::{renderer_diagnostics::Activity, sprite_upload_events::charge};
use serde_json::{Value, json};
pub const MAX_EVENTS: usize = 256;
pub const MAX_BYTES: usize = 524288;
#[derive(Debug)]
pub struct Capture {
    animation: bool,
    activity: Option<Activity>,
    context: Value,
    events: Vec<Value>,
    charged: usize,
    dropped: u64,
}
impl Capture {
    pub fn new(
        source: Option<&Value>,
        device: u64,
        attempt: u64,
        activity: Option<Activity>,
    ) -> Self {
        let text = |v: &Value| v.as_str().filter(|s| s.len() <= 4096).map(str::to_owned);
        let context = json!({"sourceSession":source.and_then(|s|text(&s["sessionId"])),"sourceGeneration":source.and_then(|s|s["generation"].as_u64()),"sourceTick":source.and_then(|s|s["tick"].as_u64()),"sceneId":source.and_then(|s|text(&s["payload"]["activeSceneId"])),"deviceGeneration":device,"renderAttempt":attempt});
        Self {
            animation: false,
            activity,
            charged: 16384 + charge(&context),
            context,
            events: Vec::new(),
            dropped: 0,
        }
    }
    pub fn include_animation(&mut self) {
        self.animation = true;
    }
    pub fn animation_enabled(&self) -> bool {
        self.animation && self.active()
    }
    fn active(&self) -> bool {
        self.activity.as_ref().is_none_or(Activity::active)
    }
    fn record(
        &mut self,
        category: &str,
        operation: &str,
        bytes: usize,
        resource: Value,
        texture: Value,
    ) {
        if !self.active() {
            self.events.clear();
            return;
        }
        // Fixed event fields are bounded below1024bytes; resource strings are charged separately.
        let cost = 1024usize.saturating_add(charge(&resource));
        if self.events.len() >= MAX_EVENTS || self.charged.saturating_add(cost) > MAX_BYTES {
            self.dropped = self.dropped.saturating_add(1);
            return;
        }
        self.charged += cost;
        self.events.push(json!({"category":category,"operation":operation,"payloadBytes":bytes,"resource":resource,"texture":texture,"attribution":"SHARED_RESOURCE_CALL_NOT_UNIQUE_DRAW_OR_CAUSAL_SOURCE"}));
    }
    pub fn buffer(&mut self, role: &'static str, bytes: usize, initialize: bool) {
        self.record(
            role,
            if initialize {
                "buffer-initialize"
            } else {
                "buffer-write"
            },
            bytes,
            json!({"kind":"engine","id":format!("engine:{role}")}),
            Value::Null,
        );
    }
    pub fn texture(
        &mut self,
        image: Option<(&str, &str)>,
        font_hash: &str,
        bytes: usize,
        dimensions: [u32; 2],
    ) {
        let resource = if let Some((id, hash)) = image {
            if id.is_empty()
                || id.len() > 4096
                || hash.len() != 64
                || !hash
                    .bytes()
                    .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
            {
                json!({"unavailable":"UI_IMAGE_IDENTITY_UNAVAILABLE"})
            } else {
                json!({"kind":"image","id":id,"contentSha256":hash})
            }
        } else {
            json!({"kind":"font","id":"font:noto-sans-sc","contentSha256":font_hash})
        };
        self.record(
            if image.is_some() {
                "ui-image-texture"
            } else {
                "ui-glyph-texture"
            },
            "texture-write",
            bytes,
            resource,
            json!({"width":dimensions[0],"height":dimensions[1],"mipLevel":0,"colorSpace":"srgb"}),
        );
    }
    pub fn finish(self, outcome: &Result<bool, String>) -> Result<Value, String> {
        if !self.active() {
            return Err("PLAYER_CONTROL_RENDERER_TIMEOUT".into());
        }
        let mut result = json!({"format":"native-player-frame-upload-events/1","context":self.context,"contextAppliesTo":"all-events-in-this-attempt","contextMeaning":"COMMITTED_PRESENTATION_NOT_RESOURCE_IMPORT_TIME_OR_CAUSAL_REFERRER","events":self.events,"complete":self.dropped==0,"droppedEvents":self.dropped,"maxEvents":MAX_EVENTS,"maxReturnedBytes":MAX_BYTES,"timing":"CPU_API_CALLS_NOT_GPU_COMPLETION","outcome":match outcome{Ok(true)=>"PRESENTED_OR_OFFSCREEN_RENDERED",Ok(false)=>"DEFERRED",Err(_)=>"FAILED"},"error":outcome.as_ref().err().map(|e|e.chars().take(1024).collect::<String>()),"errorTruncated":outcome.as_ref().err().is_some_and(|e|e.chars().take(1025).count()>1024),"excludes":["renderer-construction-before-request","sprite-static-mesh-controller-upload-families","selected-animation-derived-uploads","gpu-generated-data-allocation-only-copies-readback","uncovered-other-upload-sites"],"qualification":"NOT_EVALUATED"});
        if self.animation {
            result["format"] = json!("native-player-frame-upload-events/2");
            result["excludes"] = json!([
                "renderer-construction-before-request",
                "sprite-static-mesh-controller-upload-families",
                "nonselected-animation-derived-uploads",
                "animation-static-prototype-uploads",
                "gpu-generated-data-allocation-only-copies-readback",
                "uncovered-other-upload-sites"
            ]);
        }
        if serde_json::to_vec(&result)
            .map_err(|_| "PLAYER_CONTROL_SERIALIZE")?
            .len()
            > MAX_BYTES
        {
            return Err("PLAYER_CONTROL_REPLY_LIMIT".into());
        }
        Ok(result)
    }
}

/// Borrowed only for a selected draw; no thread inheritance or public cache key.
pub struct AnimationUpload<'a> {
    capture: &'a mut Capture,
    resource: Value,
}
impl<'a> AnimationUpload<'a> {
    pub fn new(
        capture: &'a mut Capture,
        animation: &str,
        skin: &str,
        mesh: &str,
        source_hash: &str,
        mesh_hash: &str,
    ) -> Self {
        let id = |s: &str| !s.is_empty() && s.len() <= 4096 && !s.chars().any(char::is_control);
        let hash = |s: &str| {
            s.len() == 64
                && s.bytes()
                    .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
        };
        let resource = if [animation, skin, mesh].iter().all(|v| id(v))
            && hash(source_hash)
            && hash(mesh_hash)
        {
            json!({"kind":"animation-derived","animationId":animation,"skinId":skin,"meshId":mesh,"sourceSha256":source_hash,"meshSha256":mesh_hash,"meaning":"ADMITTED_DERIVATION_INPUTS_NOT_UPLOADED_BYTES_HASH"})
        } else {
            json!({"unavailable":"ANIMATION_DERIVATION_IDENTITY_UNAVAILABLE"})
        };
        Self { capture, resource }
    }
    pub fn initialized(&mut self, role: &'static str, bytes: usize) {
        // A logical data-range initialization, including deferred batch staging.
        // Does not claim a distinct GPU allocation, submission or completion.
        if self.capture.animation_enabled() {
            self.capture.record(
                role,
                "buffer-initialize",
                bytes,
                self.resource.clone(),
                Value::Null,
            );
        }
    }
}
