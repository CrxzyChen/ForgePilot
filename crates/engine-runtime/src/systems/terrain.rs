//! Versioned surface state is authoritative; geometry, collision and nav are derived.
use super::*;
use ai_game_core::terrain::{Prepared,Surface,TYPE};
pub(crate) struct Binding {
    pub(crate) body:String,
    key:ComponentKey,
    pub(crate) origin:[f32;3],
    pub(crate) prepared:Prepared,
    value:Value,
    observed_version:Option<u64>,
}
impl<V:ComponentValidator+'static> NativeExecution<V> {
    pub(crate) fn with_terrain_surfaces(mut self,source:Vec<(String,ComponentKey,[f32;3],Surface)>)->Result<Self,ExecutionError> {
        if source.is_empty(){return Ok(self);}
        if source.len()>ai_game_core::terrain::MAX_SURFACES || !self.systems.terrain.is_empty() {
            return Err(failure("TERRAIN_SURFACE_BUDGET","At most sixteen fixed surfaces"));
        }
        let mut cells=0;
        for (body,key,origin,surface) in source {
            let prepared=surface.prepare().map_err(|e|failure(e,e))?;
            cells+=prepared.source.columns*prepared.source.rows;
            if cells>65536 {return Err(failure("TERRAIN_SURFACE_BUDGET","Aggregate cell budget"));}
            if self.systems.terrain.iter().any(|b| {
                (origin[0]-b.origin[0]).abs()+0.001 < (prepared.source.width+b.prepared.source.width)/2.
                && (origin[2]-b.origin[2]).abs()+0.001 < (prepared.source.depth+b.prepared.source.depth)/2.
            }) {return Err(failure("TERRAIN_SURFACE_OVERLAP","Surface interiors must not overlap"));}
            let world=self.world.borrow();
            let component=world.inspect_committed_component(&key).map_err(|e|failure(e.code,e.detail))?
                .ok_or_else(||failure("TERRAIN_SOURCE_MISSING","Missing authoritative surface"))?;
            if !component.enabled || component.component_type!=Some(TYPE)
                || Surface::parse(component.value).map_err(|e|failure(e,e))?.source!=prepared.source {
                return Err(failure("TERRAIN_SOURCE_MISMATCH","Compiled surface differs from Scene"));
            }
            self.systems.terrain.push(Binding{body,key,origin,prepared,value:component.value.clone(),observed_version:None});
        }
        Ok(self)
    }
}
impl super::SimulationSystems {
    pub(crate) fn step_terrain<V:ComponentValidator>(&mut self,frame:&super::WorldStage<'_,V>, observed:&mut dyn FnMut(&'static str))->Result<(),ExecutionError> {
        if self.terrain.is_empty(){return Ok(());}
        frame.world.borrow_mut().begin_engine_system(Rc::new(BTreeSet::new())).map_err(|e|failure(e.code,e.detail))?;
        let candidates=(|| {
            let world=frame.world.borrow();
            let mut changed=Vec::new();
            for (i,b) in self.terrain.iter_mut().enumerate() {
                let c=world.inspect_component(&b.key).map_err(|e|failure(e.code,e.detail))?
                    .ok_or_else(||failure("TERRAIN_SOURCE_MISSING","Surface removal requires a new scene"))?;
                if !world.component_enabled(&b.key).map_err(|e|failure(e.code,e.detail))? || c.component_type!=Some(TYPE) {
                    return Err(failure("TERRAIN_SOURCE_MISMATCH","Surface must remain enabled"));
                }
                if b.observed_version==Some(c.version){continue;}
                if c.value==&b.value {b.observed_version=Some(c.version);continue;}
                let next=Surface::parse(c.value).map_err(|e|failure(e,e))?;
                b.prepared.source.validate_next(&next.source).map_err(|e|failure(e,e))?;
                changed.push((i,next,c.value.clone(),c.version));
            }
            Ok(changed)
        })();
        let leave=frame.world.borrow_mut().end_system().map_err(|e|failure(e.code,e.detail));
        let candidates=candidates?;leave?;
        if candidates.is_empty(){return Ok(());}
        let mut physics=self.physics.as_ref().ok_or_else(||failure("TERRAIN_PHYSICS_REQUIRED","Surface needs physics"))?.borrow_mut();
        let physics::PhysicsSystem::Three(physics)=&mut *physics else {return Err(failure("TERRAIN_PHYSICS_REQUIRED","3D required"));};
        // Replace collision before reconciling grounded kinematic agents. A newly
        // excavated floor must not leave them floating at the old navigation height.
        // Subsequent failure fails the session; there is no solver rollback promise.
        for (i,next,_,_) in &candidates {
            physics.world.replace_fixed_surface(&self.terrain[*i].body,&next.geometry()).map_err(|e|failure(e.code,e.code))?;
        }
        if let Some(nav)=&self.navigation {
            for a in nav.borrow().definition.agents.values() {
                if !physics.bindings.contains_key(&a.body){continue;}
                let position=physics.world.read(&a.body).map_err(|e|failure(e.code,e.code))?.position;
                let anchor_y=position[1]+a.anchor_offset[1];
                for (i,next,_,_) in &candidates {
                    let b=&self.terrain[*i];let x=position[0]-b.origin[0];let z=position[2]-b.origin[2];
                    if !b.prepared.contains(x,z){continue;}
                    let before=b.origin[1]+b.prepared.sampled_height(x,z);
                    let after=b.origin[1]+next.sampled_height(x,z);
                    if after<before-0.001 && (-0.1..=0.65).contains(&(anchor_y-before)) {
                        physics.world.move_character_body(&a.body,[0.,after-before-0.65,0.],ai_game_physics::CharacterSettings::default())
                            .map_err(|e|failure(e.code,e.code))?;
                    }
                    break;
                }
            }
        }
        if let Some(nav)=&self.navigation {
            let mut nav=nav.borrow_mut();
            let mut geometry=nav.definition.source_geometry.clone().ok_or_else(||failure("SDK_NAVIGATION_SOURCE_INVALID","Regional navigation cannot own deformable terrain"))?;
            for v in &mut geometry.vertices {
                for (i,b) in self.terrain.iter().enumerate() {
                    let p=candidates.iter().find(|c|c.0==i).map_or(&b.prepared,|c|&c.1);
                    if project_vertex(v,b.origin,p) {break;}
                }
            }
            nav.replace_surface_geometry(geometry,physics,observed,|mut target| {
                for (i,next,_,_) in &candidates {
                    let b=&self.terrain[*i];let x=target[0]-b.origin[0];let z=target[2]-b.origin[2];
                    if !b.prepared.contains(x,z){continue;}
                    let before=b.origin[1]+b.prepared.sampled_height(x,z);
                    if (-0.1..=0.65).contains(&(target[1]-before)) {
                        target[1]+=next.sampled_height(x,z)-b.prepared.sampled_height(x,z);
                    }
                    break;
                }
                target
            })?;
        }
        for (i,next,value,version) in candidates {
            let b=&mut self.terrain[i];
            b.prepared=next;b.value=value;b.observed_version=Some(version);
        }
        Ok(())
    }
}

/// Navigation samples the same piecewise-linear ground as the rendered/physical surface.
pub(crate) fn project_geometry(geometry:&mut ai_game_navigation::Geometry, surfaces:&[Binding]) {
    for v in &mut geometry.vertices {
        for b in surfaces {
            if project_vertex(v,b.origin,&b.prepared) {break;}
        }
    }
}

fn project_vertex(v:&mut [f32;3],origin:[f32;3],surface:&Prepared)->bool {
    let x=v[0]-origin[0];let z=v[2]-origin[2];
    // Project only source ground attached to the immutable base. Upper floors
    // and bridges must not collapse into a depression below their XZ position.
    if !surface.contains(x,z) || (v[1]-origin[1]-surface.base_height(x,z)).abs()>0.1 {return false;}
    v[1]=origin[1]+surface.sampled_height(x,z);true
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn terrain_projection_preserves_elevated_navigation_floors() {
        let p=Surface {version:"native-terrain/1".into(),revision:1,width:20.,depth:20.,columns:20,rows:20,h00:0.,h10:0.,h01:0.,h11:0.,uv_scale:4.,depressions:"[[0,0,5,4,2,0.1]]".into()}.prepare().unwrap();
        let mut ground=[0.,0.,0.];let mut bridge=[0.,4.,0.];
        assert!(project_vertex(&mut ground,[0.;3],&p));assert_eq!(ground[1],-2.);
        assert!(!project_vertex(&mut bridge,[0.;3],&p));assert_eq!(bridge[1],4.);
    }
}
