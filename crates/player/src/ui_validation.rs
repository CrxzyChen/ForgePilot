use serde_json::Value;
use std::collections::BTreeSet;
#[cfg(test)] use ai_game_application::source::ui::admit;
#[cfg(test)]
pub(crate) fn verify_images(value: &Value, root: &std::path::Path) -> Result<usize, String> {
    Ok(verify_image_paths(value, root)?.len())
}
/// Cold package verification also reads inactive UI image closures. The ordinary
/// window owns a separate live cache; this receipt is not GPU residency evidence.
pub(crate) fn verify_image_paths(
    value: &Value,
    root: &std::path::Path,
) -> Result<BTreeSet<String>, String> {
    let mut checked = BTreeSet::new();
    if !matches!(
        value["version"].as_str(),
        Some("native-player/15" | "native-player/16")
    ) {
        return Ok(checked);
    }
    let mut sources = vec![value];
    if let Some(catalog) = value["scene_catalog"].as_object() {
        sources.extend(catalog.values().map(|entry| &entry["native"]));
    }
    for source in sources {
        if source.get("ui").is_none() {
            continue;
        }
        let actions = serde_json::from_value(source["program"]["input_actions"].clone())
            .map_err(|_| "NATIVE_UI_BUNDLE_BINDING")?;
        let resources = match source.get("resources") {
            None => &[][..],
            Some(value) => value.as_array().ok_or("NATIVE_RESOURCE_CATALOG")?,
        };
        let admitted = crate::ui_bundle_v3::admit(
            &source["ui"],
            &actions,
            &source["program"]["registry"],
            resources,
        )?;
        let _fonts=crate::ui_bundle_v3::load_fonts::<crate::ui_files::UiFiles>(&admitted,root,||false)?;
        let images = crate::ui_bundle_v3::load_images::<crate::ui_files::UiFiles>(&admitted, root)?;
        for id in images.pixels.into_keys() {
            let path = admitted.resources()[&id]["projectPath"]
                .as_str()
                .ok_or("NATIVE_UI_IMAGE_RESOURCE")?;
            checked.insert(path.to_owned());
        }
    }
    Ok(checked)
}

#[cfg(test)]
#[path = "native_ui_delivery_v2_tests.rs"]
mod tests;
