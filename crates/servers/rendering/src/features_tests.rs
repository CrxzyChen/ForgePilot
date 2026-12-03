use super::*;
use serde_json::json;
pub(super) fn facts()->Facts { Facts {backend:"neutral".into(),cube_arrays:true,compute:true,hdr_render:true,hdr_sample:true,hdr_storage:true,hdr_msaa4:true,hdr_resolve:true,hdr_filter:true,hdr_blend:true,depth_render:true,depth_sample:true,depth_msaa4:true,max_texture_dimension_2d:8192,max_compute_invocations:256,max_compute_size_x:256,max_compute_size_y:256,max_compute_groups:65535} }
fn request(tier:&str,fallback:&str,exposure:&str,spatial:&str)->Result<Request,serde_json::Error> {serde_json::from_value(json!({"version":"rendering-features/1","tier":tier,"fallback":fallback,"effects":{"automaticExposure":exposure,"spatialLighting":spatial}}))}
#[test]
fn explicit_feature_versions_and_policies_never_broaden_legacy() {
    for (tier,fallback,e,s) in [("base","base","off","off"),("base","reject","required","off"),("enhanced","reject","ultra","off"),("ultra","reject","off","off")] {assert!(request(tier,fallback,e,s).is_err());}
    let r=request("enhanced","base","optional","optional").unwrap();let v=serde_json::to_value(&r).unwrap();assert_eq!(v["version"],"rendering-features/1");
    for (key,val) in [("version",json!("rendering-features/2")),("unknown",json!(1))] {let mut bad=v.clone();bad[key]=val;assert!(serde_json::from_value::<Request>(bad).is_err());}
    assert!(serde_json::from_value::<Request>(Value::Null).is_err());
}
use serde_json::Value;
#[test]
fn initial_hidpi_window_fits_every_permitted_tier_without_relaxing_resize() {
    for r in [request("base","reject","optional","optional").unwrap(),
        request("enhanced","reject","required","required").unwrap(),
        request("enhanced","base","optional","optional").unwrap()] {
        let full = r.resolve(&facts()).unwrap();
        let mut limited = facts(); limited.max_texture_dimension_2d = 2048;
        for desired in [[1280,720],[1920,1080],[2560,1440],[5120,2880],[1,u32::MAX],[u32::MAX,1],[u32::MAX,u32::MAX]] {
            let size = r.initial_viewport(desired).unwrap();
            assert!(full.viewport(size[0],size[1]).is_ok());
            assert!(size[0] <= desired[0] && size[1] <= desired[1]);
            if let Ok(fallback) = r.resolve(&limited) {assert!(fallback.viewport(size[0],size[1]).is_ok());}
        }
        assert_eq!(r.initial_viewport([1280,720]).unwrap(),[1280,720]);
        assert_eq!(r.initial_viewport([0,720]).unwrap_err(),"RENDER_FEATURE_VIEWPORT_BUDGET");
    }
    let base = request("base","reject","off","off").unwrap();
    assert_eq!(base.resolve(&facts()).unwrap().viewport(2560,1440).unwrap_err(),"RENDER_FEATURE_VIEWPORT_BUDGET");
    let mut server = crate::RenderingServer::default();
    assert_eq!(server.initial_window_extent([2560,1440]).unwrap(),None);
    server.select_features(Some(base.clone())).unwrap();
    assert_eq!(server.initial_window_extent([2560,1440]).unwrap(),Some(base.initial_viewport([2560,1440]).unwrap()));
}
#[test]
fn same_request_selects_backend_or_explicit_fallback_and_rejects_required() {
    let r=request("enhanced","base","optional","optional").unwrap();let mut f=facts();let full=r.resolve(&f).unwrap();assert_eq!(full.actual,Tier::Enhanced);assert!(full.automatic_exposure&&full.spatial_lighting&&full.reasons.is_empty());
    f.max_texture_dimension_2d=2048;let base=r.resolve(&f).unwrap();assert_eq!(base.actual,Tier::Base);assert_eq!(base.reasons,vec!["ENHANCED_VIEW_EXTENT_UNSUPPORTED","AUTOMATIC_EXPOSURE_TO_ZERO_EV","SPATIAL_LIGHTING_DISABLED"]);assert!(!base.exposure(true).unwrap()&&!base.spatial(true).unwrap());
    for r in [request("enhanced","reject","optional","optional").unwrap(),request("enhanced","base","required","optional").unwrap(),request("enhanced","base","optional","required").unwrap()] {assert_eq!(r.resolve(&f).unwrap_err(),"RENDER_FEATURE_ENHANCED_REQUIRED");}
}
#[test]
fn missing_core_features_never_fall_back_to_black_frame() {
    let r=request("enhanced","base","optional","optional").unwrap();
    for i in 0..16 {let mut f=facts();match i {0=>f.cube_arrays=false,1=>f.hdr_render=false,2=>f.hdr_sample=false,3=>f.hdr_storage=false,4=>f.hdr_msaa4=false,5=>f.hdr_resolve=false,6=>f.hdr_filter=false,7=>f.hdr_blend=false,8=>f.compute=false,9=>f.depth_render=false,10=>f.depth_sample=false,11=>f.depth_msaa4=false,12=>f.max_texture_dimension_2d=1024,13=>f.max_compute_invocations=32,14=>f.max_compute_size_x=4,_=>f.max_compute_groups=256};assert!(r.resolve(&f).is_err(),"{i}");}
    let mut f=facts();f.cube_arrays=false;assert_eq!(legacy(&f).unwrap_err(),"RENDER_CUBE_ARRAY_UNSUPPORTED");f.cube_arrays=true;f.hdr_filter=false;assert_eq!(legacy(&f).unwrap_err(),"RENDER_HDR_FORMAT_UNSUPPORTED");
}
#[test]
fn effect_permission_and_view_budgets_do_not_change_quality_or_resolution() {
    let r=request("base","reject","off","optional").unwrap();assert!(r.admit_components(["render:camera-exposure"].into_iter()).is_err());assert!(r.admit_components(["render:spatial-lighting"].into_iter()).is_ok());
    let s=r.resolve(&facts()).unwrap();assert!(s.exposure(true).is_err());assert!(!s.spatial(true).unwrap());assert!(s.viewport(1920,1080).is_ok());assert!(s.viewport(2048,1024).is_ok());
    for (w,h) in [(0,1),(2049,1),(2048,2048),(u32::MAX,u32::MAX)] {assert!(s.viewport(w,h).is_err());}
    let enhanced=request("enhanced","reject","required","required").unwrap().resolve(&facts()).unwrap();assert!(enhanced.viewport(3840,2160).is_ok());assert!(enhanced.viewport(4096,4096).is_err());
    for q in [crate::quality::Tier::Low,crate::quality::Tier::Medium,crate::quality::Tier::High] {assert_eq!(r.resolve(&facts()).unwrap().actual,Tier::Base);assert!(q.shadow_limit()>0);}
}
