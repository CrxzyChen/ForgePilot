//! Cold project policy closure; actual adapter selection belongs to Rendering.
use serde_json::Value;
use ai_game_rendering::features::Request;
pub fn admit(value:&Value)->Result<Option<Request>,String> {
    let request=value.get("rendering_features").map(|v|serde_json::from_value::<Request>(v.clone()).map_err(|e|format!("RENDER_FEATURE_SOURCE_INVALID: {e}"))).transpose()?;
    if let Some(request)=&request {
        if !matches!(value["version"].as_str(),Some("native-player/15"|"native-player/16")) {return Err("RENDER_FEATURE_PLAYER_VERSION".into());}
        let components=value.pointer("/program/registry/components").and_then(Value::as_array).ok_or("RENDER_FEATURE_REGISTRY")?;
        request.admit_components(components.iter().filter_map(|c|c["type"].as_str()))?;
        if request.tier == ai_game_rendering::features::Tier::Mobile3d && !request.mobile_static_shadows {
            if let Some(instances) = value.pointer("/program/components").and_then(Value::as_array) {
                if instances.iter().any(|pair| pair[1]["component_type"] == "render:directional-light" && pair[1]["value"]["shadowEnabled"] == true) {
                    return Err("RENDER_MOBILE3D_SHADOW_UNSUPPORTED".into());
                }
            }
        }
    }
    if let Some(catalog)=value.get("scene_catalog").and_then(Value::as_object) {
        for source in catalog.values() {
            let native=&source["native"];
            if native.get("rendering_features")!=value.get("rendering_features") {return Err("RENDER_FEATURE_PROJECT_CONFLICT".into());}
            if native.get("scene_catalog").is_some() {return Err("RENDER_FEATURE_NESTED_CATALOG".into());}
            admit(native)?;
        }
    }
    Ok(request)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    fn source()->Value {json!({"version":"native-player/15","program":{"registry":{"components":[{"type":"render:camera-exposure"}]}},"rendering_features":{"version":"rendering-features/1","tier":"enhanced","fallback":"reject","effects":{"automaticExposure":"required","spatialLighting":"off"}}})}
    #[test]
    fn rendering_feature_source_rejects_null_legacy_versions_and_hidden_effects() {
        let s=source();assert!(admit(&s).unwrap().is_some());assert!(admit(&json!({"version":"native-player/2"})).unwrap().is_none());
        for (field,value) in [("rendering_features",Value::Null),("version",json!("native-player/11"))] {let mut bad=s.clone();bad[field]=value;assert!(admit(&bad).is_err());}
        let mut bad=s;bad["rendering_features"]["effects"]["automaticExposure"]=json!("off");assert_eq!(admit(&bad).unwrap_err(),"RENDER_FEATURE_EFFECT_NOT_DECLARED");
    }
    #[test]
    fn mobile_forward_rejects_unavailable_shadows() {
        let mut p=json!({"version":"native-player/15","program":{"registry":{"components":[{"type":"render:directional-light"}]},"components":[[{"object":"test:sun","component":"test:light"},{"component_type":"render:directional-light","value":{"shadowEnabled":false}}]]},"rendering_features":{"version":"rendering-mobile3d/1","tier":"mobile3d","fallback":"reject","effects":{"automaticExposure":"off","spatialLighting":"off"}}});
        assert!(admit(&p).is_ok());
        p["program"]["components"][0][1]["value"]["shadowEnabled"]=json!(true);
        assert_eq!(admit(&p).unwrap_err(),"RENDER_MOBILE3D_SHADOW_UNSUPPORTED");
        p["rendering_features"]["version"]=json!("rendering-mobile3d/4");
        assert_eq!(admit(&p).unwrap_err(),"RENDER_MOBILE3D_SHADOW_UNSUPPORTED");
        p["rendering_features"]["version"]=json!("rendering-mobile3d/5");
        assert!(admit(&p).unwrap().unwrap().mobile_static_shadows);
    }
    #[test]
    fn all_catalog_scenes_must_keep_one_cold_rendering_request() {
        let s=source();let mut p=s.clone();p["version"]=json!("native-player/16");p["scene_catalog"]=json!({"scene:next":{"native":s}});assert!(admit(&p).is_ok());
        p["scene_catalog"]["scene:next"]["native"]["rendering_features"]["effects"]["automaticExposure"]=json!("optional");assert_eq!(admit(&p).unwrap_err(),"RENDER_FEATURE_PROJECT_CONFLICT");
        p["scene_catalog"]["scene:next"]["native"]=source();p.as_object_mut().unwrap().remove("rendering_features");assert_eq!(admit(&p).unwrap_err(),"RENDER_FEATURE_PROJECT_CONFLICT");
    }
}
