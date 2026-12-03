//! Cold semantic feature selection; no World, device handles or quality heuristics.
use ai_game_platform_api::graphics::Facts;
use serde::{Deserialize, Serialize};
#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Tier { Base, Enhanced, Mobile2d, Mobile3d }
#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Fallback { Reject, Base }
#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Mode { Off, Optional, Required }
#[derive(Clone, Debug, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Effects { pub automatic_exposure: Mode, pub spatial_lighting: Mode }
#[derive(Clone, Debug, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Reflections { pub mode: Mode, pub steps: u32, pub distance_milli: u32, pub thickness_milli: u32, pub strength_permille: u32 }
#[derive(Clone, Debug, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Bloom { pub mode: Mode, pub radius: u32, pub threshold_milli: u32, pub strength_permille: u32 }
#[derive(Clone, Debug, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PostProcessing { pub reflections: Reflections, pub bloom: Bloom }
impl PostProcessing {
    fn validate(&self) -> Result<(), String> {
        let r=&self.reflections; let b=&self.bloom;
        if !(8..=64).contains(&r.steps) || !(100..=100000).contains(&r.distance_milli)
            || !(1..=1000).contains(&r.thickness_milli) || r.strength_permille>1000
            || !(1..=8).contains(&b.radius) || b.threshold_milli>16000 || b.strength_permille>2000 {
            return Err("RENDER_POST_PARAMETERS".into());
        }
        Ok(())
    }
}
#[derive(Clone, Debug, PartialEq, Eq, Deserialize, Serialize)]
#[serde(try_from = "Wire", into = "Wire")]
pub struct Request { pub tier: Tier, pub fallback: Fallback, pub effects: Effects, pub post_processing: Option<PostProcessing>, pub mobile_skins: bool, pub mobile_static_lod: bool, pub mobile_climate: bool, pub mobile_static_shadows: bool, pub animated_shadows: bool, pub ray_queries: bool, pub mobile_environment: bool }
#[derive(Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Wire { version: String, tier: Tier, fallback: Fallback, effects: Effects,
    #[serde(default, skip_serializing_if="Option::is_none", deserialize_with="environment_present")]
    environment_reflection: Option<String>,
    #[serde(default, skip_serializing_if="Option::is_none", deserialize_with="post_present")]
    post_processing: Option<PostProcessing>,
    #[serde(default,skip_serializing_if="Option::is_none",deserialize_with="animated_present")]
    animated_shadows: Option<bool> }
fn animated_present<'de,D:serde::Deserializer<'de>>(d:D)->Result<Option<bool>,D::Error>{bool::deserialize(d).map(Some)}
fn environment_present<'de,D:serde::Deserializer<'de>>(d:D)->Result<Option<String>,D::Error>{String::deserialize(d).map(Some)}
#[cfg(test)]
#[test]
fn mobile_environment_requires_the_explicit_image_contract() {
    let mut wire=serde_json::json!({"version":"rendering-mobile3d/6","tier":"mobile3d","fallback":"reject","effects":{"automaticExposure":"off","spatialLighting":"off"}});
    let old:Request=serde_json::from_value(wire.clone()).unwrap();
    assert!(old.admit_components(["render:environment"].into_iter()).is_err());
    wire["environmentReflection"]="mobile-environment/1".into();
    let request:Request=serde_json::from_value(wire.clone()).unwrap();
    request.admit_components(["render:environment","render:animation"].into_iter()).unwrap();
    assert_eq!(serde_json::to_value(&request).unwrap(),wire);
    wire["version"]="rendering-mobile3d/2".into();
    assert!(serde_json::from_value::<Request>(wire.clone()).is_err());
    wire["version"]="rendering-mobile3d/6".into();
    wire["environmentReflection"]=serde_json::Value::Null;
    assert!(serde_json::from_value::<Request>(wire).is_err());
}
fn post_present<'de,D:serde::Deserializer<'de>>(d:D)->Result<Option<PostProcessing>,D::Error> {PostProcessing::deserialize(d).map(Some)}
impl Tier {
    fn basic_version(self) -> &'static str {
        match self {
            Tier::Mobile2d => "rendering-mobile2d/1",
            Tier::Mobile3d => "rendering-mobile3d/1",
            Tier::Base | Tier::Enhanced => "rendering-features/1",
        }
    }
    fn mobile_policy(self) -> Option<&'static str> {
        match self {
            Tier::Mobile2d => Some("RENDER_MOBILE2D_POLICY"),
            Tier::Mobile3d => Some("RENDER_MOBILE3D_POLICY"),
            _ => None,
        }
    }
}
impl TryFrom<Wire> for Request {
    type Error = String;
    fn try_from(w: Wire) -> Result<Self,String> {
        let ray_queries = w.tier == Tier::Mobile3d && w.version == "rendering-mobile3d/6";
        let mobile_static_shadows = ray_queries || w.tier == Tier::Mobile3d && w.version == "rendering-mobile3d/5";
        let mobile_environment = w.environment_reflection.is_some();
        if mobile_environment && (!mobile_static_shadows || w.environment_reflection.as_deref()!=Some("mobile-environment/1")) {
            return Err("RENDER_FEATURE_ENVIRONMENT_VERSION".into());
        }
        let animated_shadows=w.animated_shadows==Some(true);
        if w.animated_shadows.is_some() && !(animated_shadows && mobile_static_shadows) {return Err("RENDER_FEATURE_VERSION".into());}
        let mobile_climate = mobile_static_shadows || (w.tier == Tier::Mobile3d && w.version == "rendering-mobile3d/4");
        let mobile_static_lod = mobile_climate || (w.tier == Tier::Mobile3d && w.version == "rendering-mobile3d/3");
        let mobile_skins = mobile_static_lod || (w.tier == Tier::Mobile3d && w.version == "rendering-mobile3d/2");
        if w.post_processing.is_some() {
            if w.version!="rendering-features/2" || w.tier==Tier::Mobile2d || w.tier==Tier::Mobile3d {return Err("RENDER_FEATURE_VERSION".into());}
        } else {
            if w.version != w.tier.basic_version() && !mobile_skins { return Err("RENDER_FEATURE_VERSION".into()); }
        }
        let r=Self { tier:w.tier, fallback:w.fallback, effects:w.effects, post_processing:w.post_processing, mobile_skins, mobile_static_lod, mobile_climate, mobile_static_shadows, animated_shadows, ray_queries, mobile_environment }; r.validate()?; Ok(r)
    }
}
impl From<Request> for Wire { fn from(r:Request)->Self { Self {version:if r.ray_queries {"rendering-mobile3d/6"}else if r.mobile_static_shadows {"rendering-mobile3d/5"}else if r.mobile_climate {"rendering-mobile3d/4"}else if r.mobile_static_lod {"rendering-mobile3d/3"}else if r.mobile_skins {"rendering-mobile3d/2"}else if r.post_processing.is_some(){"rendering-features/2"}else{r.tier.basic_version()}.into(),tier:r.tier,fallback:r.fallback,effects:r.effects,post_processing:r.post_processing,environment_reflection:r.mobile_environment.then(||"mobile-environment/1".to_owned()),animated_shadows:r.animated_shadows.then_some(true)} } }
#[derive(Clone, Debug)]
pub struct Selection {
    pub version: &'static str, pub requested: Request, pub actual: Tier,
    pub max_edge: u32, pub max_pixels: u64, pub automatic_exposure: bool,
    pub spatial_lighting: bool, pub reasons: Vec<&'static str>, pub facts: Facts,
    pub reflections: bool, pub bloom: bool, pub ray_queries_active: bool,
}
impl Serialize for Selection {
    fn serialize<S:serde::Serializer>(&self,serializer:S)->Result<S::Ok,S::Error> {
        use serde::ser::SerializeStruct;
        let advanced=self.requested.post_processing.is_some();
        let mut s=serializer.serialize_struct("Selection",if advanced {11}else{9})?;
        s.serialize_field("version",self.version)?;s.serialize_field("requested",&self.requested)?;
        s.serialize_field("actual",&self.actual)?;s.serialize_field("maxEdge",&self.max_edge)?;
        s.serialize_field("maxPixels",&self.max_pixels)?;s.serialize_field("automaticExposure",&self.automatic_exposure)?;
        s.serialize_field("spatialLighting",&self.spatial_lighting)?;s.serialize_field("reasons",&self.reasons)?;
        s.serialize_field("facts",&self.facts)?;
        if advanced {s.serialize_field("reflections",&self.reflections)?;s.serialize_field("bloom",&self.bloom)?;}
        if self.requested.ray_queries {s.serialize_field("hardwareRayQueries",&self.ray_queries_active)?;}
        s.end()
    }
}
pub(crate) fn legacy(f:&Facts)->Result<(),String> {
    if !f.cube_arrays { return Err("RENDER_CUBE_ARRAY_UNSUPPORTED".into()); }
    if !(f.hdr_render && f.hdr_sample && f.hdr_storage && f.hdr_msaa4 && f.hdr_resolve && f.hdr_filter && f.hdr_blend) {
        return Err("RENDER_HDR_FORMAT_UNSUPPORTED".into());
    }
    Ok(())
}
impl Request {
    /// Fit an application's initial default window, never an already running viewport.
    pub(crate) fn initial_viewport(&self, requested: [u32; 2]) -> Result<[u32; 2], String> {
        self.validate()?;
        let [width, height] = requested;
        if width == 0 || height == 0 { return Err("RENDER_FEATURE_VIEWPORT_BUDGET".into()); }
        let tier = if self.fallback == Fallback::Base && !self.required() { Tier::Base } else { self.tier };
        let (edge, pixels) = extent_budget(tier);
        if width <= edge && height <= edge && u64::from(width) * u64::from(height) <= pixels { return Ok(requested); }
        let ratio = (f64::from(edge) / f64::from(width))
            .min(f64::from(edge) / f64::from(height))
            .min((pixels as f64 / (f64::from(width) * f64::from(height))).sqrt());
        let mut size = [(f64::from(width) * ratio).floor().max(1.) as u32,
            (f64::from(height) * ratio).floor().max(1.) as u32];
        // Roundoff may not grant even one pixel beyond the unchanged budget.
        while u64::from(size[0]) * u64::from(size[1]) > pixels {
            let axis = usize::from(size[1] > size[0]);
            size[axis] -= 1;
        }
        Ok(size)
    }
    pub fn validate(&self)->Result<(),String> {
        if let Some(p)=&self.post_processing {p.validate()?;}
        if let Some(error) = self.tier.mobile_policy() {
            if self.fallback != Fallback::Reject || self.effects.automatic_exposure != Mode::Off
                || self.effects.spatial_lighting != Mode::Off || self.post_processing.is_some() { return Err(error.into()); }
        }
        if self.tier==Tier::Base && (self.fallback!=Fallback::Reject || self.required()) {return Err("RENDER_FEATURE_BASE_POLICY".into());}
        Ok(())
    }
    fn required(&self)->bool {self.effects.automatic_exposure==Mode::Required || self.effects.spatial_lighting==Mode::Required || self.post_processing.as_ref().is_some_and(|p|p.reflections.mode==Mode::Required || p.bloom.mode==Mode::Required)}
    pub fn resolve(&self,f:&Facts)->Result<Selection,String> {
        self.validate()?;
        if self.tier.mobile_policy().is_some() {
            if (self.mobile_static_shadows && !f.depth_sample) || !f.depth_render || !f.depth_msaa4 || f.max_texture_dimension_2d<4096 {
                return Err(if self.tier==Tier::Mobile2d {"RENDER_MOBILE2D_DEVICE_UNSUPPORTED"} else {"RENDER_MOBILE3D_DEVICE_UNSUPPORTED"}.into());
            }
            let (max_edge,max_pixels)=extent_budget(self.tier);
            return Ok(Selection {version:"rendering-feature-selection/1",requested:self.clone(),actual:self.tier,max_edge,max_pixels,automatic_exposure:false,spatial_lighting:false,reasons:vec![],facts:f.clone(),reflections:false,bloom:false,ray_queries_active:false});
        }
        legacy(f)?;
        if !f.compute || !f.depth_render || !f.depth_sample || !f.depth_msaa4 || f.max_compute_invocations<64 || f.max_compute_size_x<64 || f.max_compute_size_y<8 || f.max_compute_groups<512 || f.max_texture_dimension_2d<2048 {
            return Err("RENDER_FEATURE_BASE_UNSUPPORTED".into());
        }
        let mut reasons=Vec::new();
        let actual=if self.tier==Tier::Enhanced && f.max_texture_dimension_2d<4096 {
            if self.fallback!=Fallback::Base || self.required() {return Err("RENDER_FEATURE_ENHANCED_REQUIRED".into());}
            reasons.push("ENHANCED_VIEW_EXTENT_UNSUPPORTED");Tier::Base
        } else {self.tier};
        let enhanced=actual==Tier::Enhanced;
        if !enhanced && self.effects.automatic_exposure==Mode::Optional {reasons.push("AUTOMATIC_EXPOSURE_TO_ZERO_EV");}
        if !enhanced && self.effects.spatial_lighting==Mode::Optional {reasons.push("SPATIAL_LIGHTING_DISABLED");}
        let (max_edge, max_pixels) = extent_budget(actual);
        let reflections=enhanced && self.post_processing.as_ref().is_some_and(|p|p.reflections.mode!=Mode::Off);
        let bloom=enhanced && self.post_processing.as_ref().is_some_and(|p|p.bloom.mode!=Mode::Off);
        if !enhanced {if let Some(p)=&self.post_processing {
            if p.reflections.mode==Mode::Optional {reasons.push("SCREEN_REFLECTIONS_DISABLED");}
            if p.bloom.mode==Mode::Optional {reasons.push("HDR_BLOOM_DISABLED");}
        }}
        Ok(Selection {version:if self.post_processing.is_some(){"rendering-feature-selection/2"}else{"rendering-feature-selection/1"},requested:self.clone(),actual,max_edge,max_pixels,automatic_exposure:enhanced && self.effects.automatic_exposure!=Mode::Off,spatial_lighting:enhanced && self.effects.spatial_lighting!=Mode::Off,reasons,facts:f.clone(),reflections,bloom,ray_queries_active:false})
    }
    pub fn admit_components<'a>(&self,types:impl Iterator<Item=&'a str>)->Result<(),String> {
        self.validate()?;
        for t in types {
            if self.tier==Tier::Mobile2d && t.starts_with("render:") && !matches!(t,"render:camera2d"|"render:sprite2d"|"render:shape2d") {return Err(format!("RENDER_MOBILE2D_COMPONENT_UNSUPPORTED:{t}"));}
            if self.tier == Tier::Mobile3d && t.starts_with("render:") && !(self.mobile_environment && t == "render:environment") && !(self.mobile_climate && matches!(t,"render:day-night"|"render:weather")) && !(self.mobile_static_lod && t == "render:mesh-lod") && !(self.mobile_skins && t == "render:animation") && !matches!(t,
                "render:camera3d" | "render:mesh3d" | "render:material" | "render:directional-light") {
                return Err(format!("RENDER_MOBILE3D_COMPONENT_UNSUPPORTED:{t}"));
            }
            if (matches!(t,"render:camera-exposure"|"render:exposure-zone") && self.effects.automatic_exposure==Mode::Off) || (t=="render:spatial-lighting" && self.effects.spatial_lighting==Mode::Off) {return Err("RENDER_FEATURE_EFFECT_NOT_DECLARED".into());}
        }
        Ok(())
    }
}
fn extent_budget(tier: Tier) -> (u32, u64) {
    match tier { Tier::Base => (2048, 2097152), Tier::Enhanced | Tier::Mobile2d | Tier::Mobile3d => (4096, 8388608) }
}
impl Selection {
    pub fn viewport(&self,width:u32,height:u32)->Result<(),String> {
        if width==0 || height==0 || width>self.max_edge || height>self.max_edge || u64::from(width)*u64::from(height)>self.max_pixels {return Err("RENDER_FEATURE_VIEWPORT_BUDGET".into());} Ok(())
    }
    pub(crate) fn exposure(&self,present:bool)->Result<bool,String> { effect(self.requested.effects.automatic_exposure,self.automatic_exposure,present) }
    pub(crate) fn spatial(&self,present:bool)->Result<bool,String> { effect(self.requested.effects.spatial_lighting,self.spatial_lighting,present) }
}
fn effect(mode:Mode,selected:bool,present:bool)->Result<bool,String> {
    if present && mode==Mode::Off {return Err("RENDER_FEATURE_EFFECT_NOT_DECLARED".into());} Ok(present && selected)
}
#[test]
fn water_ray_queries_are_optional_and_preserve_the_older_profile() {
    for (version, enabled) in [("rendering-mobile3d/5", false), ("rendering-mobile3d/6", true)] {
        let wire=serde_json::json!({"version":version,"tier":"mobile3d","fallback":"reject",
            "effects":{"automaticExposure":"off","spatialLighting":"off"}});
        let request:Request=serde_json::from_value(wire.clone()).unwrap();
        assert_eq!(request.ray_queries,enabled);
        assert!(request.mobile_static_shadows && request.mobile_climate);
        assert_eq!(serde_json::to_value(&request).unwrap(),wire);
    }
}
#[cfg(test)]
#[path="features_tests.rs"]
mod tests;

#[cfg(test)]
#[path="mobile2d_tests.rs"]
mod mobile2d_tests;

#[cfg(test)]
#[path="post_processing_tests.rs"]
mod post_processing_tests;
