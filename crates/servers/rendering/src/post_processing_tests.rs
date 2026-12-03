use super::*;
use serde_json::json;
fn request()->serde_json::Value {json!({"version":"rendering-features/2","tier":"enhanced","fallback":"reject","effects":{"automaticExposure":"off","spatialLighting":"off"},"postProcessing":{"reflections":{"mode":"required","steps":32,"distanceMilli":12000,"thicknessMilli":200,"strengthPermille":500},"bloom":{"mode":"required","radius":4,"thresholdMilli":1000,"strengthPermille":500}}})}
#[test]
fn post_profile_is_explicit_strict_and_bounded() {
    let value=request();let parsed:Request=serde_json::from_value(value.clone()).unwrap();
    assert_eq!(serde_json::to_value(parsed).unwrap(),value);
    for path in ["version","tier","postProcessing","effects"] {
        let mut bad=value.clone();bad.as_object_mut().unwrap().remove(path);
        assert!(serde_json::from_value::<Request>(bad).is_err(),"missing {path}");
    }
    for version in ["rendering-features/1","rendering-mobile2d/1","rendering-features/3"] {let mut bad=value.clone();bad["version"]=json!(version);assert!(serde_json::from_value::<Request>(bad).is_err());}
    for (effect,key,invalid) in [("reflections","steps",7),("reflections","steps",65),("reflections","distanceMilli",0),("reflections","distanceMilli",100001),("reflections","thicknessMilli",0),("reflections","thicknessMilli",1001),("reflections","strengthPermille",1001),("bloom","radius",0),("bloom","radius",9),("bloom","thresholdMilli",16001),("bloom","strengthPermille",2001)] {let mut bad=value.clone();bad["postProcessing"][effect][key]=json!(invalid);assert!(serde_json::from_value::<Request>(bad).is_err(),"{effect}.{key}");}
    for bad_value in [json!(null),json!(-1),json!(1.5),json!("32")] {let mut bad=value.clone();bad["postProcessing"]["reflections"]["steps"]=bad_value;assert!(serde_json::from_value::<Request>(bad).is_err());}
    let mut bad=value.clone();bad["postProcessing"]["bloom"]["history"]=json!(true);assert!(serde_json::from_value::<Request>(bad).is_err());
    let mut bad=value.clone();bad["postProcessing"]=json!(null);assert!(serde_json::from_value::<Request>(bad).is_err());
}
#[test]
fn post_required_never_downgrades_and_optional_reasons_are_explicit() {
    let f=Facts{backend:"neutral".into(),cube_arrays:true,hdr_render:true,hdr_sample:true,hdr_storage:true,hdr_msaa4:true,hdr_resolve:true,hdr_filter:true,hdr_blend:true,depth_render:true,depth_sample:true,depth_msaa4:true,compute:true,max_texture_dimension_2d:4096,max_compute_invocations:256,max_compute_size_x:256,max_compute_size_y:256,max_compute_groups:65535};
    let mut v=request();let r:Request=serde_json::from_value(v.clone()).unwrap();let s=r.resolve(&f).unwrap();assert!(s.reflections&&s.bloom);assert_eq!(s.version,"rendering-feature-selection/2");
    let mut low=f.clone();low.max_texture_dimension_2d=2048;v["fallback"]=json!("base");let r:Request=serde_json::from_value(v.clone()).unwrap();assert_eq!(r.resolve(&low).unwrap_err(),"RENDER_FEATURE_ENHANCED_REQUIRED");
    for effect in ["reflections","bloom"] {v["postProcessing"][effect]["mode"]=json!("optional");}
    let r:Request=serde_json::from_value(v.clone()).unwrap();let selected=r.resolve(&low).unwrap();assert!(!selected.reflections&&!selected.bloom);assert_eq!(selected.reasons,vec!["ENHANCED_VIEW_EXTENT_UNSUPPORTED","SCREEN_REFLECTIONS_DISABLED","HDR_BLOOM_DISABLED"]);
    v["tier"]=json!("mobile2d");assert!(serde_json::from_value::<Request>(v).is_err());
}

#[test]
fn legacy_selection_wire_shape_remains_unchanged() {
    let r:Request=serde_json::from_value(json!({"version":"rendering-features/1","tier":"enhanced","fallback":"reject","effects":{"automaticExposure":"off","spatialLighting":"off"}})).unwrap();
    let s=serde_json::to_value(r.resolve(&super::tests::facts()).unwrap()).unwrap();
    let mut keys=s.as_object().unwrap().keys().map(String::as_str).collect::<Vec<_>>();keys.sort();
    assert_eq!(keys,vec!["actual","automaticExposure","facts","maxEdge","maxPixels","reasons","requested","spatialLighting","version"]);
    assert_eq!(s["version"],"rendering-feature-selection/1");
    assert!(s["requested"].get("postProcessing").is_none());
}
