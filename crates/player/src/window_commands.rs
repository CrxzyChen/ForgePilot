//! Internal window-control/1 extension of the existing ordinary Host endpoint.
//! Requests run on the window owner, never on the pipe or simulation thread.
use crate::GameHost;
use ai_game_platform_api::{
    input::{Ime, WindowEvent},
    window::Capture,
};
use serde::Deserialize;
use serde_json::{Value, json};
use winit::event_loop::{ActiveEventLoop, EventLoopProxy};
#[derive(Clone, Debug, Deserialize, PartialEq)]
#[serde(tag = "kind", rename_all = "kebab-case", deny_unknown_fields)]
pub(crate) enum Command {
    InputDevices,
    InputRumble {request:ai_game_platform_api::input::devices::Rumble},
    InputRebind {revision:u64,bindings:Vec<(String,Vec<String>)>},
    InputRecordStart,
    InputRecordStop,
    InputReplay {tape:ai_game_interaction::recording::Tape},
    InputInjectPad {event:ai_game_platform_api::input::devices::PadEvent},
    InputInjectTouch {event:ai_game_platform_api::input::devices::Touch},
    VirtualKeyboard {visible:bool},
    AccessibilityLanguage { language:String },
    List,
    State,
    Close,
    TextFocus {
        rect: [f64; 4],
    },
    TextBlur,
    Text {
        phase: String,
        text: String,
        range: Option<(usize, usize)>,
    },
    Select {
        start: usize,
        end: usize,
    },
    Copy,
    Cut,
    Paste,
    Capture {
        mode: String,
    },
    Lifecycle {
        event: String,
    },
    Resize {
        size: [u32; 2],
    },
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Request {
    pub version: String,
    pub window: u64,
    pub command: Command,
}
pub(crate) struct PrimaryControl {
    pub resume: bool,
    pub reply: std::sync::mpsc::SyncSender<Result<(), String>>,
}
pub(crate) fn primary_control(
    proxy: &EventLoopProxy<crate::scheduling_probe::ProbeEvent>,
    resume: bool,
) -> Result<(), String> {
    let (reply, rx) = std::sync::mpsc::sync_channel(1);
    proxy
        .send_event(crate::scheduling_probe::ProbeEvent::ApplicationControl(
            PrimaryControl { resume, reply },
        ))
        .map_err(|_| "WINDOW_CONTROL_CLOSED")?;
    rx.recv_timeout(std::time::Duration::from_secs(5))
        .map_err(|_| "WINDOW_CONTROL_TIMEOUT".to_owned())?
}
pub(crate) struct Pending {
    pub window: u64,
    pub command: Command,
    pub reply: std::sync::mpsc::SyncSender<Result<Value, String>>,
}
pub(crate) fn submit(
    proxy: &EventLoopProxy<crate::scheduling_probe::ProbeEvent>,
    r: Request,
) -> Result<Value, String> {
    if r.version != "window-control/1" {
        return Err("WINDOW_CONTROL_VERSION".into());
    }
    let (reply, rx) = std::sync::mpsc::sync_channel(1);
    proxy
        .send_event(crate::scheduling_probe::ProbeEvent::WindowCommand(
            Pending {
                window: r.window,
                command: r.command,
                reply,
            },
        ))
        .map_err(|_| "WINDOW_CONTROL_CLOSED")?;
    rx.recv_timeout(std::time::Duration::from_secs(5))
        .map_err(|_| "WINDOW_CONTROL_TIMEOUT".to_owned())?
}
pub(crate) fn summary(a: &mut GameHost) -> Value {
    let mut r = state(a);
    for key in ["monitors", "ui", "text", "viewport", "input"] {
        r.as_object_mut().unwrap().remove(key);
    }
    r
}
pub(crate) fn state(a: &mut GameHost) -> Value {
    let monitors=a.window.as_ref().map(|w|a.displays.enumerate(w).iter().take(16).map(|m|json!({"id":m.id.0,"name":m.name,"size":[m.size.width,m.size.height],"scale":m.scale})).collect::<Vec<_>>());
    let display=a.display.map(|d|json!({"id":d.window.0,"monitor":d.monitor.map(|m|m.0),"size":[d.size.width,d.size.height],"scale":d.scale,"generation":d.generation}));
    let text=a.view.text_entry.as_ref().map(|e|json!({"text":e.document.text().chars().take(128).collect::<String>(),"textBytes":e.document.text().len(),"textComplete":e.document.text().chars().count()<=128,"selection":[e.document.selection().start,e.document.selection().end],"preedit":e.input.preedit().0.chars().take(128).collect::<String>(),"preeditBytes":e.input.preedit().0.len(),"range":e.input.preedit().1,"focused":e.input.ticket().is_some(),"captured":e.input.captured(),"candidate":e.candidate()}));
    let mut result=json!({"input":{"mappingRevision":a.interaction.mapping_revision(),"mappingIdentity":a.interaction.mapping_identity(),"lastReceipt":a.interaction.last_receipt,"held":a.interaction.held_count(),"contacts":a.devices.contact_count(),"devices":a.devices.connected(),"replayRemaining":a.semantic_replay.as_ref().map_or(0,|(_,_,q)|q.len())},"version":"window-state/1","display":display,"monitors":monitors,"view":format!("{:?}",a.view.id()),"viewport":a.view.viewport(),"ui":a.view.ui.as_ref().map(|u|{let r=u.report();json!({"visibleView":r["visibleView"],"focus":r["focus"],"activated":r["activated"]})}),"osFocused":a.window.as_ref().is_some_and(|w|w.has_focus()),"tick":a.tick,"text":text,"paused":a.application.schedule.paused(),"closed":a.application.is_closed(),"closing":a.exit_requested,"worker":a.native_worker.is_some(),"renderer":a.render_owner.is_some(),"session":a.native_worker.as_ref().map(|w|w.initial_identity().session.clone())});
    if let Some(selection)=a.render_owner.as_ref().and_then(|owner|owner.feature_selection()).or_else(||a.render_output.as_ref().and_then(|output|output.server.feature_selection())){result["renderingFeatures"]=selection;}
    #[cfg(any(target_os="android",target_os="ios"))]
    {
        let audio=a.audio.device.as_ref().and_then(|device|device.observation());
        result["mobile"]=json!({"version":"mobile-host/1","surfaceSuspended":a.mobile.surface_suspended,
            "lifecycleBlocked":a.application.lifecycle.blocked(),"framesPresented":a.frames_presented,
            "audio":audio.as_ref().map(|v|json!({"device":v["device"],"output":v["work"]["output"],"startupPending":v["startupPending"],"diagnostic":v["diagnostic"]})),
            "microphone":format!("{:?}",ai_game_platform_drivers::mobile::permission(ai_game_platform_api::mobile::Permission::Microphone)),
            "target":ai_game_platform_drivers::target::profile()});
    }
    result["accessibility"]=a.accessibility.report();
    result
}
pub(crate) fn execute(a: &mut GameHost, e: &ActiveEventLoop, c: Command) -> Result<Value, String> {
    match c {
        Command::InputDevices|Command::InputRumble{..}=>return Err("INPUT_ROUTER_REQUIRED".into()),
        Command::InputRebind{revision,bindings}=>{
            if a.semantic_replay.is_some(){return Err("INPUT_REPLAY_BUSY".into());}
            a.interaction.rebind(revision,bindings).map_err(str::to_owned)?;
            a.devices.cancel();let _=a.route_native_ui(ai_game_ui::interaction::Input::Blur);a.flush_focus_releases();a.sync_stick_visual();
        }
        Command::InputRecordStart=>a.interaction.begin_recording().map_err(str::to_owned)?,
        Command::InputRecordStop=>return a.interaction.finish_recording().map(|t|json!({"tape":t})).map_err(str::to_owned),
        Command::InputReplay{tape}=>a.replay_semantic(tape)?,
        // Explicit diagnostic input, not native connection/device qualification.
        Command::InputInjectPad{event}=>{
            if event.device().id<ai_game_platform_api::input::devices::DIAGNOSTIC_DEVICE_BASE{return Err("INPUT_DIAGNOSTIC_DEVICE_ID".into());}
            a.route_pad(event)?;
        }
        Command::InputInjectTouch{event}=>{
            if event.device.id<ai_game_platform_api::input::devices::DIAGNOSTIC_DEVICE_BASE{return Err("INPUT_DIAGNOSTIC_DEVICE_ID".into());}
            a.route_touch(event)?;
        }
        Command::VirtualKeyboard{visible}=>ai_game_platform_drivers::input::virtual_keyboard(visible).map_err(|e|e.to_string())?,
        Command::AccessibilityLanguage{language}=>{if language.len()>64{return Err("ACCESSIBILITY_LANGUAGE_LIMIT".into());}if !ai_game_platform_drivers::accessibility::supported(){return Err("ACCESSIBILITY_PLATFORM_UNSUPPORTED".into());}a.accessibility.language=language;a.sync_accessibility();},
        Command::List => return Err("WINDOW_CONTROL_TARGET".into()),
        Command::State => {}
        Command::Close => a.route_window_event(e, WindowEvent::CloseRequested),
        Command::TextFocus { rect } => {
            if !ai_game_platform_drivers::window::ports::capabilities().ime {
                return Err("PLATFORM_WINDOW_Unsupported".into());
            }
            let entry = a.view.text_entry.get_or_insert_with(Default::default);
            entry.place(rect).map_err(str::to_owned)?;
            a.release_text_focus();
            a.release_player_focus();
            if let Some(w) = &a.window {
                w.focus_window();
            }
            a.acquire_text_focus();
        }
        Command::TextBlur => a.release_text_focus(),
        Command::Text { phase, text, range } => {
            if text.len() > ai_game_ui::edit::LIMIT {
                return Err("TEXT_COMPOSITION_LIMIT".into());
            }
            let event = match phase.as_str() {
                "enabled" => Ime::Enabled,
                "disabled" => Ime::Disabled,
                "preedit" => Ime::Preedit(text, range),
                "commit" => Ime::Commit(text),
                _ => return Err("WINDOW_TEXT_PHASE".into()),
            };
            a.route_text(event)?;
        }
        Command::Select { start, end } => a
            .view
            .text_entry
            .as_mut()
            .ok_or("TEXT_FOCUS_MISSING")?
            .document
            .select(start..end)
            .map_err(str::to_owned)?,
        Command::Copy => a.clipboard_copy(false)?,
        Command::Cut => a.clipboard_copy(true)?,
        Command::Paste => a.clipboard_paste()?,
        Command::Capture { mode } => {
            let mode = match mode.as_str() {
                "release" => Capture::Release,
                "confined" => Capture::Confined,
                "locked" => Capture::Locked,
                _ => return Err("WINDOW_CAPTURE_MODE".into()),
            };
            let entry = a
                .view
                .text_entry
                .as_mut()
                .filter(|e| e.input.ticket().is_some())
                .ok_or("TEXT_FOCUS_MISSING")?;
            ai_game_platform_drivers::window::ports::capture(
                a.window.as_ref().ok_or("WINDOW_MISSING")?,
                mode,
            )
            .map_err(|e| e.to_string())?;
            entry.input.capture(mode != Capture::Release);
        }
        Command::Lifecycle { event } => {
            use ai_game_application::lifecycle::Event;
            let event = match event.as_str() {
                "background" => Event::Background,
                "foreground" => Event::Foreground,
                "suspend" => Event::Suspend,
                "resume" => Event::Resume,
                _ => return Err("WINDOW_LIFECYCLE_EVENT".into()),
            };
            a.apply_lifecycle(event);
        }
        Command::Resize { size } => {
            if size.contains(&0) || size.iter().any(|v| *v > 8192) {
                return Err("WINDOW_SIZE_LIMIT".into());
            }
            let _ = a
                .window
                .as_ref()
                .ok_or("WINDOW_MISSING")?
                .request_inner_size(winit::dpi::PhysicalSize::new(size[0], size[1]));
        }
    }
    a.refresh_text_port();
    Ok(state(a))
}
