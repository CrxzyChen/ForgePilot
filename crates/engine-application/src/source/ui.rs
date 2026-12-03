//! Independent admission of the frozen R16 UI/audio Player envelope.
use serde_json::Value;

pub fn admit(
    value: &Value,
    program: &ai_game_runtime::admission::NativeProgram,
    audio_source: &crate::source::audio::Admission,
) -> Result<(), String> {
    if value["version"] != "native-player/15" {
        return Err("NATIVE_UI_DELIVERY_VERSION".into());
    }
    let audio = audio_source.validate(value, program)?;
    let Some(ui) = value.get("ui") else {
        return if audio || crate::source::rendering_features::admit(value)?.is_some()
            || crate::network::admit(value)?.is_some() {
            Ok(())
        } else {
            Err("NATIVE_UI_BUNDLE_MISSING".into())
        };
    };
    if !matches!(ui["version"].as_str(),Some("native-ui-bundle/3"|"native-ui-bundle/4")) {
        return Err("NATIVE_UI_BUNDLE_VERSION".into());
    }
    let resources = match value.get("resources") {
        None => &[][..],
        Some(value) => value.as_array().ok_or("NATIVE_RESOURCE_CATALOG")?,
    };
    ai_game_presentation::ui::bundle_v3::admit(ui, &program.input_actions, &program.registry, resources)?;
    Ok(())
}

