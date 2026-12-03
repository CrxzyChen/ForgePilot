//! Ordinary native preview control. All pipe waits stay on the control thread.
use crate::dispatch_host::Control;
use serde::Deserialize;
use serde_json::{Value, json};
use std::path::PathBuf;
use std::{
    ffi::OsString,
    io::{self, BufRead, Read, Write},
    sync::{Arc, Mutex},
    thread,
    time::{Duration, Instant},
};

pub(crate) const PROTOCOL: &str = "native-game-host/1";
const MAX_INPUT: usize = 4096;
#[derive(Clone, Copy, Debug, Deserialize, PartialEq)]
#[serde(rename_all = "kebab-case")]
enum Operation {
    ReadState,
    AudioInput,
    Media,
    Window,
    Pause,
    Resume,
    Step,
    Close,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct OperationRequest {
    op: Operation,
    #[serde(default)]
    window: Option<crate::window_commands::Request>,
    #[serde(default,rename="audioInput")]
    audio_input:Option<crate::audio::input_session::Request>,
    #[serde(default)]
    media:Option<crate::media_session::Request>,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Request {
    protocol: String,
    owner: String,
    sequence: u64,
    operation: OperationRequest,
}

pub(crate) fn selected(args: &[OsString]) -> Result<Option<String>, String> {
    #[cfg(any(target_os="android",target_os="ios"))]
    if let Some(owner)=crate::entry::mobile::control_owner()? {return Ok(Some(owner));}
    let ports = args.iter().filter(|a| *a == "--native-host-stdio").count();
    let owners = args.iter().filter(|a| *a == "--native-host-owner").count();
    if ports == 0 && owners == 0 {
        return Ok(None);
    }
    let value = |key: &str| {
        args.iter()
            .position(|a| a == key)
            .and_then(|i| args.get(i + 1))
            .and_then(|v| v.to_str())
    };
    let owner = value("--native-host-owner").ok_or("NATIVE_GAME_HOST_SELECTION")?;
    if ports != 1
        || owners != 1
        || value("--native-host-stdio") != Some(PROTOCOL)
        || !owner.starts_with("preview:")
        || !(9..=128).contains(&owner.len())
        || !owner
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b':' || b == b'-')
        || args.iter().filter_map(|a| a.to_str()).any(|a| {
            a.starts_with("--")
                && !matches!(
                    a,
                    "--native-host-stdio"
                        | "--native-host-owner"
                        | "--package"
                        | "--save-root"
                        | "--native-host-observation"
                        | "--render-quality"
                        | "--window-count"
                        | "--allow-microphone-ms"
                        | "--allow-camera-ms"
                        | "--media-root"
                )
        })
        || args.iter().filter_map(|a| a.to_str()).any(|a| {
            a.starts_with("--smoke")
                || a.starts_with("--profile-")
                || a.starts_with("--observe-")
                || a.starts_with("--native-window-")
                || a == "--native-debug-controls"
                || a == "--player-control-stdio"
                || a == "--player-diagnostics-stdio"
                || a == "--audio-device-stdio"
        })
    {
        return Err("NATIVE_GAME_HOST_SELECTION".into());
    }
    Ok(Some(owner.into()))
}

pub(crate) fn save_root(args: &[OsString]) -> Result<Option<PathBuf>, String> {
    let count = args.iter().filter(|a| *a == "--save-root").count();
    if count == 0 {
        return Ok(None);
    }
    let path = args
        .iter()
        .position(|a| a == "--save-root")
        .and_then(|i| args.get(i + 1))
        .map(PathBuf::from)
        .ok_or("NATIVE_GAME_HOST_SAVE_ROOT")?;
    if count != 1 || !path.is_absolute() {
        return Err("NATIVE_GAME_HOST_SAVE_ROOT".into());
    }
    Ok(Some(path))
}

fn decode(bytes: &[u8], owner: &str, expected: u64) -> Result<Request, &'static str> {
    if bytes.len() > MAX_INPUT {
        return Err("NATIVE_GAME_HOST_FRAME_LIMIT");
    }
    let request: Request = serde_json::from_slice(bytes).map_err(|_| "NATIVE_GAME_HOST_REQUEST")?;
    if request.protocol != PROTOCOL
        || request.owner != owner
        || request.sequence != expected
        || expected == 0
    {
        return Err("NATIVE_GAME_HOST_IDENTITY");
    }
    if (request.operation.op==Operation::Window)!=request.operation.window.is_some() {return Err("NATIVE_GAME_HOST_REQUEST");}
    if (request.operation.op==Operation::AudioInput)!=request.operation.audio_input.is_some(){return Err("NATIVE_GAME_HOST_REQUEST");}
    if (request.operation.op==Operation::Media)!=request.operation.media.is_some(){return Err("NATIVE_GAME_HOST_REQUEST");}
    Ok(request)
}

#[derive(Default)]
struct Terminal {
    close_sequence: u64,
    finished: bool,
}
impl Terminal {
    fn publish(
        &mut self,
        final_reply: bool,
        output: impl FnOnce() -> Result<(), String>,
    ) -> Result<(), String> {
        if self.finished {
            return if final_reply {
                Err("NATIVE_GAME_HOST_DUPLICATE_CLOSE".into())
            } else {
                Ok(())
            };
        }
        if final_reply {
            self.finished = true;
        }
        output()
    }
}
#[derive(Clone)]
pub(crate) struct Endpoint {
    #[cfg(any(target_os="android",target_os="ios"))]
    private: Option<Arc<ai_game_platform_drivers::mobile::control::Frames>>,
    owner: String,
    quality: ai_game_rendering::quality::Tier,
    terminal: Arc<Mutex<Terminal>>,
    window_proxy:Option<winit::event_loop::EventLoopProxy<crate::scheduling_probe::ProbeEvent>>,
}
impl Endpoint {
    pub(crate) fn new(owner: String, quality: ai_game_rendering::quality::Tier) -> Self {
        Self {
            #[cfg(any(target_os="android",target_os="ios"))]
            private: None,
            owner,
            quality,
            terminal: Default::default(),
            window_proxy:None,
        }
    }
    pub(crate) fn bind_windows(&mut self,proxy:winit::event_loop::EventLoopProxy<crate::scheduling_probe::ProbeEvent>) {self.window_proxy=Some(proxy);}
    #[cfg(any(target_os="android",target_os="ios"))]
    pub(crate) fn bind_private(&mut self)->Result<(),String> {
        self.private=Some(Arc::new(ai_game_platform_drivers::mobile::control::Frames::open().map_err(|e|e.to_string())?));Ok(())
    }
    fn send(
        &self,
        sequence: u64,
        status: &str,
        mut state: Value,
        error: Option<&str>,
    ) -> Result<(), String> {
        if let Some(report) = state.as_object_mut() {
            report.insert("renderQuality".into(), json!(self.quality.name()));
        }
        let mut terminal = self.terminal.lock().map_err(|_| "NATIVE_GAME_HOST_LOCK")?;
        terminal.publish(false, || self.write(sequence, status, state, error))
    }
    fn write(
        &self,
        sequence: u64,
        status: &str,
        state: Value,
        error: Option<&str>,
    ) -> Result<(), String> {
        let bytes = serde_json::to_vec(&json!({"protocol":PROTOCOL,"owner":self.owner,
            "sequence":sequence,"status":status,"state":state,"error":error}))
        .map_err(|_| "NATIVE_GAME_HOST_ENCODE")?;
        if bytes.len() > 8192 {
            return Err("NATIVE_GAME_HOST_REPLY_LIMIT".into());
        }
        #[cfg(any(target_os="android",target_os="ios"))]
        if let Some(private)=&self.private {return private.write(&bytes).map_err(|e|e.to_string());}
        let mut output = io::stdout().lock();
        output
            .write_all(&bytes)
            .and_then(|_| output.write_all(b"\n"))
            .and_then(|_| output.flush())
            .map_err(|_| "NATIVE_GAME_HOST_WRITE".into())
    }
    /// Called after the event loop and all ordinary owners have retired.
    pub(crate) fn finish(&self, tick: u64, error: Option<&str>, input:Option<Value>,media:Option<Value>) -> Result<(), String> {
        let mut terminal = self.terminal.lock().map_err(|_| "NATIVE_GAME_HOST_LOCK")?;
        let sequence = terminal.close_sequence;
        #[cfg(any(target_os="android",target_os="ios"))]
        if let Some(private)=&self.private {private.close();}
        let error = error.map(|e| e.chars().take(512).collect::<String>());
        let mut state=json!({"tick":tick,"workerReleased":true,"audioReleased":true,"rendererReleased":true,"windowReleased":true});
        if let Some(input)=input{state["audioInput"]=input;}
        if let Some(media)=media{state["media"]=media;}
        terminal.publish(true, || self.write(sequence,if error.is_some(){"FAILED"}else{"CLOSED"},state,error.as_deref()))
    }
    pub(crate) fn start(
        &self,
        control: Control,
        wake: impl Fn() -> Result<(), ()> + Send + 'static,
        close: impl Fn() -> Result<(), ()> + Send + 'static,
    ) -> Result<(), String> {
        let endpoint = self.clone();
        thread::Builder::new()
            .name("native-game-control".into())
            .spawn(move || {
                let result = endpoint.serve(control, wake);
                if let Err(code) = result {
                    let _ = endpoint.send(0, "FAILED", Value::Null, Some(&code));
                }
                // EOF, protocol failure, and explicit close all use ordinary teardown.
                let _ = close();
            })
            .map_err(|_| "NATIVE_GAME_HOST_THREAD")?;
        Ok(())
    }
    fn serve(&self, control: Control, wake: impl Fn() -> Result<(), ()>) -> Result<(), String> {
        self.send(0, "READY", control.report(), None)?;
        let mut input = io::stdin().lock();
        let mut sequence = 1;
        loop {
            let mut bytes = Vec::with_capacity(MAX_INPUT + 2);
            #[cfg(any(target_os="android",target_os="ios"))]
            let private_frame=self.private.as_ref().map(|p|p.read().map_err(|e|e.to_string())).transpose()?;
            #[cfg(not(any(target_os="android",target_os="ios")))]
            let private_frame:Option<Option<Vec<u8>>>=None;
            let count = if let Some(frame)=private_frame {
                let Some(frame)=frame else {return Ok(());};bytes=frame;bytes.push(b'\n');bytes.len()
            } else {input
                .by_ref()
                .take((MAX_INPUT + 2) as u64)
                .read_until(b'\n', &mut bytes)
                .map_err(|_| "NATIVE_GAME_HOST_READ")?};
            if count == 0 {
                return Ok(());
            }
            if bytes.last() != Some(&b'\n') {
                return Err("NATIVE_GAME_HOST_INCOMPLETE".into());
            }
            bytes.pop();
            let request = decode(&bytes, &self.owner, sequence)?;
            sequence = sequence.checked_add(1).ok_or("NATIVE_GAME_HOST_SEQUENCE")?;
            if request.operation.op == Operation::Close {
                self.terminal
                    .lock()
                    .map_err(|_| "NATIVE_GAME_HOST_LOCK")?
                    .close_sequence = request.sequence;
                return Ok(());
            }
            if let Some(media)=request.operation.media {
                let result=self.window_proxy.as_ref().ok_or_else(||"MEDIA_HOST_UNBOUND".into()).and_then(|p|crate::media_session::submit(p,media));
                let mut state=control.report();if let Ok(media)=&result{state["media"]=media.clone();}
                if serde_json::to_vec(&state).map_or(true,|s|s.len()>7000){self.send(request.sequence,"REJECTED",control.report(),Some("MEDIA_HOST_REPLY_LIMIT"))?;continue;}
                self.send(request.sequence,if result.is_ok(){"STATE"}else{"REJECTED"},state,result.err().as_deref())?;continue;
            }
            if let Some(input)=request.operation.audio_input {
                let result=self.window_proxy.as_ref().ok_or_else(||"AUDIO_INPUT_HOST_UNBOUND".into()).and_then(|p|crate::audio::input_session::submit(p,input));
                let mut state=control.report();if let Ok(input)=&result{state["audioInput"]=input.clone();}
                if serde_json::to_vec(&state).map_or(true,|s|s.len()>7000){self.send(request.sequence,"REJECTED",control.report(),Some("AUDIO_INPUT_HOST_REPLY_LIMIT"))?;continue;}
                self.send(request.sequence,if result.is_ok(){"STATE"}else{"REJECTED"},state,result.err().as_deref())?;continue;
            }
            if let Some(window)=request.operation.window {
                let result=self.window_proxy.as_ref().ok_or_else(||"WINDOW_CONTROL_UNBOUND".into()).and_then(|p|crate::window_commands::submit(p,window));
                let mut state=control.report();
                if let Ok(window)=&result {state["window"]=window.clone();}
                if serde_json::to_vec(&state).map_or(true,|s|s.len()>7000) {
                    self.send(request.sequence,"REJECTED",control.report(),Some("WINDOW_CONTROL_REPLY_LIMIT"))?;continue;
                }
                self.send(request.sequence,if result.is_ok(){"STATE"}else{"REJECTED"},state,result.err().as_deref())?;
                continue;
            }
            let before = control.completed_steps();
            let result: Result<(), String> = match request.operation.op {
                Operation::ReadState => Ok(()),
                Operation::Pause => {
                    if let Some(proxy)=&self.window_proxy {crate::window_commands::primary_control(proxy,false)} else {control.pause();Ok(())}
                }
                Operation::Resume => if let Some(proxy)=&self.window_proxy {crate::window_commands::primary_control(proxy,true)} else {control.resume().map_err(str::to_owned)},
                Operation::Step => control.step().map_err(str::to_owned),
                Operation::Close | Operation::Window | Operation::AudioInput | Operation::Media => unreachable!(),
            };
            // The event loop can retire while a status request is in the pipe.
            // Leave that request pending for finish's actual teardown proof.
            if wake().is_err() {
                return Ok(());
            }
            let result = result.and_then(|()| {
                if matches!(request.operation.op, Operation::Pause | Operation::Step) {
                    let deadline = Instant::now() + Duration::from_secs(3);
                    loop {
                        let state = control.report();
                        if state["failed"] == true
                            || state["ended"] == true
                            || state["cancelled"] == true
                        {
                            return Err("NATIVE_GAME_HOST_SESSION_FAILED".into());
                        }
                        let stepped = request.operation.op != Operation::Step
                            || control.completed_steps() > before;
                        if stepped
                            && state["inFlight"] == false
                            && state["queuedDeliveries"] == 0
                            && state["awaitingRestore"] == false
                        {
                            break;
                        }
                        if Instant::now() >= deadline {
                            return Err("NATIVE_GAME_HOST_CONTROL_TIMEOUT".into());
                        }
                        thread::sleep(Duration::from_millis(1));
                    }
                }
                Ok(())
            });
            self.send(
                request.sequence,
                if result.is_ok() { "STATE" } else { "REJECTED" },
                control.report(),
                result.err().as_deref(),
            )?;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn native_host_terminal_is_last_even_when_control_reply_races() {
        let terminal = Arc::new(Mutex::new(Terminal::default()));
        let output = Arc::new(Mutex::new(Vec::new()));
        let (entered, waiting) = std::sync::mpsc::channel();
        let (release, resume) = std::sync::mpsc::channel();
        let t = terminal.clone();
        let o = output.clone();
        let first = thread::spawn(move || {
            t.lock().unwrap().publish(false, || {
                entered.send(()).unwrap();
                resume.recv().unwrap();
                o.lock().unwrap().push("STATE");
                Ok(())
            })
        });
        waiting.recv().unwrap();
        let t = terminal.clone();
        let o = output.clone();
        let final_reply = thread::spawn(move || {
            t.lock().unwrap().publish(true, || {
                o.lock().unwrap().push("CLOSED");
                Ok(())
            })
        });
        release.send(()).unwrap();
        first.join().unwrap().unwrap();
        final_reply.join().unwrap().unwrap();
        let mut terminal = terminal.lock().unwrap();
        terminal
            .publish(false, || panic!("reply after terminal"))
            .unwrap();
        assert_eq!(
            terminal
                .publish(true, || panic!("duplicate terminal"))
                .unwrap_err(),
            "NATIVE_GAME_HOST_DUPLICATE_CLOSE"
        );
        assert_eq!(*output.lock().unwrap(), vec!["STATE", "CLOSED"]);
    }
    #[test]
    fn native_host_terminal_preserves_output_failures() {
        let mut terminal = Terminal::default();
        assert_eq!(
            terminal
                .publish(false, || Err("NATIVE_GAME_HOST_WRITE".into()))
                .unwrap_err(),
            "NATIVE_GAME_HOST_WRITE"
        );
        assert!(!terminal.finished);
        assert_eq!(
            terminal
                .publish(true, || Err("NATIVE_GAME_HOST_WRITE".into()))
                .unwrap_err(),
            "NATIVE_GAME_HOST_WRITE"
        );
        assert!(terminal.finished);
        terminal
            .publish(false, || panic!("write after failed terminal"))
            .unwrap();
    }
    fn frame(owner: &str, seq: u64, op: &str) -> Vec<u8> {
        serde_json::to_vec(
            &json!({"protocol":PROTOCOL,"owner":owner,"sequence":seq,"operation":{"op":op}}),
        )
        .unwrap()
    }
    #[test]
    fn native_host_save_root_is_explicit_and_absolute() {
        assert!(save_root(&[]).unwrap().is_none());
        assert!(save_root(&["--save-root".into(), "relative".into()]).is_err());
        assert!(save_root(&["--save-root".into()]).is_err());
        let path = std::env::temp_dir().join("native-preview-save-selection");
        let args = vec!["--save-root".into(), path.clone().into_os_string()];
        assert_eq!(save_root(&args).unwrap(), Some(path));
        let mut duplicate = args.clone();
        duplicate.extend(args);
        assert!(save_root(&duplicate).is_err());
    }
    #[test]
    fn native_host_admits_only_explicit_ordinary_owner() {
        assert!(selected(&[]).unwrap().is_none());
        let mut args: Vec<OsString> = vec![
            "--native-host-stdio".into(),
            PROTOCOL.into(),
            "--native-host-owner".into(),
            "preview:123".into(),
        ];
        assert_eq!(selected(&args).unwrap().as_deref(), Some("preview:123"));
        args.push("--profile-frames".into());
        assert!(selected(&args).is_err());
    }
    #[test]
    fn native_host_rejects_replay_wrong_owner_and_unknown_fields() {
        assert!(decode(&frame("preview:123", 1, "pause"), "preview:123", 1).is_ok());
        assert!(decode(&frame("preview:other", 1, "pause"), "preview:123", 1).is_err());
        assert!(decode(&frame("preview:123", 1, "pause"), "preview:123", 2).is_err());
        let mut v: Value = serde_json::from_slice(&frame("preview:123", 1, "pause")).unwrap();
        v["operation"]["extra"] = true.into();
        assert!(decode(&serde_json::to_vec(&v).unwrap(), "preview:123", 1).is_err());
    }
    #[test]
    fn native_host_rejects_oversize_utf8_and_unknown_operations() {
        assert!(decode(&vec![b' '; MAX_INPUT + 1], "preview:123", 1).is_err());
        assert!(decode(&[255], "preview:123", 1).is_err());
        assert!(decode(&frame("preview:123", 1, "mutate-world"), "preview:123", 1).is_err());
        for op in ["read-state", "pause", "resume", "step", "close"] {
            assert!(decode(&frame("preview:123", 1, op), "preview:123", 1).is_ok());
        }
    }
}

#[cfg(test)]
#[test]
fn media_startup_is_explicit_and_keeps_unknown_arguments_closed() {
    let base:Vec<OsString>=["--native-host-stdio",PROTOCOL,"--native-host-owner","preview:media-test"].into_iter().map(OsString::from).collect();
    for (flag,value) in [("--allow-camera-ms","2000"),("--media-root","trusted-root")] {
        let mut args=base.clone();args.extend([flag.into(),value.into()]);
        assert_eq!(selected(&args).unwrap().as_deref(),Some("preview:media-test"));
    }
    for flag in ["--allow-camera","--capture","--media-permission"] {
        let mut args=base.clone();args.push(flag.into());assert!(selected(&args).is_err());
    }
}

#[cfg(test)]
#[test]
fn microphone_extension_is_exclusive_and_cannot_supply_consent() {
    let request=|op:serde_json::Value|serde_json::to_vec(&json!({"protocol":PROTOCOL,"owner":"preview:test","sequence":1,"operation":op})).unwrap();
    let valid=json!({"op":"audio-input","audioInput":{"version":"audio-input-control/1","command":{"kind":"start","endpoint":"default"}}});
    assert!(decode(&request(valid.clone()),"preview:test",1).is_ok());
    for invalid in [json!({"op":"audio-input"}),json!({"op":"read-state","audioInput":valid["audioInput"]}),json!({"op":"audio-input","audioInput":{"version":"audio-input-control/1","command":{"kind":"start","endpoint":"default","allow":true}}})]{assert!(decode(&request(invalid),"preview:test",1).is_err());}
}
