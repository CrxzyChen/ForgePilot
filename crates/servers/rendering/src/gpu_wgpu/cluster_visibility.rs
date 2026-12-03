//! Conservative triangle range culling for the mobile colour pass. A range always
//! contains complete source triangles. The shadow and ray passes retain all their casters.
use super::{drawing::Scene3DUniform, ground_visibility::Footprint};
use crate::{draw_types::GpuMesh3D, static_glb::TriangleCluster};
use glam::{Mat4, Vec2, Vec3, Vec4};
use std::ops::Range;

#[derive(Debug)]
pub(super) struct View {
    eye: Vec3,
    planes: [Vec4;6],
    ground: Footprint,
}
impl Default for View {
    fn default() -> Self { Self::from_matrix(Mat4::IDENTITY, Vec3::ZERO) }
}
impl View {
    pub(super) fn new(scene: Scene3DUniform) -> Self {
        Self::from_matrix(Mat4::from_cols_array_2d(&scene.view_projection), Vec3::from_slice(&scene.camera_position))
    }
    pub(super) fn from_matrix(matrix: Mat4, eye: Vec3) -> Self {
        let m=matrix.transpose();
        let [x,y,z,w]=[m.x_axis,m.y_axis,m.z_axis,m.w_axis];
        Self { eye, planes:[w+x,w-x,w+y,w-y,z,w-z], ground:Footprint::new(matrix) }
    }

    // A light-space pass has no camera LOD. Its caller already excludes
    // deformed casters and retains the complete authored shadow silhouette.
    pub(super) fn ranges(&self, clusters:&[TriangleCluster], gpu:GpuMesh3D, height:f32,
        mut draw:impl FnMut(Range<u32>)) -> bool {
        self.classify(clusters,gpu,height,0.,false,|r,_|draw(r))
    }

    pub(super) fn classify(&self, clusters:&[TriangleCluster], gpu:GpuMesh3D, blade_height:f32,
        world_pad:f32, camera_bands:bool, mut draw:impl FnMut(Range<u32>,bool)) -> bool {
        let band=gpu.outline;
        let banded=camera_bands && band[0]<0.;
        let projected=banded && band[1]<0.;
        let wind=gpu.material_factors[0];
        let matrix=Mat4::from_cols_array_2d(&gpu.model);
        let ax=matrix.x_axis.truncate().abs();
        let ay=matrix.y_axis.truncate().abs();
        let az=matrix.z_axis.truncate().abs();
        let height=blade_height*ay.length();
        let mut pad=Vec3::splat(world_pad);
        if wind<0. {
            if !camera_bands || !height.is_finite() {return false;}
            // Bounds on blade-wind.wgsl for all gust phases, legal wind gains
            // and both feet. The horizontal tilt of v1 is below its strength,
            // and of v2/v3 below four times its strength. curve <= height.
            let (horizontal,vertical)=if wind>= -2. {
                let lean=-wind*height*height;
                (lean,0.19*(-wind)*lean)
            } else {
                let contact=wind< -4.;
                let tilt=4.*if contact {-wind-4.} else {-wind-2.};
                ((tilt+if contact {1.5} else {0.})*height,
                 (0.33*tilt*tilt+if contact {1.0} else {0.})*height)
            };
            pad+=Vec3::new(horizontal,vertical,horizontal);
            if !pad.is_finite(){return false;}
        }
        let enter_end=if projected {-1.-band[1]} else {band[1]};
        let mut open:Option<(u32,bool)>=None;
        for c in clusters {
            let [lo,hi]=c.bounds.map(Vec3::from_array);
            let center=matrix.transform_point3((lo+hi)*0.5);
            let half=(hi-lo)*0.5;
            let ext=ax*half.x+ay*half.y+az*half.z+pad;
            let mut visible=if projected {
                self.ground.visible(Vec2::new(center.x,center.z),Vec2::new(ext.x,ext.z)+0.05)
            } else {
                self.planes.iter().all(|plane|{
                    let n=plane.truncate();
                    n.dot(center)+plane.w+n.abs().dot(ext)>= -0.02*n.length()-1e-5*n.abs().dot(center.abs()+ext)
                })
            };
            let mut full=false;
            if visible && banded {
                let mut delta=(center-self.eye).abs();
                let margin=0.05+1e-5*(center.abs()+self.eye.abs()+ext).max_element();
                let mut extent=ext+Vec3::splat(margin);
                if projected {delta.y=0.;extent.y=0.;}
                let nearest=(delta-extent).max(Vec3::ZERO).length_squared();
                let farthest=(delta+extent).length_squared();
                let start=(-1.-band[0]).max(0.);
                visible=(band[3]<=0. || nearest<band[3]*band[3]) && (enter_end<=0. || farthest>start*start);
                let exit_start=if band[2]<0. {-1.-band[2]} else {band[2]};
                full=(enter_end<=0. || nearest>=enter_end*enter_end) && (band[3]<=0. || farthest<=exit_start*exit_start);
            }
            if let Some((first,previous))=open && (!visible || previous!=full) {
                draw(first..c.first,previous);open=None;
            }
            if visible && open.is_none(){open=Some((c.first,full));}
        }
        if let (Some((first,full)),Some(last))=(open,clusters.last()){draw(first..last.end,full);}
        true
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn preserves_distance_transitions_and_wind_bent_into_view() {
        let v=View::from_matrix(Mat4::IDENTITY,Vec3::new(0.,0.,8.));
        let mut gpu:GpuMesh3D=bytemuck::Zeroable::zeroed();
        gpu.model=Mat4::IDENTITY.to_cols_array_2d();
        gpu.outline=[-1.,0.,9.,11.];
        gpu.material_factors[0] = -1.;
        let c=TriangleCluster{first:0,end:3,bounds:[[1.1,0.,0.5],[1.2,0.1,0.7]]};
        let mut got=Vec::new();
        assert!(v.classify(&[c.clone()],gpu,0.5,0.,true,|r,f|got.push((r,f))));
        assert_eq!(got,[(0..3,true)]);
        gpu.outline[2]=6.;
        got.clear(); v.classify(&[c.clone()],gpu,0.5,0.,true,|r,f|got.push((r,f)));
        assert_eq!(got,[(0..3,false)]);
        gpu.outline[3]=7.;
        got.clear(); v.classify(&[c.clone()],gpu,0.5,0.,true,|r,f|got.push((r,f)));
        assert!(got.is_empty());
        assert!(!v.classify(&[c],gpu,f32::INFINITY,0.,true,|_,_|panic!()));
    }
    #[test]
    fn keeps_crossing_triangles_and_coalesces_adjacent_ranges() {
        let view=View::default();
        let mut gpu:GpuMesh3D=bytemuck::Zeroable::zeroed();
        gpu.model=Mat4::IDENTITY.to_cols_array_2d();
        let clusters:Vec<_>=[(2.,3.),(-2.,0.),(0.,0.5),(2.,4.),(-0.5,0.5)].into_iter().enumerate().map(|(i,(lo,hi))|TriangleCluster{
            first:i as u32*3,end:(i as u32+1)*3,bounds:[[lo,-0.5,0.1],[hi,0.5,0.5]]}).collect();
        let mut kept=Vec::new();assert!(view.ranges(&clusters,gpu,0.,|r|kept.push(r)));
        assert_eq!(kept,[3..9,12..15]);
    }
}
