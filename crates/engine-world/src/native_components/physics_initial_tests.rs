use super::*;
use crate::native_components::ComponentData;
use ai_game_core::physics::{BodyState,Orientation};
use serde_json::{Value,json};
use std::{cell::Cell,rc::Rc};

#[derive(Debug)]
struct Count(Rc<Cell<usize>>);
impl ComponentValidator for Count {
    fn schema_revision(&self)->&str{"fixture:pose-admission"}
    fn validate_typed(&self,key:&ComponentKey,kind:Option<&str>,value:&Value)->Result<(),String>{
        if !matches!(kind,Some("core:transform2d"|"core:transform3d")){return Err("fixture type".into());}
        self.validate(key,value)
    }
    fn validate(&self,_:&ComponentKey,value:&Value)->Result<(),String>{
        self.0.set(self.0.get()+1);
        if value["position"]["x"].as_f64().unwrap_or(0.)>10. {Err("fixture pose bound".into())}else{Ok(())}
    }
}
fn key()->ComponentKey{ComponentKey{object:"fixture:body".into(),component:"fixture:transform".into()}}
fn pose(dim:usize,x:f32)->PhysicsTransform{
    if dim==2 {PhysicsTransform::Two(key(),BodyState{position:[x,0.],velocity:[0.;2],orientation:Orientation::Angle(0.)})}
    else {PhysicsTransform::Three(key(),BodyState{position:[x,0.,0.],velocity:[0.;3],orientation:Orientation::Quaternion([0.,0.,0.,1.])})}
}
fn source(dim:usize,edit:impl FnOnce(&mut Value))->(ResidentComponents<Count>,Rc<Cell<usize>>,BTreeSet<ComponentKey>){
    let (_,kind,position,rotation)=pose_fields(pose(dim,0.)).unwrap();
    let mut value=json!({"position":position,"rotation":rotation,"scale":{"x":1.,"y":1.,"z":1.},"extra":{"values":[1,2,3]}});
    edit(&mut value);let count=Rc::new(Cell::new(0));
    let world=ResidentComponents::open_typed(vec![key().object.clone()],vec![(key(),ComponentData{enabled:true,component_type:Some(kind.into()),value})],Count(count.clone())).unwrap();
    assert_eq!(count.get(),1);count.set(0);(world,count,BTreeSet::from([key()]))
}
#[test]
fn exact_source_pose_reuses_admission_and_keeps_bytes_versions_and_other_fields(){
    for dim in [2,3]{
        let (world,count,owned)=source(dim,|_|{});let bytes=world.bytes;let encoded=serde_json::to_vec(&world.records[&key()].value).unwrap();
        let world=world.with_initial_physics_poses(vec![pose(dim,0.)],&owned).unwrap();
        assert_eq!(count.get(),0);assert_eq!(world.bytes,bytes);assert_eq!(serde_json::to_vec(&world.records[&key()].value).unwrap(),encoded);
        assert_eq!(world.records[&key()].version,0);assert_eq!(world.tick,0);assert_eq!(world.scope_generation,0);assert!(world.undo.is_none() && world.scope.is_none());
        let world=world.with_initial_physics_poses(vec![pose(dim,2.)],&owned).unwrap();
        assert_eq!(count.get(),1);assert_eq!(world.records[&key()].value["position"]["x"],json!(2.));assert_eq!(world.records[&key()].value["extra"],json!({"values":[1,2,3]}));
        assert_eq!(world.bytes,world.records.values().map(|r|r.bytes).sum::<usize>());
    }
}
#[test]
fn numeric_representation_changes_are_normalized_and_readmitted(){
    for dim in [2,3]{for signed in [false,true]{
        let (world,count,owned)=source(dim,|v|v["position"]["x"]=if signed{json!(-0.0)}else{json!(0)});
        let before=serde_json::to_vec(&world.records[&key()].value).unwrap();
        let world=world.with_initial_physics_poses(vec![pose(dim,0.)],&owned).unwrap();
        assert_eq!(count.get(),1);assert_ne!(serde_json::to_vec(&world.records[&key()].value).unwrap(),before);
        let x=world.records[&key()].value["position"]["x"].as_f64().unwrap();assert_eq!(x.to_bits(),0.0f64.to_bits());
        assert_eq!(world.bytes,world.records.values().map(|r|r.bytes).sum::<usize>());
    }}
}
#[test]
fn reused_pose_cannot_bypass_permissions_duplicates_schema_or_budget(){
    let (world,_,_)=source(3,|_|{});
    assert_eq!(world.with_initial_physics_poses(vec![pose(3,0.)],&BTreeSet::new()).unwrap_err().code,"SDK_ENGINE_WRITE_DENIED");
    let (world,_,owned)=source(3,|_|{});
    assert_eq!(world.with_initial_physics_poses(vec![pose(3,0.),pose(3,0.)],&owned).unwrap_err().code,"SDK_PHYSICS_DUPLICATE");
    let (world,count,owned)=source(3,|_|{});
    assert_eq!(world.with_initial_physics_poses(vec![pose(3,11.)],&owned).unwrap_err().code,"SDK_SCHEMA_INVALID");assert_eq!(count.get(),1);
    let (mut world,count,owned)=source(3,|v|{v["position"].as_object_mut().unwrap().remove("z");});
    // The fixture validator allows a missing axis; installing it increases the
    // charged field count. A numeric spelling change alone does not increase it.
    world.bytes=MAX_WORLD_BYTES;
    assert_eq!(world.with_initial_physics_poses(vec![pose(3,9.123)],&owned).unwrap_err().code,"SDK_WORLD_LIMIT");assert_eq!(count.get(),1);
    let (world,_,owned)=source(3,|_|{});
    assert_eq!(world.with_initial_physics_poses(vec![pose(3,f32::NAN)],&owned).unwrap_err().code,"SDK_PHYSICS_POSE_INVALID");
}
