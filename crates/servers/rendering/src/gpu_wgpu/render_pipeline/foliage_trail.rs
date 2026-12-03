use crate::visual::draw::RenderItem;
use glam::{Vec3, Vec3Swizzles};
use crate::gpu_wgpu::mesh_resources::MeshBindings;

// A small transient trace for contact-enabled meadow materials. Each pair
// represents the left and right influence at one time in world metres.
pub(super) type Rows = [[f32; 4]; 18];
#[derive(Debug, Default)]
pub(super) struct Trail {
    source: Option<(usize,String)>,
    previous: Option<(Vec3,f32)>,
    clock: Option<(f32,f32)>,
    anchors: Vec<([f32;4], f32)>,
    tip: Option<([f32;4], f32)>,
}
impl Trail {
    pub fn sample(&mut self, items:&[RenderItem], meshes:&MeshBindings, eye:[f32;4], time:f32) -> Rows {
        fn actor(item:&RenderItem) -> Option<(&str,Vec3)> { match item {
            RenderItem::Mesh3D(m) if m.animation.is_some() => m.semantic_id.as_ref().map(|id| (id.as_str(),Vec3::from_slice(&m.gpu.model[3]))),
            _ => None,
        } }
        let cached = self.source.as_ref().and_then(|(i,id)| items.get(*i).and_then(&actor).filter(|(key,_)| key==id).map(|(_,p)| (*i,p)));
        let sample = cached.or_else(|| {
            let (i,(id,p))=items.iter().enumerate().filter_map(|(i,item)|actor(item).map(|v|(i,v)))
                .min_by(|a,b|a.1.1.distance_squared(Vec3::from_slice(&eye)).total_cmp(&b.1.1.distance_squared(Vec3::from_slice(&eye))))?;
            if self.source.as_ref().is_none_or(|(_,old)|old!=id) { self.previous=None;self.tip=None;self.anchors.clear(); }
            self.source=Some((i,id.to_owned())); Some((i,p))
        });
        let mut rows=[[0.;4];18];
        let phase=match self.clock {
            Some((previous,phase)) if time>=previous=> phase+(time-previous).min(0.09),
            _=>time,
        };
        self.clock=Some((time,phase)); rows[17][0]=phase;
        let Some((i,p))=sample else {self.previous=None;self.tip=None;self.anchors.clear();self.source=None;return rows};
        let RenderItem::Mesh3D(actor)=&items[i] else {return rows};
        let Some(skin)=meshes.get(&actor.cache_key).and_then(|m|m.parts.iter().find_map(|s|s.mobile_skin.as_ref())) else {return rows};
        let transform=glam::Mat4::from_cols_array_2d(&actor.gpu.model);
        let [left,right]=skin.soles().map(|v|transform.transform_point3(v));
        if let Some((old,t))=self.previous {
            let delta=p.xz()-old.xz(); let d=delta.length();
            if time<t || time-t>1. || d>2. || (p.y-old.y).abs()>1. {
                self.tip=None; self.anchors.clear();
            } else if time>t && d>0.0001 {
                let feet=[left.x,left.z,right.x,right.z];
                if let Some(last)=self.tip && self.anchors.last().is_none_or(|v|last.1-v.1>=0.105) {
                    if self.anchors.len()==7 {self.anchors.remove(0);}
                    self.anchors.push(last);
                }
                self.tip=Some((feet,time));
            }
        }
        self.previous=Some((p,time));
        let mut count=0;
        for &(feet,stamp) in self.anchors.iter().chain(self.tip.iter()).filter(|v|time-v.1<1.) {
            rows[1+count]=feet; rows[9+count][0]=(time-stamp).max(0.);count+=1;
        }
        rows[0]=[p.x,p.y,p.z,count as f32]; rows
    }
}
