//! Command-line selection, diagnostic protocol lifetime and exit policy.
use crate::{bootstrap, player_control_stdio, resource_decode_live, resource_decode_stdio};
use std::{env, path::PathBuf};
pub(crate) mod target_admission;
mod debug_progress;
mod debug_progress_save;
mod debug_world;
#[cfg(any(target_os = "android", target_os = "ios"))]
pub(crate) mod mobile;

pub(crate) fn event_loop() -> Result<winit::event_loop::EventLoop<crate::scheduling_probe::ProbeEvent>, String> {
    let mut builder=winit::event_loop::EventLoop::<crate::scheduling_probe::ProbeEvent>::with_user_event();
    #[cfg(target_os = "android")]
    {
        use winit::platform::android::EventLoopBuilderExtAndroid;
        builder.with_android_app(ai_game_platform_drivers::mobile::android::app().map_err(|e|e.to_string())?.clone());
    }
    builder.build().map_err(|e|e.to_string())
}
pub(crate) fn argument_value(arguments: &[std::ffi::OsString], name: &str) -> Option<PathBuf> {
    arguments
        .windows(2)
        .find(|pair| pair[0] == name)
        .map(|pair| PathBuf::from(&pair[1]))
}

pub(crate) fn argument_u32(arguments: &[std::ffi::OsString], name: &str, fallback: u32) -> u32 {
    argument_value(arguments, name)
        .and_then(|value| value.to_string_lossy().parse::<u32>().ok())
        .filter(|value| *value > 0)
        .unwrap_or(fallback)
}

pub(crate) fn run() -> Result<(), String> {
    #[cfg(target_os = "ios")]
    mobile::initialize_ios()?;
    #[cfg(target_os = "ios")]
    let arguments=mobile::arguments()?;
    #[cfg(not(target_os = "ios"))]
    let arguments = env::args_os().skip(1).collect::<Vec<_>>();
    if arguments.iter().any(|a|a=="--save-debug-world"||a=="--prepare-debug-world") {
        if arguments.len()!=1{return Err("SCRIPT_DEBUG_WORLD_ARGUMENTS".into());}
        return if arguments[0]=="--save-debug-world"{debug_world::save()}else{debug_world::load()};
    }
    if arguments.iter().any(|a|a=="--save-debug-progress") {
        if arguments.len()!=1{return Err("SCRIPT_DEBUG_SAVE_ARGUMENTS".into());}
        return debug_progress_save::run();
    }
    if arguments.iter().any(|a|a=="--prepare-debug-progress") {
        if arguments.len()!=1 {return Err("SCRIPT_DEBUG_LOAD_ARGUMENTS".into());}
        return debug_progress::run();
    }
    if arguments.iter().any(|a|a=="--save-evolution-identity") {
        if arguments.len()!=2 || arguments[0]!="--save-evolution-identity" {return Err("NATIVE_SAVE_EVOLUTION_ARGUMENTS".into());}
        let package=crate::package::load_package(&PathBuf::from(&arguments[1]))?;
        let native=package.runtime.native.as_ref().ok_or("NATIVE_SAVE_EVOLUTION_REQUIRED")?;
        let mut report=ai_game_application::persistence::evolution::identity_report(native,&package.scene)?;
        report["projectId"]=package.project.id.into();
        println!("{}",serde_json::to_string(&report).map_err(|e|e.to_string())?);
        return Ok(());
    }
    if arguments.iter().any(|a| a == "--restricted-platform-preflight") {
        if arguments.len() != 2 || arguments[0] != "--restricted-platform-preflight" {
            return Err("RESTRICTED_PLATFORM_ARGUMENTS".into());
        }
        let text = arguments[1].to_str().ok_or("RESTRICTED_PLATFORM_REQUEST")?;
        if text.len() > ai_game_platform_api::restricted::MAX_REQUEST_BYTES {
            return Err("RESTRICTED_PLATFORM_REQUEST_CAPACITY".into());
        }
        let request = serde_json::from_str::<ai_game_platform_api::restricted::Request>(text)
            .map_err(|_| "RESTRICTED_PLATFORM_REQUEST")?;
        let report = ai_game_platform_drivers::restricted::preflight(request)?;
        println!("{}", serde_json::to_string(&report).map_err(|e| e.to_string())?);
        return Ok(());
    }
    if arguments.iter().any(|a|a=="--audio-input-check") {
        if arguments.iter().any(|a|a!="--audio-input-check"&&a!="--allow-microphone") || arguments.len()>2 {return Err("NATIVE_AUDIO_INPUT_CHECK_ARGUMENTS".into());}
        println!("{}",crate::audio::input_check::run(arguments.iter().any(|a|a=="--allow-microphone")));
        return Ok(());
    }
    if arguments.iter().any(|argument| argument=="--native-target-profile") {
        if arguments.len()!=1 { return Err("NATIVE_TARGET_PROFILE_ARGUMENTS".into()); }
        println!("{}",ai_game_platform_drivers::target::profile());
        return Ok(());
    }
    if arguments.iter().any(|a| a == "--engine-capabilities") {
        if arguments.len() != 1 { return Err("ENGINE_CAPABILITY_QUERY_ARGUMENTS".into()); }
        println!("{}", serde_json::to_string(crate::capability_host::installed()?.profile()).map_err(|e| e.to_string())?);
        return Ok(());
    }
    let live_selected = resource_decode_live::selected(&arguments)?;
    let diagnostics_selected = resource_decode_stdio::selected(&arguments, live_selected)?;
    let control_selected = player_control_stdio::selected(&arguments, live_selected)?;
    let owner = if live_selected {
        Some(resource_decode_live::Owner::new(|| {
            ai_game_runtime::admission::session_id()
                .map_err(|_| "PLAYER_DECODE_OWNER_ID".to_owned())
        })?)
    } else {
        None
    };
    let diagnostics = owner
        .as_ref()
        .filter(|_| diagnostics_selected || control_selected)
        .map(|owner| resource_decode_stdio::Reader::new(owner));
    let guard = resource_decode_live::enter(owner.clone());
    let control = diagnostics
        .as_ref()
        .filter(|_| control_selected)
        .map(|reader| player_control_stdio::Completion::for_arguments(reader.owner(), &arguments));
    let result = bootstrap::run(arguments, diagnostics.clone(), control.clone());
    if let Some(reply) = control
        .as_ref()
        .and_then(|control| control.finish(result.is_ok()))
    {
        player_control_stdio::write(&mut std::io::stdout(), &reply)?;
    }
    if let Some(diagnostics) = diagnostics {
        diagnostics.close();
    }
    drop(guard);
    if let Some(owner) = owner {
        println!("{}", resource_decode_live::Owner::report(&owner, &result));
    }
    result
}
