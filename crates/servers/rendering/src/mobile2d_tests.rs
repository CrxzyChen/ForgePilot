use super::*;
use serde_json::json;
fn request() -> Request {
    serde_json::from_value(json!({"version":"rendering-mobile2d/1","tier":"mobile2d","fallback":"reject","effects":{"automaticExposure":"off","spatialLighting":"off"}})).unwrap()
}
#[test]
fn mobile_canvas_requires_explicit_version_and_preserves_desktop_rejection() {
    let r=request();let mut f=super::tests::facts();f.cube_arrays=false;f.hdr_storage=false;f.compute=false;
    assert_eq!(legacy(&f).unwrap_err(),"RENDER_CUBE_ARRAY_UNSUPPORTED");
    let selected=r.resolve(&f).unwrap();assert_eq!(selected.actual,Tier::Mobile2d);
    assert!(!selected.automatic_exposure && !selected.spatial_lighting);
    assert!(selected.viewport(1290,2796).is_ok());assert!(selected.viewport(4096,4096).is_err());
    let mut value=serde_json::to_value(r).unwrap();assert_eq!(value["version"],"rendering-mobile2d/1");
    for (field,replacement) in [("version",json!("rendering-features/1")),("tier",json!("base")),("fallback",json!("base")),("effects",json!({"automaticExposure":"optional","spatialLighting":"off"}))] {
        let mut bad=value.clone();bad[field]=replacement;assert!(serde_json::from_value::<Request>(bad).is_err());
    }
    value["unknown"]=json!(true);assert!(serde_json::from_value::<Request>(value).is_err());
    f.depth_msaa4=false;assert!(request().resolve(&f).is_err());
}
#[test]
fn mobile_canvas_rejects_3d_effects_in_cold_admission() {
    let r=request();assert!(r.admit_components(["render:shape2d","render:sprite2d","core:transform2d"].into_iter()).is_ok());
    for component in ["render:mesh3d","render:camera3d","render:camera-imaging","render:reflection-probes","render:weather","render:spatial-lighting","render:unknown"] {
        assert!(r.admit_components([component].into_iter()).unwrap_err().starts_with("RENDER_MOBILE2D_COMPONENT_UNSUPPORTED:"));
    }
}

#[test]
fn mobile_scene_requires_its_own_opaque_mesh_contract() {
    let json = json!({"version":"rendering-mobile3d/1","tier":"mobile3d","fallback":"reject","effects":{"automaticExposure":"off","spatialLighting":"off"}});
    let request: Request = serde_json::from_value(json.clone()).unwrap();
    assert_eq!(serde_json::to_value(&request).unwrap(), json);
    let supported = ["render:camera3d", "render:mesh3d", "render:material", "render:directional-light", "ui:state"];
    request.admit_components(supported.into_iter()).unwrap();
    assert!(request.admit_components(["render:animation"].into_iter()).is_err());
    let mut skinned = json.clone();
    skinned["version"] = json!("rendering-mobile3d/2");
    let mobile_skin: Request = serde_json::from_value(skinned.clone()).unwrap();
    mobile_skin.admit_components(["render:mesh3d","render:animation"].into_iter()).unwrap();
    assert_eq!(serde_json::to_value(&mobile_skin).unwrap(), skinned);
    assert!(mobile_skin.admit_components(["render:weather"].into_iter()).is_err());
    assert!(mobile_skin.admit_components(["render:mesh-lod"].into_iter()).is_err());
    let mut lod = json.clone(); lod["version"] = json!("rendering-mobile3d/3");
    let mobile_lod: Request = serde_json::from_value(lod.clone()).unwrap();
    assert!(mobile_lod.admit_components(["render:stream-cell"].into_iter()).is_err());
    mobile_lod.admit_components(["render:mesh3d","render:mesh-lod","render:animation"].into_iter()).unwrap();
    assert_eq!(serde_json::to_value(mobile_lod).unwrap(), lod);
    for component in ["render:camera2d","render:weather","render:point-light","render:unknown"] {
        assert_eq!(request.admit_components([component].into_iter()).unwrap_err(), format!("RENDER_MOBILE3D_COMPONENT_UNSUPPORTED:{component}"));
    }
    for (field,value) in [("version",json!("rendering-mobile2d/1")),("tier",json!("base")),("fallback",json!("base")),
        ("effects",json!({"automaticExposure":"off","spatialLighting":"optional"}))] {
        let mut wrong=json.clone(); wrong[field]=value;
        assert!(serde_json::from_value::<Request>(wrong).is_err());
    }
    let mut facts = super::tests::facts();
    facts.compute=false; facts.cube_arrays=false; facts.hdr_render=false;
    assert_eq!(request.resolve(&facts).unwrap().actual,Tier::Mobile3d);
    facts.depth_msaa4=false;
    assert_eq!(request.resolve(&facts).unwrap_err(),"RENDER_MOBILE3D_DEVICE_UNSUPPORTED");
}
