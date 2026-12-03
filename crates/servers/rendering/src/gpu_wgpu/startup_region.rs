// Cold presentation admission. The ordinary renderer still owns mesh reads,
// texture uploads, animated actor admission, visibility and surface presentation.
use super::drawing::Scene3DUniform;
use crate::visual::draw::RenderItem;
use glam::{Mat4, Vec3};
use serde::Deserialize;
use std::collections::BTreeMap;
use std::sync::{Arc, Weak};
use crate::visual::draw::{DrawInput, InputIdentity, ResidentDraws};
use super::mobile_residency::{Model, View, horizon_sector, world_bounds};

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct Residency {
    version: String,
    models: BTreeMap<String, Model>,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields, rename_all="camelCase")]
struct Index {
    version: String,
    radius_meters: f32,
    bounds: BTreeMap<String, [[f32;3];2]>,
}

#[derive(Debug, Default)]
pub(crate) struct Region {
    index: Option<Index>,
    local: Vec<bool>,
    pub(super) counts: Option<(usize,usize,usize)>,
    delivered: bool,
    relocating: bool,
    last_eye: Option<Vec3>,
    reported: Option<(usize,usize)>,
    streaming: Option<Residency>,
    source: Option<Weak<InputIdentity>>,
    view: Option<View>,
    slots: Arc<[usize]>,
}


impl Region {
    pub fn working_set(&mut self, input: DrawInput<'_>, scene: Scene3DUniform, shadow: Option<Mat4>, rays: bool) -> Result<Option<Arc<ResidentDraws>>, String> {
        let (Some(index), Some(streaming)) = (&self.index, &self.streaming) else {return Ok(None)};
        let eye = Vec3::from_slice(&scene.camera_position);
        let view = View { camera:eye, projection:Mat4::from_cols_array_2d(&scene.view_projection), shadow, rays, radius:index.radius_meters };
        let source = input.identity();
        let same = source.as_ref().zip(self.source.as_ref()).is_some_and(|(a,b)|a.ptr_eq(b));
        if same && self.view == Some(view) {return Ok(input.subset(&self.slots));}
        let items = input.items();
        let mut slots = Vec::with_capacity(self.slots.len());
        for (i, item) in items.iter().enumerate() {
            if let RenderItem::Mesh3D(mesh) | RenderItem::MeshResource(mesh) = item
                && mesh.animation.is_none() && mesh.terrain.is_none() && mesh.sprite_surface.is_none()
                && let Some(path) = &mesh.project_path
                && let (Some(bounds), Some(limits)) = (index.bounds.get(path), streaming.models.get(path))
            {
                let limits = if mesh.material.is_some() && !limits.projected {
                    &super::mobile_residency::MATERIAL_OVERRIDE
                } else if mesh.material.is_some() {
                    slots.push(i);
                    continue;
                } else {
                    limits
                };
                if !view.needs(limits, *bounds, Mat4::from_cols_array_2d(&mesh.gpu.model), matches!(item,RenderItem::MeshResource(_)))? {continue;}
            }
            slots.push(i);
        }
        if self.slots.as_ref() != slots.as_slice() {
            self.slots = slots.into();
        }
        self.source = source;
        self.view = Some(view);
        Ok(input.subset(&self.slots))
    }
    pub fn streaming(&self) -> bool {self.streaming.is_some()}
    pub fn plan(&mut self, items:&[RenderItem], scene:Scene3DUniform) -> Result<(),String> {
        if !self.delivered && !ai_game_platform_drivers::mobile::android::startup_blocked() {return Ok(())}
        if self.delivered && self.streaming.is_none() {return Ok(())}
        if self.index.is_none() {
            let path=ai_game_platform_drivers::mobile::roots().map_err(|e|e.to_string())?.content.join("startup-region.json");
            let index:Index=serde_json::from_slice(&std::fs::read(&path).map_err(|e|e.to_string())?).map_err(|e|e.to_string())?;
            if index.version!="mobile-startup-region/1" || !(index.radius_meters>0. && index.radius_meters<=10000.) {return Err("MOBILE_STARTUP_INDEX".into())}
            match std::fs::read(path.with_file_name("mesh-residency.json")) {
                Ok(bytes) => {
                    let limits:Residency=serde_json::from_slice(&bytes).map_err(|e|e.to_string())?;
                    if limits.version!="mobile-mesh-residency/1" || !limits.models.keys().eq(index.bounds.keys()) ||
                        limits.models.values().any(|m|m.far.is_some_and(|d|!d.is_finite() || d<=0.)) {return Err("MOBILE_RESIDENCY_INDEX".into());}
                    self.streaming=Some(limits);
                }
                Err(e) if e.kind()==std::io::ErrorKind::NotFound=>{}
                Err(e)=>return Err(e.to_string()),
            }
            self.index=Some(index);
        }
        let index=self.index.as_ref().unwrap();
        let eye=Vec3::from_slice(&scene.camera_position);
        let moved = self.last_eye.replace(eye).is_some_and(|prev| prev.distance_squared(eye) > index.radius_meters.powi(2));
        if self.delivered && moved {self.relocating=true;}
        if self.delivered && !self.relocating {return Ok(())}
        let vp=Mat4::from_cols_array_2d(&scene.view_projection);
        self.local.clear();
        self.counts=None;
        for item in items {
            let local=match item {
                RenderItem::MeshResource(_)=>false,
                RenderItem::Mesh3D(mesh)=>{
                    let model=Mat4::from_cols_array_2d(&mesh.gpu.model);
                    let bounds=mesh.project_path.as_ref().and_then(|p|index.bounds.get(p)).copied().unwrap_or([[-0.5;3],[0.5;3]]);
                    let path = mesh.project_path.as_ref();
                    let limits = path.and_then(|p|self.streaming.as_ref()?.models.get(p));
                    let caster = mesh.material.is_some() || limits.is_none_or(|m|m.shadow);
                    let (center,extent) = world_bounds(bounds,model);
                    let distance = ((center-eye).abs()-extent).max(Vec3::ZERO).length();
                    distance <= index.radius_meters || limits.is_some_and(|m|horizon_sector(m,extent,distance)) ||
                        if self.relocating {
                            match self.view.and_then(|v|v.shadow) {
                                Some(sun) if caster => crate::visibility::visible(bounds,sun*model,0.)?,
                                _ => false,
                            }
                        } else { crate::visibility::visible(bounds,vp*model,0.)? }
                }
                _=>true,
            };
            self.local.push(local);
        }
        Ok(())
    }
    pub fn postponed(&self,slot:usize)->bool {self.local.get(slot)==Some(&false)}
    pub fn prepared(&mut self, items:&[RenderItem], deferred:&std::collections::BTreeSet<usize>, actors:&std::collections::BTreeSet<String>, actor:impl Fn(&RenderItem)->Option<String>) {
        if self.local.is_empty() && !self.relocating {return}
        let mut required=0;
        let mut missing=0;
        let mut distant=0;
        let mut local_mesh=false;
        for (i,item) in items.iter().enumerate() {
            if self.local[i] {
                local_mesh|=matches!(item,RenderItem::Mesh3D(_));
                required+=1;
                if deferred.contains(&i) || actor(item).is_some_and(|a|actors.contains(&a)) {missing+=1}
            } else if deferred.contains(&i) {distant+=1}
        }
        if local_mesh || self.relocating {self.counts=Some((required-missing,required,distant))}
    }
    pub fn waiting_at_destination(&mut self) -> Result<bool,String> {
        if !self.relocating { return Ok(false); }
        if let Some((ready,total,_))=self.counts && ready<total {
            if self.reported != Some((ready,total)) {
                ai_game_platform_drivers::mobile::android::destination_frame(ready,total,false)?;
                self.reported=Some((ready,total));
            }
            return Ok(true);
        }
        Ok(false)
    }
    pub fn presented(&mut self)->Result<(),String>{
        if let Some((ready,total,far))=self.counts.take() {
            if self.relocating {
                if self.reported.take().is_some() {
                    ai_game_platform_drivers::mobile::android::destination_frame(ready,total,true)?;
                }
            } else { ai_game_platform_drivers::mobile::android::startup_frame(ready,total,far)?; }
            if ready==total {
                self.delivered=true;
                self.relocating=false;
                if self.streaming.is_none() {self.index=None;}
                self.local=Vec::new();
            }
        }
        Ok(())
    }
}
