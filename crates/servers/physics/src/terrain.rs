//! Fixed surface replacement retains body identity, groups and material.
use crate::{three::World, Motion, Result, error};
use rapier3d::prelude::*;
impl World {
    pub fn replace_fixed_surface(&mut self,id:&str,geometry:&ai_game_core::terrain::Geometry)->Result<()> {
        let shape=crate::Shape::TriMesh{vertices:std::sync::Arc::new(geometry.vertices.clone()),triangles:std::sync::Arc::new(geometry.triangles.clone())};
        if !crate::queries::valid_shape(&shape) { return Err(error("PHYSICS_MESH_INVALID",Some(id))); }
        if self.motion(id)?!=Motion::Fixed { return Err(error("PHYSICS_MOTION_INVALID",Some(id))); }
        let handle=self.ids[id].0;
        let handles=self.backend.bodies[handle].colliders();
        if handles.len()!=1 { return Err(error("PHYSICS_MESH_INVALID",Some(id))); }
        let collider_handle=handles[0];
        let shape=SharedShape::trimesh_with_flags(geometry.vertices.iter().copied().map(Vector::from_array).collect(),geometry.triangles.clone(),TriMeshFlags::FIX_INTERNAL_EDGES)
            .map_err(|_|error("PHYSICS_MESH_INVALID",Some(id)))?;
        let collider=&mut self.backend.colliders[collider_handle];
        if collider.is_sensor() {return Err(error("PHYSICS_MESH_INVALID",Some(id)));}
        collider.set_shape(shape);
        self.backend.broad_phase.set_aabb(&self.backend.integration_parameters,collider_handle,collider.compute_aabb());
        self.work.collider_updates+=1;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{Body,Shape,Command,QueryFilter,CharacterConfig};
    #[test]
    fn terrain_replacement_changes_real_ray_and_capsule_surface() {
        let mut world=World::new([0.;3],1).unwrap();
        world.apply(&[Command::Insert(Body{id:"test:surface".into(),motion:Motion::Fixed,position:[0.;3],shape:Shape::Box{half_extents:[10.,0.1,10.]},density:1.,restitution:0.,friction:0.5,sensor:false,memberships:u32::MAX,filter:u32::MAX})]).unwrap();
        let p=ai_game_core::terrain::Surface{version:"native-terrain/1".into(),revision:1,width:20.,depth:20.,columns:40,rows:40,h00:0.,h10:0.,h01:0.,h11:0.,uv_scale:4.,depressions:"[[0,0,5,5,2,0.5]]".into()}.prepare().unwrap();
        world.replace_fixed_surface("test:surface",&p.geometry()).unwrap();
        for x in [0.,2.,5.,9.] {
            let hit=world.ray_cast([x,10.,0.],[0.,-1.,0.],30.,&QueryFilter::default()).unwrap();
            assert!((hit[0].point[1]-p.sampled_height(x,0.)).abs()<0.0001);
        }
        let moved=world.character_motion([0.,-0.8,0.],[0.,-1.,0.],CharacterConfig::default(),&QueryFilter::default()).unwrap();
        assert!(moved.grounded);assert!(moved.translation[1]>-1.);
    }
}
