//! Cold mobile Host selection. Gameplay and workers use the ordinary bootstrap.
use std::ffi::OsString;

#[cfg(target_os = "android")]
pub(crate) fn presentation_fps() -> Result<Option<u32>, String> {
    use std::io::Read;
    #[derive(serde::Deserialize)]
    #[serde(deny_unknown_fields)]
    struct Presentation { version: String, fps: u32 }
    let app = ai_game_platform_drivers::mobile::android::app().map_err(|e| e.to_string())?;
    let assets = app.asset_manager();
    let Some(asset) = assets.open(c"player-presentation.json") else { return Ok(None); };
    let mut bytes = Vec::new();
    asset.take(257).read_to_end(&mut bytes).map_err(|_| "MOBILE_PRESENTATION_CONFIG")?;
    if bytes.len() > 256 { return Err("MOBILE_PRESENTATION_CONFIG".into()); }
    let p: Presentation = serde_json::from_slice(&bytes).map_err(|_| "MOBILE_PRESENTATION_CONFIG")?;
    if p.version != "mobile-presentation/1" || !(1..=1000).contains(&p.fps) {
        return Err("MOBILE_PRESENTATION_CONFIG".into());
    }
    Ok(Some(p.fps))
}

#[cfg(target_os = "android")]
pub(crate) fn clock_pacing() -> Result<ai_game_runtime::host_schedule::ClockPacing, String> {
    use ai_game_runtime::host_schedule::ClockPacing;
    use std::io::Read;
    #[derive(serde::Deserialize)]
    #[serde(deny_unknown_fields)]
    struct Selection { version: String, pacing: String }

    let app = ai_game_platform_drivers::mobile::android::app().map_err(|e| e.to_string())?;
    let assets = app.asset_manager();
    let Some(asset) = assets.open(c"game/fixed-step-clock.json") else {
        return Ok(ClockPacing::Strict);
    };
    let mut bytes = Vec::new();
    asset.take(257).read_to_end(&mut bytes).map_err(|_| "MOBILE_CLOCK_PACING")?;
    if bytes.len() > 256 { return Err("MOBILE_CLOCK_PACING".into()); }
    let selection: Selection = serde_json::from_slice(&bytes).map_err(|_| "MOBILE_CLOCK_PACING")?;
    if selection.version != "mobile-fixed-step-clock/1" || selection.pacing != "local-fixed-step/1" {
        return Err("MOBILE_CLOCK_PACING".into());
    }
    Ok(ClockPacing::LocalFixedStep)
}
pub(crate) fn control_owner() -> Result<Option<String>,String> {
    use std::io::Read;
    let path=ai_game_platform_drivers::mobile::roots().map_err(|e|e.to_string())?.content.join("development-host.json");
    let input=match std::fs::File::open(path) {Ok(f)=>f,Err(e) if e.kind()==std::io::ErrorKind::NotFound=>return Ok(None),Err(e)=>return Err(e.to_string())};
    let mut bytes=Vec::new();input.take(1025).read_to_end(&mut bytes).map_err(|e|e.to_string())?;
    if bytes.len()>1024 {return Err("MOBILE_HOST_CONTRACT".into());}
    let value:serde_json::Value=serde_json::from_slice(&bytes).map_err(|_|"MOBILE_HOST_CONTRACT")?;
    let owner=value["owner"].as_str().ok_or("MOBILE_HOST_CONTRACT")?;
    if value.as_object().is_none_or(|v|v.len()!=3)||value["version"]!="mobile-development-host/1"||value["transport"]!="private-files"||!owner.starts_with("preview:")||!(9..=128).contains(&owner.len())||!owner.bytes().all(|b|b.is_ascii_alphanumeric()||b==b':'||b==b'-') {return Err("MOBILE_HOST_CONTRACT".into());}
    Ok(Some(owner.to_owned()))
}

pub(crate) fn arguments() -> Result<Vec<OsString>, String> {
    let roots=ai_game_platform_drivers::mobile::roots().map_err(|e|e.to_string())?;
    Ok(vec!["--package".into(), roots.content.join("player-package.json").into_os_string()])
}
#[cfg(target_os = "android")]
pub(crate) fn run_android(app: winit::platform::android::activity::AndroidApp) -> Result<(), String> {
    let result=(|| {
        ai_game_platform_drivers::mobile::android::initialize(app).map_err(|e|e.to_string())?;
        super::super::bootstrap::run(arguments()?,None,None)
    })();
    if result.is_err(){ai_game_platform_drivers::mobile::android::startup_failed();}
    ai_game_platform_drivers::mobile::close();
    result
}
#[cfg(target_os = "ios")]
pub(crate) fn initialize_ios() -> Result<(), String> {
    ai_game_platform_drivers::mobile::ios::initialize().map_err(|e|e.to_string())
}
