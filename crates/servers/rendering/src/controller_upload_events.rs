//! CPU calls made by the owned controller resident; never GPU-generated vertices.
use crate::renderer_diagnostics::Activity;
use serde_json::{Value, json};
pub const MAX_EVENTS: usize = 256;
pub const MAX_BYTES: usize = 524288;
fn string(v: Option<&Value>) -> Option<&str> {
    v.and_then(Value::as_str)
        .filter(|s| !s.is_empty() && s.len() <= 4096)
}
// Count actual JSON escaping without allocating a serialized copy. A worst-case
// sixfold multiplier rejects ordinary cold+first-frame metadata below the limit.
fn charge(value: &Value) -> usize {
    struct Count(usize);
    impl std::io::Write for Count {
        fn write(&mut self, bytes: &[u8]) -> std::io::Result<usize> {
            self.0 = self.0.saturating_add(bytes.len());
            Ok(bytes.len())
        }
        fn flush(&mut self) -> std::io::Result<()> {
            Ok(())
        }
    }
    let mut count = Count(0);
    if serde_json::to_writer(&mut count, value).is_err() {
        return usize::MAX;
    }
    count.0
}

#[derive(Debug)]
pub struct Capture {
    materials: bool,
    activity: Option<Activity>,
    context: Value,
    parts: Vec<Value>,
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
        let controller = source.and_then(|s| s.pointer("/payload/controller"));
        let catalog = controller
            .and_then(|s| s.get("catalog"))
            .filter(|c| charge(c) <= 131072);
        let parts=catalog.and_then(|c|c["parts"].as_array()).filter(|p|p.len()<=4).map(|parts|parts.iter().map(|p|{
            json!({"resource":p["resource"],"contentSha256":p["sourceHash"],"skinId":p["skinId"],"animationPath":p["animationPath"],"animationSha256":p["animationHash"]})
        }).collect()).unwrap_or_default();
        let context = json!({"sourceSession":string(source.and_then(|s|s.get("sessionId"))),"sourceGeneration":source.and_then(|s|s["generation"].as_u64()),"sourceTick":source.and_then(|s|s["tick"].as_u64()),
            "sceneId":string(source.and_then(|s|s.pointer("/payload/activeSceneId"))),"revision":string(controller.and_then(|c|c.pointer("/observation/revision"))),
            "deviceGeneration":device,"renderAttempt":attempt,
            "resources":catalog.map(|c|json!({"controller":{"path":c["controllerPath"],"sha256":c["controllerHash"]},"base":{"path":c["basePath"],"sha256":c["baseHash"]},"poseSourceHash":c["poseSourceHash"],"constraintHash":c["constraintHash"],"morphHash":c["morphHash"]})),
            "attribution":if catalog.is_some(){"COMMITTED_CONTROLLER_NOT_CAUSAL_PROOF"}else{"CONTROLLER_METADATA_UNAVAILABLE_OR_BUDGET"}});
        Self {
            materials: false,
            activity,
            charged: 16384 + charge(&context),
            context,
            parts,
            events: Vec::new(),
            dropped: 0,
            unattributed: 0,
        }
    }
    pub fn with_materials(mut self) -> Self {
        self.materials = true;
        self
    }
    /// Part is an internal lookup only; emitted identity is the semantic dependency.
    pub fn material(&mut self, part: usize, bytes: usize, texture: Option<([u32; 3], bool)>) {
        if !self.materials {
            return;
        }
        let before = self.events.len();
        self.record(
            if texture.is_some() {
                "controller-material-texture"
            } else {
                "controller-material-settings"
            },
            if texture.is_some() {
                "texture-write"
            } else {
                "buffer-initialize"
            },
            bytes,
            None,
            &[part],
        );
        // The existing per-event 1024-byte allowance covers these fixed-size fields.
        if self.events.len() > before
            && let Some((dimensions, linear)) = texture
        {
            self.events.last_mut().unwrap()["texture"] = json!({"width":dimensions[0],"height":dimensions[1],"mipLevel":dimensions[2],"colorSpace":if linear{"linear"}else{"srgb"}});
        }
    }
    fn active(&self) -> bool {
        self.activity.as_ref().is_none_or(Activity::active)
    }
    /// `parts` is private lookup input only. No row, group, slot or index leaves this method.
    pub fn record(
        &mut self,
        category: &str,
        operation: &str,
        bytes: usize,
        instance: Option<&str>,
        parts: &[usize],
    ) {
        if !self.active() {
            self.events.clear();
            self.parts.clear();
            return;
        }
        let instance = instance.filter(|s| !s.is_empty() && s.len() <= 4096);
        let cost = 1024
            + 6 * instance.map_or(0, str::len)
            + parts
                .iter()
                .map(|p| self.parts.get(*p).map_or(32, charge))
                .sum::<usize>();
        if self.events.len() >= MAX_EVENTS || self.charged.saturating_add(cost) > MAX_BYTES {
            self.dropped = self.dropped.saturating_add(1);
            return;
        }
        self.charged += cost;
        let dependencies = parts
            .iter()
            .map(|p| {
                self.parts.get(*p).cloned().unwrap_or_else(
                    || json!({"unavailable":"CONTROLLER_RESOURCE_METADATA_UNAVAILABLE"}),
                )
            })
            .collect::<Vec<_>>();
        let missing = self.context["resources"].is_null()
            || self.context["sourceSession"].is_null()
            || self.context["sourceTick"].is_null()
            || parts.iter().any(|p| self.parts.get(*p).is_none())
            || matches!(category, "controller-palette" | "controller-weights")
                && instance.is_none();
        if missing {
            self.unattributed += 1;
        }
        self.events.push(json!({"category":category,"operation":operation,"payloadBytes":bytes,"instanceId":instance,"resources":dependencies,"attribution":if missing{"PARTIAL_OR_UNAVAILABLE"}else{"DECLARED_CONTROLLER_DEPENDENCIES_NOT_UNIQUE_DRAW"}}));
    }
    pub fn finish(self, outcome: &Result<bool, String>) -> Result<Value, String> {
        if !self.active() {
            return Err("PLAYER_CONTROL_RENDERER_TIMEOUT".into());
        }
        let mut value = json!({"format":"native-player-controller-upload-events/1","context":self.context,"contextAppliesTo":"all-events-in-this-attempt","events":self.events,"complete":self.dropped==0,"droppedEvents":self.dropped,"unattributedEvents":self.unattributed,
            "maxEvents":MAX_EVENTS,"maxReturnedBytes":MAX_BYTES,"timing":"CPU_API_CALLS_NOT_GPU_COMPLETION","outcome":match outcome{Ok(true)=>"PRESENTED_OR_OFFSCREEN_RENDERED",Ok(false)=>"DEFERRED",Err(_)=>"FAILED"},
            "error":outcome.as_ref().err().map(|e|e.chars().take(1024).collect::<String>()),"errorTruncated":outcome.as_ref().err().is_some_and(|e|e.chars().take(1025).count()>1024),
            "excludes":["gpu-compute-generated-geometry","allocation-only-buffers","gpu-copies-and-readback","controller-material-uploads","sprite-static-mesh-instances-internal-ui-and-other-uploads"],"qualification":"NOT_EVALUATED"});
        if self.materials {
            value["format"] = "native-player-controller-upload-events/2".into();
            value["excludes"] = json!([
                "gpu-compute-generated-geometry",
                "allocation-only-buffers",
                "gpu-copies-and-readback",
                "sprite-static-mesh-instances-internal-ui-and-other-uploads"
            ]);
        }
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

#[cfg(any(test, feature = "inspection"))]
#[path = "gpu_wgpu/controller_upload_events_tests.rs"]
pub(crate) mod tests;
