//! Explicit combined control. Pipe/device waits stay off window dispatch.
use crate::{audio, audio::port::DeviceControl, resource_decode_stdio::Reader};
use serde::Deserialize;
use serde_json::{Value, json};
use std::{
    ffi::OsString,
    io::{self, BufRead, Read, Write},
    sync::{Arc, Mutex},
    thread::{self, JoinHandle},
};
const PROTOCOL: &str = "native-player-control/1";
const PROTOCOL_V2: &str = "native-player-control/2";
const PROTOCOL_V3: &str = "native-player-control/3";
const PROTOCOL_V4: &str = "native-player-control/4";
const PROTOCOL_V5: &str = "native-player-control/5";
const PROTOCOL_V6: &str = "native-player-control/6";
const PROTOCOL_V7: &str = "native-player-control/7";
const PROTOCOL_V8: &str = "native-player-control/8";
const PROTOCOL_V9: &str = "native-player-control/9";
const PROTOCOL_V10: &str = "native-player-control/10";
const PROTOCOL_V11: &str = "native-player-control/11";
const PROTOCOL_V12: &str = "native-player-control/12";
const PROTOCOL_V13: &str = "native-player-control/13";
const PROTOCOL_V14: &str = "native-player-control/14";
const MAX_INPUT: usize = 4096;
const MAX_REPLY: usize = 540672;
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Request {
    protocol: String,
    request_id: String,
    owner: String,
    operation: Operation,
}
#[derive(Deserialize)]
#[serde(tag = "op", rename_all = "kebab-case", deny_unknown_fields)]
enum Operation {
    ReadResourceDecode {},
    ReadRendererUploads {},
    ReadStaticUploads {},
    ReadMeshUploads {},
    ReadControllerUploads {},
    ReadFrameUploads {},
    ReadRendererResources {},
    ReadRendererGpu {},
    ReadControllerGpu {},
    AudioDevice {
        request: ai_game_audio::device::Request,
    },
    RequestClose {},
}
#[derive(Default)]
struct State {
    pending: Option<String>,
    finished: bool,
    witness: Option<Value>,
}
#[derive(Clone)]
pub struct Completion {
    owner: String,
    protocol: &'static str,
    frame_uploads: Option<Arc<dyn Fn() -> Result<Value, String> + Send + Sync>>,
    controller_uploads: Option<Arc<dyn Fn() -> Result<Value, String> + Send + Sync>>,
    mesh_uploads: Option<Arc<dyn Fn() -> Result<Value, String> + Send + Sync>>,
    static_uploads: Option<Arc<dyn Fn() -> Result<Value, String> + Send + Sync>>,
    uploads: Option<Arc<dyn Fn() -> Result<Value, String> + Send + Sync>>,
    renderer: Option<Arc<dyn Fn() -> Result<Value, String> + Send + Sync>>,
    gpu: Option<Arc<dyn Fn() -> Result<Value, String> + Send + Sync>>,
    controller: Option<Arc<dyn Fn() -> Result<Value, String> + Send + Sync>>,
    state: Arc<Mutex<State>>,
}
impl Completion {
    pub fn new(owner: &str) -> Self {
        Self {
            owner: owner.into(),
            protocol: PROTOCOL,
            renderer: None,
            uploads: None,
            static_uploads: None,
            mesh_uploads: None,
            controller_uploads: None,
            frame_uploads: None,
            gpu: None,
            controller: None,
            state: Arc::new(Mutex::new(State::default())),
        }
    }
    pub fn for_arguments(owner: &str, arguments: &[OsString]) -> Self {
        let mut value = Self::new(owner);
        if arguments
            .windows(2)
            .any(|p| p[0] == "--player-control-stdio" && p[1] == PROTOCOL_V2)
        {
            value.protocol = PROTOCOL_V2;
        }
        if gpu_selected(arguments) {
            value.protocol = PROTOCOL_V3;
        }
        if gpu_shadow_selected(arguments) {
            value.protocol = PROTOCOL_V4;
        }
        if renderer_sprites_selected(arguments) {
            value.protocol = PROTOCOL_V5;
        }
        if controller_gpu_selected(arguments) {
            value.protocol = PROTOCOL_V6;
        }
        if renderer_targets_selected(arguments) {
            value.protocol = PROTOCOL_V7;
        }
        if uploads_selected(arguments) {
            value.protocol = PROTOCOL_V8;
        }
        if static_uploads_selected(arguments) {
            value.protocol = PROTOCOL_V9;
        }
        if mesh_uploads_selected(arguments) {
            value.protocol = PROTOCOL_V10;
        }
        if controller_uploads_selected(arguments) {
            value.protocol = PROTOCOL_V11;
        }
        if controller_materials_selected(arguments) {
            value.protocol = PROTOCOL_V12;
        }
        if frame_uploads_selected(arguments) {
            value.protocol = PROTOCOL_V13;
        }
        if animation_uploads_selected(arguments) {
            value.protocol = PROTOCOL_V14;
        }
        value
    }
    pub fn with_frame_uploads(
        mut self,
        reader: impl Fn() -> Result<Value, String> + Send + Sync + 'static,
    ) -> Self {
        if matches!(self.protocol, PROTOCOL_V13 | PROTOCOL_V14) {
            self.frame_uploads = Some(Arc::new(reader));
        }
        self
    }
    pub fn with_controller_uploads(
        mut self,
        reader: impl Fn() -> Result<Value, String> + Send + Sync + 'static,
    ) -> Self {
        if matches!(
            self.protocol,
            PROTOCOL_V11 | PROTOCOL_V12 | PROTOCOL_V13 | PROTOCOL_V14
        ) {
            self.controller_uploads = Some(Arc::new(reader));
        }
        self
    }
    pub fn with_mesh_uploads(
        mut self,
        reader: impl Fn() -> Result<Value, String> + Send + Sync + 'static,
    ) -> Self {
        if matches!(
            self.protocol,
            PROTOCOL_V10 | PROTOCOL_V11 | PROTOCOL_V12 | PROTOCOL_V13 | PROTOCOL_V14
        ) {
            self.mesh_uploads = Some(Arc::new(reader));
        }
        self
    }
    pub fn with_static_uploads(
        mut self,
        reader: impl Fn() -> Result<Value, String> + Send + Sync + 'static,
    ) -> Self {
        if matches!(
            self.protocol,
            PROTOCOL_V9 | PROTOCOL_V10 | PROTOCOL_V11 | PROTOCOL_V12 | PROTOCOL_V13 | PROTOCOL_V14
        ) {
            self.static_uploads = Some(Arc::new(reader));
        }
        self
    }
    pub fn with_uploads(
        mut self,
        reader: impl Fn() -> Result<Value, String> + Send + Sync + 'static,
    ) -> Self {
        if matches!(
            self.protocol,
            PROTOCOL_V8
                | PROTOCOL_V9
                | PROTOCOL_V10
                | PROTOCOL_V11
                | PROTOCOL_V12
                | PROTOCOL_V13
                | PROTOCOL_V14
        ) {
            self.uploads = Some(Arc::new(reader));
        }
        self
    }
    pub fn with_renderer(
        mut self,
        reader: impl Fn() -> Result<Value, String> + Send + Sync + 'static,
    ) -> Self {
        if matches!(
            self.protocol,
            PROTOCOL_V2
                | PROTOCOL_V3
                | PROTOCOL_V4
                | PROTOCOL_V5
                | PROTOCOL_V6
                | PROTOCOL_V7
                | PROTOCOL_V8
                | PROTOCOL_V9
                | PROTOCOL_V10
                | PROTOCOL_V11
                | PROTOCOL_V12
                | PROTOCOL_V13
                | PROTOCOL_V14
        ) {
            self.renderer = Some(Arc::new(reader));
        }
        self
    }
    pub fn with_gpu(
        mut self,
        reader: impl Fn() -> Result<Value, String> + Send + Sync + 'static,
    ) -> Self {
        if matches!(
            self.protocol,
            PROTOCOL_V3
                | PROTOCOL_V4
                | PROTOCOL_V5
                | PROTOCOL_V6
                | PROTOCOL_V7
                | PROTOCOL_V8
                | PROTOCOL_V9
                | PROTOCOL_V10
                | PROTOCOL_V11
                | PROTOCOL_V12
                | PROTOCOL_V13
                | PROTOCOL_V14
        ) {
            self.gpu = Some(Arc::new(reader));
        }
        self
    }
    pub fn with_controller(
        mut self,
        reader: impl Fn() -> Result<Value, String> + Send + Sync + 'static,
    ) -> Self {
        if matches!(
            self.protocol,
            PROTOCOL_V6
                | PROTOCOL_V7
                | PROTOCOL_V8
                | PROTOCOL_V9
                | PROTOCOL_V10
                | PROTOCOL_V11
                | PROTOCOL_V12
                | PROTOCOL_V13
                | PROTOCOL_V14
        ) {
            self.controller = Some(Arc::new(reader));
        }
        self
    }
    fn reply(&self, id: &str, status: &str, data: Value, code: Option<&str>) -> Value {
        json!({"protocol":self.protocol,"requestId":id,"owner":self.owner,"status":status,"data":data,"error":code.map(|code|json!({"code":code})),"qualification":"NOT_EVALUATED"})
    }
    fn reject(&self, id: &str, code: &str) -> Value {
        self.reply(id, "REJECTED", Value::Null, Some(code))
    }
    fn reserve_close(&self, id: &str) -> Result<(), &'static str> {
        let mut state = self.state.lock().unwrap_or_else(|e| e.into_inner());
        if state.finished {
            return Err("PLAYER_CONTROL_CLOSED");
        }
        if state.pending.is_some() {
            return Err("PLAYER_CONTROL_CLOSING");
        }
        state.pending = Some(id.into());
        Ok(())
    }
    fn dispatch_failed(&self) -> Option<Value> {
        let id = self
            .state
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .pending
            .take()?;
        Some(self.reject(&id, "PLAYER_CONTROL_EVENT_LOOP_CLOSED"))
    }
    /// Called only at the actual owned teardown boundary, never on acceptance.
    pub fn witness(&self, tick: u64, worker: bool, audio: bool, renderer: bool, window: bool) {
        if worker && audio && renderer && window {
            self.state.lock().unwrap_or_else(|e| e.into_inner()).witness = Some(
                json!({"teardownComplete":true,"tick":tick,"workerReleased":worker,"audioReleased":audio,"rendererReleased":renderer,"windowReleased":window}),
            );
        }
    }
    pub fn finish(&self, succeeded: bool) -> Option<Value> {
        let mut state = self.state.lock().unwrap_or_else(|e| e.into_inner());
        state.finished = true;
        let id = state.pending.take()?;
        if succeeded {
            if let Some(witness) = state.witness.take() {
                return Some(self.reply(&id, "CLOSED", witness, None));
            }
        }
        Some(self.reply(
            &id,
            "FAILED",
            Value::Null,
            Some("PLAYER_CONTROL_TEARDOWN_INCOMPLETE"),
        ))
    }
}
fn request(bytes: &[u8]) -> Result<Request, &'static str> {
    if bytes.len() > MAX_INPUT {
        return Err("PLAYER_CONTROL_REQUEST_INVALID");
    }
    let r: Request = serde_json::from_slice(bytes).map_err(|_| "PLAYER_CONTROL_REQUEST_INVALID")?;
    if !matches!(
        r.protocol.as_str(),
        PROTOCOL
            | PROTOCOL_V2
            | PROTOCOL_V3
            | PROTOCOL_V4
            | PROTOCOL_V5
            | PROTOCOL_V6
            | PROTOCOL_V7
            | PROTOCOL_V8
            | PROTOCOL_V9
            | PROTOCOL_V10
            | PROTOCOL_V11
            | PROTOCOL_V12
            | PROTOCOL_V13
            | PROTOCOL_V14
    ) || (r.protocol == PROTOCOL && matches!(r.operation, Operation::ReadRendererResources {}))
        || (!matches!(
            r.protocol.as_str(),
            PROTOCOL_V3
                | PROTOCOL_V4
                | PROTOCOL_V5
                | PROTOCOL_V6
                | PROTOCOL_V7
                | PROTOCOL_V8
                | PROTOCOL_V9
                | PROTOCOL_V10
                | PROTOCOL_V11
                | PROTOCOL_V12
                | PROTOCOL_V13
                | PROTOCOL_V14
        ) && matches!(r.operation, Operation::ReadRendererGpu {}))
        || (!matches!(
            r.protocol.as_str(),
            PROTOCOL_V6
                | PROTOCOL_V7
                | PROTOCOL_V8
                | PROTOCOL_V9
                | PROTOCOL_V10
                | PROTOCOL_V11
                | PROTOCOL_V12
                | PROTOCOL_V13
                | PROTOCOL_V14
        ) && matches!(r.operation, Operation::ReadControllerGpu {}))
        || (!matches!(
            r.protocol.as_str(),
            PROTOCOL_V8
                | PROTOCOL_V9
                | PROTOCOL_V10
                | PROTOCOL_V11
                | PROTOCOL_V12
                | PROTOCOL_V13
                | PROTOCOL_V14
        ) && matches!(r.operation, Operation::ReadRendererUploads {}))
        || (!matches!(
            r.protocol.as_str(),
            PROTOCOL_V9 | PROTOCOL_V10 | PROTOCOL_V11 | PROTOCOL_V12 | PROTOCOL_V13 | PROTOCOL_V14
        ) && matches!(r.operation, Operation::ReadStaticUploads {}))
        || (!matches!(
            r.protocol.as_str(),
            PROTOCOL_V10 | PROTOCOL_V11 | PROTOCOL_V12 | PROTOCOL_V13 | PROTOCOL_V14
        ) && matches!(r.operation, Operation::ReadMeshUploads {}))
        || (!matches!(r.protocol.as_str(), PROTOCOL_V13 | PROTOCOL_V14)
            && matches!(r.operation, Operation::ReadFrameUploads {}))
        || (!matches!(
            r.protocol.as_str(),
            PROTOCOL_V11 | PROTOCOL_V12 | PROTOCOL_V13 | PROTOCOL_V14
        ) && matches!(r.operation, Operation::ReadControllerUploads {}))
        || r.request_id.is_empty()
        || r.request_id.len() > 128
        || !r
            .request_id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"_:./-".contains(&b))
        || r.owner.is_empty()
        || r.owner.len() > 256
    {
        return Err("PLAYER_CONTROL_REQUEST_INVALID");
    }
    Ok(r)
}
pub fn write(writer: &mut impl Write, value: &Value) -> Result<(), String> {
    let mut bytes = serde_json::to_vec(value).map_err(|_| "PLAYER_CONTROL_SERIALIZE")?;
    if bytes.len() > MAX_REPLY {
        return Err("PLAYER_CONTROL_REPLY_LIMIT".into());
    }
    bytes.push(b'\n');
    writer
        .write_all(&bytes)
        .and_then(|_| writer.flush())
        .map_err(|_| "PLAYER_CONTROL_WRITE".into())
}
pub fn serve(
    reader: &Reader,
    audio: Option<&DeviceControl>,
    completion: &Completion,
    mut close: impl FnMut() -> Result<(), ()>,
    mut input: impl BufRead,
    mut output: impl Write,
) -> Result<(), String> {
    write(
        &mut output,
        &completion.reply(
            "control:attached",
            "ATTACHED",
            json!({"audio":audio.map(DeviceControl::snapshot)}),
            None,
        ),
    )?;
    loop {
        let mut bytes = Vec::with_capacity(MAX_INPUT + 2);
        let count = input
            .by_ref()
            .take((MAX_INPUT + 2) as u64)
            .read_until(b'\n', &mut bytes)
            .map_err(|_| "PLAYER_CONTROL_READ")?;
        if count == 0 {
            return Ok(());
        }
        if bytes.last() != Some(&b'\n') || bytes.len() > MAX_INPUT + 1 {
            let code = if bytes.len() > MAX_INPUT {
                "PLAYER_CONTROL_FRAME_LIMIT"
            } else {
                "PLAYER_CONTROL_FRAME_INCOMPLETE"
            };
            write(&mut output, &completion.reject("invalid", code))?;
            return Err(code.into());
        }
        bytes.pop();
        let r = match request(&bytes) {
            Ok(r) => r,
            Err(code) => {
                write(&mut output, &completion.reject("invalid", code))?;
                continue;
            }
        };
        if r.protocol != completion.protocol {
            write(
                &mut output,
                &completion.reject(&r.request_id, "PLAYER_CONTROL_VERSION_STALE"),
            )?;
            continue;
        }
        if r.owner != completion.owner {
            write(
                &mut output,
                &completion.reject(&r.request_id, "PLAYER_CONTROL_OWNER_STALE"),
            )?;
            continue;
        }
        let reply = match r.operation {
            Operation::ReadFrameUploads {} => {
                match completion
                    .frame_uploads
                    .as_ref()
                    .ok_or_else(|| "PLAYER_CONTROL_FRAME_UPLOADS_UNAVAILABLE".to_owned())
                    .and_then(|read| read())
                {
                    Ok(data) if serde_json::to_vec(&data).is_ok_and(|b| b.len() <= 524288) => {
                        completion.reply(&r.request_id, "FRAME_UPLOADS_OBSERVED", data, None)
                    }
                    Ok(_) => completion.reject(&r.request_id, "PLAYER_CONTROL_REPLY_LIMIT"),
                    Err(code) => completion.reject(&r.request_id, &code),
                }
            }
            Operation::ReadControllerUploads {} => {
                match completion
                    .controller_uploads
                    .as_ref()
                    .ok_or_else(|| "PLAYER_CONTROL_CONTROLLER_UPLOADS_UNAVAILABLE".to_owned())
                    .and_then(|read| read())
                {
                    Ok(data) if serde_json::to_vec(&data).is_ok_and(|b| b.len() <= 524288) => {
                        completion.reply(&r.request_id, "CONTROLLER_UPLOADS_OBSERVED", data, None)
                    }
                    Ok(_) => completion.reject(&r.request_id, "PLAYER_CONTROL_REPLY_LIMIT"),
                    Err(code) => completion.reject(&r.request_id, &code),
                }
            }
            Operation::ReadMeshUploads {} => {
                match completion
                    .mesh_uploads
                    .as_ref()
                    .ok_or_else(|| "PLAYER_CONTROL_MESH_UPLOADS_UNAVAILABLE".to_owned())
                    .and_then(|read| read())
                {
                    Ok(data) if serde_json::to_vec(&data).is_ok_and(|b| b.len() <= 524288) => {
                        completion.reply(&r.request_id, "MESH_UPLOADS_OBSERVED", data, None)
                    }
                    Ok(_) => completion.reject(&r.request_id, "PLAYER_CONTROL_REPLY_LIMIT"),
                    Err(code) => completion.reject(&r.request_id, &code),
                }
            }
            Operation::ReadStaticUploads {} => {
                match completion
                    .static_uploads
                    .as_ref()
                    .ok_or_else(|| "PLAYER_CONTROL_STATIC_UPLOADS_UNAVAILABLE".to_owned())
                    .and_then(|read| read())
                {
                    Ok(data) if serde_json::to_vec(&data).is_ok_and(|b| b.len() <= 524288) => {
                        completion.reply(&r.request_id, "STATIC_UPLOADS_OBSERVED", data, None)
                    }
                    Ok(_) => completion.reject(&r.request_id, "PLAYER_CONTROL_REPLY_LIMIT"),
                    Err(code) => completion.reject(&r.request_id, &code),
                }
            }
            Operation::ReadRendererUploads {} => {
                match completion
                    .uploads
                    .as_ref()
                    .ok_or_else(|| "PLAYER_CONTROL_UPLOADS_UNAVAILABLE".to_owned())
                    .and_then(|read| read())
                {
                    Ok(data) if serde_json::to_vec(&data).is_ok_and(|b| b.len() <= 524288) => {
                        completion.reply(&r.request_id, "UPLOADS_OBSERVED", data, None)
                    }
                    Ok(_) => completion.reject(&r.request_id, "PLAYER_CONTROL_REPLY_LIMIT"),
                    Err(code) => completion.reject(&r.request_id, &code),
                }
            }
            Operation::ReadControllerGpu {} => {
                let value = completion
                    .controller
                    .as_ref()
                    .ok_or_else(|| "PLAYER_CONTROL_CONTROLLER_UNAVAILABLE".to_owned())
                    .and_then(|read| read());
                match value {
                    Ok(data) if serde_json::to_vec(&data).is_ok_and(|b| b.len() <= 16384) => {
                        completion.reply(&r.request_id, "CONTROLLER_GPU_OBSERVED", data, None)
                    }
                    Ok(_) => {
                        completion.reject(&r.request_id, "PLAYER_CONTROL_CONTROLLER_REPLY_LIMIT")
                    }
                    Err(code) => completion.reject(&r.request_id, &code),
                }
            }
            Operation::ReadRendererGpu {} => {
                let value = completion
                    .gpu
                    .as_ref()
                    .ok_or_else(|| "PLAYER_CONTROL_GPU_UNAVAILABLE".to_owned())
                    .and_then(|read| read());
                match value {
                    Ok(data) if serde_json::to_vec(&data).is_ok_and(|b| b.len() <= 16384) => {
                        completion.reply(&r.request_id, "GPU_OBSERVED", data, None)
                    }
                    Ok(_) => completion.reject(&r.request_id, "PLAYER_CONTROL_GPU_REPLY_LIMIT"),
                    Err(code) => completion.reject(&r.request_id, &code),
                }
            }
            Operation::ReadRendererResources {} => {
                match completion
                    .renderer
                    .as_ref()
                    .ok_or_else(|| "PLAYER_CONTROL_RENDERER_UNAVAILABLE".to_owned())
                    .and_then(|read| read())
                {
                    Ok(data) => {
                        // Serialization/pipe backpressure belongs to this worker, not window dispatch.
                        if serde_json::to_vec(&data)
                            .map_err(|_| "PLAYER_CONTROL_SERIALIZE")?
                            .len()
                            > 524288
                        {
                            completion.reject(&r.request_id, "PLAYER_CONTROL_REPLY_LIMIT")
                        } else {
                            completion.reply(&r.request_id, "RENDERER_OBSERVED", data, None)
                        }
                    }
                    Err(code) => completion.reject(&r.request_id, &code),
                }
            }
            Operation::ReadResourceDecode {} => {
                let request=serde_json::to_vec(&json!({"protocol":"native-player-diagnostics/1","requestId":r.request_id,"owner":r.owner,"operation":{"op":"read-resource-decode"}})).map_err(|_|"PLAYER_CONTROL_SERIALIZE")?;
                let data = reader.read(&request);
                if data["status"] == "OBSERVED" {
                    completion.reply(&r.request_id, "OBSERVED", data["data"].clone(), None)
                } else {
                    completion.reject(&r.request_id, "PLAYER_CONTROL_CLOSED")
                }
            }
            Operation::AudioDevice { request } => {
                if let Some(audio) = audio {
                    let raw =
                        serde_json::to_value(request).map_err(|_| "PLAYER_CONTROL_SERIALIZE")?;
                    match audio.request(raw).recv() {
                        Ok(reply) => completion.reply(&r.request_id, "AUDIO", reply, None),
                        Err(_) => {
                            completion.reject(&r.request_id, "PLAYER_CONTROL_AUDIO_OWNER_STOPPED")
                        }
                    }
                } else {
                    completion.reject(&r.request_id, "PLAYER_CONTROL_AUDIO_UNAVAILABLE")
                }
            }
            Operation::RequestClose {} => {
                if let Err(code) = completion.reserve_close(&r.request_id) {
                    write(&mut output, &completion.reject(&r.request_id, code))?;
                    continue;
                }
                if close().is_err() {
                    if let Some(reply) = completion.dispatch_failed() {
                        write(&mut output, &reply)?;
                    }
                }
                // No optimistic ACK: the main owner replies only after actual teardown.
                return Ok(());
            }
        };
        write(&mut output, &reply)?;
    }
}
pub fn start(
    reader: Reader,
    audio: Option<DeviceControl>,
    completion: Completion,
    close: impl FnMut() -> Result<(), ()> + Send + 'static,
) -> Result<JoinHandle<()>, String> {
    thread::Builder::new()
        .name("player-control-stdio".into())
        .spawn(move || {
            if let Err(code) = serve(
                &reader,
                audio.as_ref(),
                &completion,
                close,
                io::stdin().lock(),
                io::stdout(),
            ) {
                eprintln!(
                    "{}",
                    json!({"kind":"native-player-control-stream/1","status":"failed","code":code})
                );
            }
        })
        .map_err(|_| "PLAYER_CONTROL_THREAD".into())
}
pub fn animation_uploads_selected(arguments: &[OsString]) -> bool {
    arguments
        .windows(2)
        .any(|p| p[0] == "--player-control-stdio" && p[1] == PROTOCOL_V14)
}
pub fn frame_uploads_selected(arguments: &[OsString]) -> bool {
    arguments
        .windows(2)
        .any(|p| p[0] == "--player-control-stdio" && (p[1] == PROTOCOL_V13 || p[1] == PROTOCOL_V14))
}
pub fn controller_materials_selected(arguments: &[OsString]) -> bool {
    arguments.windows(2).any(|p| {
        p[0] == "--player-control-stdio"
            && (p[1] == PROTOCOL_V12 || (p[1] == PROTOCOL_V13 || p[1] == PROTOCOL_V14))
    })
}
pub fn controller_uploads_selected(arguments: &[OsString]) -> bool {
    arguments.windows(2).any(|p| {
        p[0] == "--player-control-stdio"
            && (p[1] == PROTOCOL_V11
                || (p[1] == PROTOCOL_V12 || (p[1] == PROTOCOL_V13 || p[1] == PROTOCOL_V14)))
    })
}
pub fn mesh_uploads_selected(arguments: &[OsString]) -> bool {
    arguments.windows(2).any(|p| {
        p[0] == "--player-control-stdio"
            && (p[1] == PROTOCOL_V10
                || (p[1] == PROTOCOL_V11
                    || (p[1] == PROTOCOL_V12 || (p[1] == PROTOCOL_V13 || p[1] == PROTOCOL_V14))))
    })
}
pub fn static_uploads_selected(arguments: &[OsString]) -> bool {
    arguments.windows(2).any(|p| {
        p[0] == "--player-control-stdio"
            && (p[1] == PROTOCOL_V9
                || (p[1] == PROTOCOL_V10
                    || (p[1] == PROTOCOL_V11
                        || (p[1] == PROTOCOL_V12
                            || (p[1] == PROTOCOL_V13 || p[1] == PROTOCOL_V14)))))
    })
}
pub fn uploads_selected(arguments: &[OsString]) -> bool {
    arguments.windows(2).any(|p| {
        p[0] == "--player-control-stdio"
            && (p[1] == PROTOCOL_V8
                || (p[1] == PROTOCOL_V9
                    || (p[1] == PROTOCOL_V10
                        || (p[1] == PROTOCOL_V11
                            || (p[1] == PROTOCOL_V12
                                || (p[1] == PROTOCOL_V13 || p[1] == PROTOCOL_V14))))))
    })
}
pub fn renderer_targets_selected(arguments: &[OsString]) -> bool {
    arguments.windows(2).any(|p| {
        p[0] == "--player-control-stdio"
            && (p[1] == PROTOCOL_V7
                || (p[1] == PROTOCOL_V8
                    || (p[1] == PROTOCOL_V9
                        || (p[1] == PROTOCOL_V10
                            || (p[1] == PROTOCOL_V11
                                || (p[1] == PROTOCOL_V12
                                    || (p[1] == PROTOCOL_V13 || p[1] == PROTOCOL_V14)))))))
    })
}
pub fn controller_gpu_selected(arguments: &[OsString]) -> bool {
    arguments.windows(2).any(|p| {
        p[0] == "--player-control-stdio"
            && (p[1] == PROTOCOL_V6
                || (p[1] == PROTOCOL_V7
                    || (p[1] == PROTOCOL_V8
                        || (p[1] == PROTOCOL_V9
                            || (p[1] == PROTOCOL_V10
                                || (p[1] == PROTOCOL_V11
                                    || (p[1] == PROTOCOL_V12
                                        || (p[1] == PROTOCOL_V13 || p[1] == PROTOCOL_V14))))))))
    })
}
pub fn gpu_selected(arguments: &[OsString]) -> bool {
    arguments.windows(2).any(|p| {
        p[0] == "--player-control-stdio"
            && (p[1] == PROTOCOL_V3
                || p[1] == PROTOCOL_V4
                || p[1] == PROTOCOL_V5
                || (p[1] == PROTOCOL_V6
                    || (p[1] == PROTOCOL_V7
                        || (p[1] == PROTOCOL_V8
                            || (p[1] == PROTOCOL_V9
                                || (p[1] == PROTOCOL_V10
                                    || (p[1] == PROTOCOL_V11
                                        || (p[1] == PROTOCOL_V12
                                            || (p[1] == PROTOCOL_V13
                                                || p[1] == PROTOCOL_V14)))))))))
    })
}
pub fn renderer_sprites_selected(arguments: &[OsString]) -> bool {
    arguments.windows(2).any(|p| {
        p[0] == "--player-control-stdio"
            && (p[1] == PROTOCOL_V5
                || (p[1] == PROTOCOL_V6
                    || (p[1] == PROTOCOL_V7
                        || (p[1] == PROTOCOL_V8
                            || (p[1] == PROTOCOL_V9
                                || (p[1] == PROTOCOL_V10
                                    || (p[1] == PROTOCOL_V11
                                        || (p[1] == PROTOCOL_V12
                                            || (p[1] == PROTOCOL_V13
                                                || p[1] == PROTOCOL_V14)))))))))
    })
}
pub fn gpu_shadow_selected(arguments: &[OsString]) -> bool {
    arguments.windows(2).any(|p| {
        p[0] == "--player-control-stdio"
            && (p[1] == PROTOCOL_V4
                || p[1] == PROTOCOL_V5
                || (p[1] == PROTOCOL_V6
                    || (p[1] == PROTOCOL_V7
                        || (p[1] == PROTOCOL_V8
                            || (p[1] == PROTOCOL_V9
                                || (p[1] == PROTOCOL_V10
                                    || (p[1] == PROTOCOL_V11
                                        || (p[1] == PROTOCOL_V12
                                            || (p[1] == PROTOCOL_V13
                                                || p[1] == PROTOCOL_V14)))))))))
    })
}
pub fn selected(arguments: &[OsString], live: bool) -> Result<bool, String> {
    let positions: Vec<_> = arguments
        .iter()
        .enumerate()
        .filter(|(_, a)| *a == "--player-control-stdio")
        .map(|(i, _)| i)
        .collect();
    if positions.is_empty() {
        return Ok(false);
    }
    if (gpu_selected(arguments) && arguments.iter().any(|a| a == "--profile-frames"))
        || !live
        || positions.len() != 1
        || !matches!(
            arguments.get(positions[0] + 1).and_then(|s| s.to_str()),
            Some(
                PROTOCOL
                    | PROTOCOL_V2
                    | PROTOCOL_V3
                    | PROTOCOL_V4
                    | PROTOCOL_V5
                    | PROTOCOL_V6
                    | PROTOCOL_V7
                    | PROTOCOL_V8
                    | PROTOCOL_V9
                    | PROTOCOL_V10
                    | PROTOCOL_V11
                    | PROTOCOL_V12
                    | PROTOCOL_V13
                    | PROTOCOL_V14
            )
        )
        || arguments
            .iter()
            .any(|a| a == "--player-diagnostics-stdio" || a == "--audio-device-stdio")
    {
        return Err("PLAYER_CONTROL_SELECTION".into());
    }
    Ok(true)
}
#[cfg(test)]
#[path = "player_control_stdio_tests.rs"]
mod tests;

#[cfg(test)]
#[path = "static_upload_control_tests.rs"]
mod static_upload_tests;

#[cfg(test)]
#[path = "mesh_upload_control_tests.rs"]
mod mesh_upload_tests;

#[cfg(test)]
#[path = "controller_upload_control_tests.rs"]
mod controller_upload_tests;

#[cfg(test)]
#[path = "controller_material_control_tests.rs"]
mod controller_material_tests;

#[cfg(test)]
#[path = "frame_upload_control_tests.rs"]
mod frame_upload_tests;
