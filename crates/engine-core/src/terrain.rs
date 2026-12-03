//! Bounded authoritative height surface shared by collision and visual preparation.
//! No solver, world, filesystem, clock, or GPU ownership.
use serde::{Deserialize, Serialize};

pub const TYPE: &str = "terrain:surface";
pub const INVALID: &str = "TERRAIN_SURFACE_INVALID";
pub const MAX_SURFACES: usize = 16;
pub const MAX_CELLS: usize = 16_384;

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct Surface {
    pub version: String,
    pub revision: u64,
    pub width: f32,
    pub depth: f32,
    pub columns: usize,
    pub rows: usize,
    pub h00: f32,
    pub h10: f32,
    pub h01: f32,
    pub h11: f32,
    pub uv_scale: f32,
    /// Bounded JSON rows [local x, local z, radius x, radius z, depth, rim height].
    /// Rows are values, not externally addressable geometry/solver handles.
    pub depressions: String,
}
#[derive(Clone, Debug)]
pub struct Prepared {
    pub source: Surface,
    pub depressions: Vec<[f32; 6]>,
}
#[derive(Clone, Debug)]
pub struct Geometry {
    pub vertices: Vec<[f32; 3]>,
    pub triangles: Vec<[u32; 3]>,
}
impl Surface {
    pub fn parse(value: &serde_json::Value) -> Result<Prepared, &'static str> {
        let source: Self = serde_json::from_value(value.clone()).map_err(|_| INVALID)?;
        source.prepare()
    }
    pub fn prepare(self) -> Result<Prepared, &'static str> {
        let finite = |v: f32, min: f32, max: f32| v.is_finite() && (min..=max).contains(&v);
        if self.version != "native-terrain/1" || self.revision > 9_007_199_254_740_991
            || !finite(self.width, 1., 512.) || !finite(self.depth, 1., 512.)
            || !(2..=128).contains(&self.columns) || !(2..=128).contains(&self.rows)
            || self.columns * self.rows > MAX_CELLS
            || [self.h00,self.h10,self.h01,self.h11].iter().any(|v| !finite(*v,-100.,100.))
            || !finite(self.uv_scale,0.1,100.) || self.depressions.len() > 8192 {
            return Err(INVALID);
        }
        let depressions: Vec<[f32;6]> = serde_json::from_str(&self.depressions).map_err(|_| INVALID)?;
        if depressions.len() > 16 || depressions.iter().any(|p|
            !finite(p[0],-1024.,1024.) || !finite(p[1],-1024.,1024.)
            || !finite(p[2],1.,32.) || !finite(p[3],1.,32.)
            || !finite(p[4],0.,8.) || !finite(p[5],0.,2.)) { return Err(INVALID); }
        Ok(Prepared { source:self, depressions })
    }
    pub fn same_base(&self, other:&Self) -> bool {
        self.version==other.version && self.width==other.width && self.depth==other.depth
            && self.columns==other.columns && self.rows==other.rows
            && self.h00==other.h00 && self.h10==other.h10 && self.h01==other.h01
            && self.h11==other.h11 && self.uv_scale==other.uv_scale
    }
    pub fn validate_next(&self, next:&Self) -> Result<bool,&'static str> {
        if self==next { return Ok(false); }
        if !self.same_base(next) { return Err("TERRAIN_BASE_IMMUTABLE"); }
        if next.revision != self.revision.checked_add(1).ok_or("TERRAIN_REVISION_EXHAUSTED")? {
            return Err("TERRAIN_REVISION_CONFLICT");
        }
        Ok(true)
    }
}
impl Prepared {
    pub fn contains(&self, x:f32,z:f32)->bool {
        x.abs() <= self.source.width*0.5+0.0001 && z.abs()<=self.source.depth*0.5+0.0001
    }
    pub fn base_height(&self,x:f32,z:f32)->f32 {
        let s=&self.source;
        let u=(x/s.width+0.5).clamp(0.,1.);
        let v=(z/s.depth+0.5).clamp(0.,1.);
        (s.h00*(1.-u)+s.h10*u)*(1.-v)+(s.h01*(1.-u)+s.h11*u)*v
    }
    pub fn height(&self,x:f32,z:f32)->f32 {
        let base=self.base_height(x,z);
        let mut cut=0f32;
        let mut rim=0f32;
        for p in &self.depressions {
            let r=(((x-p[0])/p[2]).powi(2)+((z-p[1])/p[3]).powi(2)).sqrt();
            // Smooth zero derivative at the bottom and original surface boundary.
            if r<1. { cut=cut.min(-p[4]*(1.-r*r).powi(2)); }
            if (0.72..1.35).contains(&r) {
                let t=((r-0.72)/0.63*std::f32::consts::PI).sin();
                rim=rim.max(p[5]*t*t);
            }
        }
        base+cut+rim
    }
    /// Same diagonal and vertex samples as collision/render geometry.
    pub fn sampled_height(&self,x:f32,z:f32)->f32 {
        let s=&self.source;
        let gx=((x/s.width+0.5)*s.columns as f32).clamp(0.,s.columns as f32);
        let gz=((z/s.depth+0.5)*s.rows as f32).clamp(0.,s.rows as f32);
        let i=(gx.floor() as usize).min(s.columns-1);
        let j=(gz.floor() as usize).min(s.rows-1);
        let u=gx-i as f32; let v=gz-j as f32;
        let at=|i:usize,j:usize|self.height((i as f32/s.columns as f32-0.5)*s.width,(j as f32/s.rows as f32-0.5)*s.depth);
        let a=at(i,j);let b=at(i+1,j);let c=at(i,j+1);let d=at(i+1,j+1);
        if u+v<=1. {a+(b-a)*u+(c-a)*v} else {d+(c-d)*(1.-u)+(b-d)*(1.-v)}
    }
    pub fn geometry(&self)->Geometry {
        let s=&self.source;
        let mut vertices=Vec::with_capacity((s.columns+1)*(s.rows+1));
        for j in 0..=s.rows { for i in 0..=s.columns {
            let x=(i as f32/s.columns as f32-0.5)*s.width;
            let z=(j as f32/s.rows as f32-0.5)*s.depth;
            vertices.push([x,self.height(x,z),z]);
        }}
        let mut triangles=Vec::with_capacity(s.columns*s.rows*2);
        for j in 0..s.rows {for i in 0..s.columns {
            let a=(j*(s.columns+1)+i) as u32;let b=a+1;let c=a+(s.columns+1) as u32;let d=c+1;
            triangles.extend([[a,c,b],[b,c,d]]);
        }}
        Geometry {vertices,triangles}
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    pub fn fixture()->Surface {Surface {version:"native-terrain/1".into(),revision:0,width:20.,depth:20.,columns:20,rows:20,h00:0.,h10:0.,h01:0.,h11:0.,uv_scale:4.,depressions:"[]".into()}}
    #[test]
    fn bounded_surface_has_real_depth_and_consistent_triangles() {
        let mut source=fixture();source.depressions="[[0,0,5,4,2,0.5]]".into();
        let p=source.prepare().unwrap();let g=p.geometry();
        assert_eq!(p.height(0.,0.),-2.);assert_eq!(p.sampled_height(0.,0.),-2.);
        assert!(p.height(5.,0.)>0.);assert_eq!(p.height(9.,9.),0.);
        for t in &g.triangles { for index in t {
            let v=g.vertices[*index as usize];assert!((p.sampled_height(v[0],v[2])-v[1]).abs()<0.00001);
        }}
    }
    #[test]
    fn revision_base_and_budget_cannot_be_bypassed() {
        let old=fixture();let mut new=old.clone();new.depressions="[[0,0,4,4,1,0.2]]".into();
        assert_eq!(old.validate_next(&new),Err("TERRAIN_REVISION_CONFLICT"));
        new.revision=1;assert_eq!(old.validate_next(&new),Ok(true));
        new.width=21.;assert_eq!(old.validate_next(&new),Err("TERRAIN_BASE_IMMUTABLE"));
        new=old.clone();new.rows=129;assert_eq!(new.prepare().unwrap_err(),INVALID);
        new=old;new.depressions=serde_json::to_string(&vec![[0.,0.,2.,2.,1.,0.];17]).unwrap();
        assert_eq!(new.prepare().unwrap_err(),INVALID);
    }
}
