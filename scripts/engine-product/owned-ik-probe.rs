use super::*;
use crate::animation_hierarchy::AdmittedHierarchy;
use std::{hint::black_box,time::Instant};
fn bits(poses:&BTreeMap<String,Pose>)->Vec<(&str,Vec<u64>)>{
    poses.iter().map(|(id,p)|(id.as_str(),p.translation.iter().chain(&p.rotation).chain(&p.scale).map(|x|x.to_bits()).collect())).collect()
}
fn fixture()->(Vec<Node>,Constraint){
    let f:serde_json::Value=serde_json::from_str(include_str!("n08-controllers.json")).unwrap();
    let c=&f["runtimeSource"]["deformations"]["constraints"];
    (serde_json::from_value(c["receiverBones"].clone()).unwrap(),serde_json::from_value(c["ik"].clone()).unwrap())
}
#[test]
fn owned_ik_frozen_solver_bits_defaults_extra_nodes_reordered_and_detached(){
    let (bones,mut c)=fixture();let mut comparisons=0;
    for reversed in [false,true]{
        let mut bones=bones.clone();if reversed{bones.reverse();}
        let hierarchy=AdmittedHierarchy::new(bones.clone()).unwrap();
        for tick in 0..120{
            let mut sample:BTreeMap<_,_>=bones.iter().enumerate().filter(|(i,_)|(tick+i)%3!=0).map(|(_,b)|{
                let mut p=b.pose.clone();p.rotation=(DQuat::from_array(p.rotation)*DQuat::from_rotation_z(tick as f64*0.002)).to_array();
                (b.id.clone(),p)
            }).collect();
            let mut extra=bones[0].pose.clone();extra.translation=[-0.0,f64::from_bits(0x7ff8000000000042),0.0];sample.insert("node:unrelated".into(),extra);
            c.target=[(tick as f64*0.1).sin()*3.,2.,0.5];c.weight=[0.,0.25,1.][tick%3];c.pole=if tick%2==0{[0.;3]}else{[0.,0.,1.]};
            let expected=owned_original::solve_pose_admitted(&hierarchy,&sample,&c).unwrap();
            let before=bits(&sample).into_iter().map(|(k,v)|(k.to_string(),v)).collect::<Vec<_>>();
            let mut got=solve_pose_admitted_owned(&hierarchy,sample.clone(),&c).unwrap();
            assert_eq!(bits(&got),bits(&expected));
            assert_eq!(bits(&sample).into_iter().map(|(k,v)|(k.to_string(),v)).collect::<Vec<_>>(),before);
            got.get_mut(&c.root_bone_id).unwrap().translation[0]=900.;
            assert_ne!(bits(&got),bits(&expected));comparisons+=1;
        }
    }
    assert_eq!(comparisons,240);
}
#[test]
fn owned_ik_frozen_error_precedence_and_recovery(){
    let (bones,_)=fixture();let h=AdmittedHierarchy::new(bones.clone()).unwrap();
    for fault in 0..9{
        let (_,mut c)=fixture();let mut sample:BTreeMap<_,_>=bones.iter().map(|b|(b.id.clone(),b.pose.clone())).collect();
        match fault{
            0=>c.weight=f64::NAN,1=>c.target[0]=f64::INFINITY,2=>c.pole[0]=f64::NAN,
            3=>c.max_bend=f64::NAN,4=>c.joint_bone_id=c.root_bone_id.clone(),
            5=>sample.get_mut(&c.tip_bone_id).unwrap().scale=[1.,2.,1.],
            6=>sample.get_mut(&bones[15].id).unwrap().rotation=[0.;4],
            7=>{c.weight=-1.;c.joint_bone_id=c.root_bone_id.clone();},
            _=>{c.target[0]=f64::NAN;sample.get_mut(&c.tip_bone_id).unwrap().scale=[0.;3];},
        }
        let e=owned_original::solve_pose_admitted(&h,&sample,&c).unwrap_err();
        assert_eq!(solve_pose_admitted_owned(&h,sample,&c).unwrap_err(),e,"fault{fault}");
        let (_,c)=fixture();assert_eq!(bits(&solve_pose_admitted_owned(&h,BTreeMap::new(),&c).unwrap()),bits(&owned_original::solve_pose_admitted(&h,&BTreeMap::new(),&c).unwrap()));
    }
}
#[test]
fn owned_ik_paired_120_by_32_full_constraint_cost(){
    use crate::{controller_pose::PoseProgram,controller_constraints::{ConstraintProgram,IkTarget},motion_controller::PoseStreams};
    let f:serde_json::Value=serde_json::from_str(include_str!("n08-controllers.json")).unwrap();
    let profile=&f["runtimeSource"]["deformations"]["constraints"];let hash=profile["poseSourceHash"].as_str().unwrap();
    let p=ConstraintProgram::parse(&serde_json::to_vec(profile).unwrap(),&"b".repeat(64)).unwrap();
    let pose=PoseProgram::parse(&serde_json::to_vec(&f["runtimeSource"]["roots"]["definition"]).unwrap(),hash).unwrap();
    let source:Vec<Node>=serde_json::from_value(profile["sourceBones"].clone()).unwrap();
    let (receiver,base)=fixture();let h=AdmittedHierarchy::new(receiver.clone()).unwrap();
    let mapping=serde_json::from_value(profile["mapping"].clone()).unwrap();
    let retarget=crate::animation_retarget::AdmittedRetarget::new(source.clone(),receiver,mapping).unwrap();
    let mut rows=Vec::new();let mut comparisons=0;
    for tick in 0..120{
        let streams=PoseStreams{target_clip:"clip:walk".into(),target_phase:10.+tick as f64*0.125,origin:Some(("clip:idle".into(),10.+tick as f64*0.125,0.75))};
        let sampled=pose.sample(&streams,1.,None,&glam::DMat4::IDENTITY.to_cols_array()).unwrap().poses;
        let mut ms=[0.;2];let mut solver_ms=[0.;2];
        for actor in 0..32{
            let target=IkTarget{target:[0.5,0.5+actor as f64*0.01,0.],pole:[0.,0.,1.],weight:[0.,0.25,1.][actor%3]};
            let expected=p.apply(hash,&source,&sampled,target).unwrap();
            for variant in if tick%2==0{[0,1]}else{[1,0]}{
                // Both paths start from the same fresh retarget output. Source validation is
                // still performed by production ConstraintProgram; benchmark full retarget+IK.
                let start=Instant::now();let r=retarget.sample(&sampled).unwrap();
                let c=Constraint{root_bone_id:base.root_bone_id.clone(),joint_bone_id:base.joint_bone_id.clone(),tip_bone_id:base.tip_bone_id.clone(),min_bend:base.min_bend,max_bend:base.max_bend,target:target.target,pole:target.pole,weight:target.weight};
                let ik_start=Instant::now();
                let solved=if variant==0{let v=owned_original::solve_pose_admitted(&h,&r,&c).unwrap();drop(r);v}else{solve_pose_admitted_owned(&h,r,&c).unwrap()};
                black_box(&solved);solver_ms[variant]+=ik_start.elapsed().as_secs_f64()*1000.;ms[variant]+=start.elapsed().as_secs_f64()*1000.;
                for (id,value) in &solved{assert_eq!(bits(&BTreeMap::from([(id.clone(),value.clone())])),bits(&BTreeMap::from([(id.clone(),expected[id].clone())])));}
                comparisons+=1;
            }
        }
        rows.push(serde_json::json!({"tick":tick,"first":tick%2,"retargetIkMs":ms,"ikMs":solver_ms}));
    }
    println!("N08_OWNED_IK_JSON:{}",serde_json::json!({"samples":120,"actors":32,"comparisons":comparisons,"rows":rows,"scope":"retarget+IK only; source validation and final node merge excluded equally; synthetic neutral profile inputs, not ordinary60Hz"}));
}
