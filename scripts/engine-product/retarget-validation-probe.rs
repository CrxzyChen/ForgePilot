use super::*;
use crate::{animation_hierarchy::AdmittedHierarchy,animation_ik,controller_pose::PoseProgram,motion_controller::PoseStreams};
use std::{hint::black_box,time::Instant};
fn bits(p:&BTreeMap<String,Pose>)->Vec<(&str,Vec<u64>)>{
    p.iter().map(|(id,p)|(id.as_str(),p.translation.iter().chain(&p.rotation).chain(&p.scale).map(|x|x.to_bits()).collect())).collect()
}
fn fixture()->serde_json::Value{serde_json::from_str(include_str!("n08-controllers.json")).unwrap()}
#[test]
fn validation_members_frozen_errors_foreign_values_defaults_and_fresh_recovery(){
    let f=fixture();let c=&f["runtimeSource"]["deformations"]["constraints"];
    let source:Vec<Node>=serde_json::from_value(c["sourceBones"].clone()).unwrap();
    let target:Vec<Node>=serde_json::from_value(c["receiverBones"].clone()).unwrap();
    let mapping:Vec<Mapping>=serde_json::from_value(c["mapping"].clone()).unwrap();
    for reverse in [false,true]{
        let mut s=source.clone();let mut t=target.clone();if reverse{s.reverse();t.reverse();}
        let old=original_admitted::AdmittedRetarget::new(s.clone(),t.clone(),mapping.clone()).unwrap();
        let new=AdmittedRetarget::new(s.clone(),t,mapping.clone()).unwrap();
        for fault in 0..10{
            let mut sampled:BTreeMap<_,_>=s.iter().map(|b|(b.id.clone(),b.pose.clone())).collect();
            let mut foreign=s[0].pose.clone();foreign.rotation=[f64::NAN;4];sampled.insert("node:ignored".into(),foreign);
            match fault{
                0=>{},1=>{sampled.remove(&s[3].id);},
                2=>sampled.get_mut(&s[5].id).unwrap().rotation=[0.;4],
                3=>sampled.get_mut(&s[5].id).unwrap().translation[0]=f64::NAN,
                4=>sampled.get_mut(&s[5].id).unwrap().scale=[f64::MAX;3],
                5=>sampled.get_mut(&s[5].id).unwrap().scale=[1.1;3],
                6=>{sampled.get_mut(&s[5].id).unwrap().translation[0]=f64::NAN;sampled.get_mut(&s[1].id).unwrap().scale=[1.1;3];},
                7=>sampled.get_mut(&s[5].id).unwrap().translation[0]=-0.,
                8=>sampled.get_mut(&s[5].id).unwrap().rotation[0]=f64::INFINITY,
                _=>sampled.clear(),
            }
            match (old.sample(&sampled),new.sample(&sampled)){
                (Ok(a),Ok(b))=>assert_eq!(bits(&a),bits(&b)),
                (Err(a),Err(b))=>assert_eq!(a,b),
                _=>panic!("outcome fault{fault}"),
            }
            assert_eq!(bits(&old.sample(&BTreeMap::new()).unwrap()),bits(&new.sample(&BTreeMap::new()).unwrap()));
        }
    }
}
#[test]
fn validation_members_paired_120_by_32_retarget_ik(){
    let f=fixture();let c=&f["runtimeSource"]["deformations"]["constraints"];
    let source:Vec<Node>=serde_json::from_value(c["sourceBones"].clone()).unwrap();
    let target:Vec<Node>=serde_json::from_value(c["receiverBones"].clone()).unwrap();
    let mapping:Vec<Mapping>=serde_json::from_value(c["mapping"].clone()).unwrap();
    let old=original_admitted::AdmittedRetarget::new(source.clone(),target.clone(),mapping.clone()).unwrap();
    let new=AdmittedRetarget::new(source,target.clone(),mapping).unwrap();
    let h=AdmittedHierarchy::new(target).unwrap();
    let pose=PoseProgram::parse(&serde_json::to_vec(&f["runtimeSource"]["roots"]["definition"]).unwrap(),c["poseSourceHash"].as_str().unwrap()).unwrap();
    let mut ik:animation_ik::Constraint=serde_json::from_value(c["ik"].clone()).unwrap();
    let mut rows=Vec::new();let mut comparisons=0;
    for tick in 0..120{
        let streams=PoseStreams{target_clip:"clip:walk".into(),target_phase:10.+tick as f64*0.125,origin:Some(("clip:idle".into(),10.+tick as f64*0.125,0.75))};
        let sampled=pose.sample(&streams,1.,None,&glam::DMat4::IDENTITY.to_cols_array()).unwrap().poses;
        let mut ms=[0.;2];let mut retarget_ms=[0.;2];
        for actor in 0..32{
            ik.target=[0.5,0.5+actor as f64*0.01,0.];ik.pole=[0.,0.,1.];ik.weight=[0.,0.25,1.][actor%3];
            let expected=old.sample(&sampled).unwrap();
            let expected=animation_ik::solve_pose_admitted(&h,&expected,&ik).unwrap();
            for variant in if tick%2==0{[0,1]}else{[1,0]}{
                let start=Instant::now();
                let r=if variant==0{old.sample(&sampled)}else{new.sample(&sampled)}.unwrap();
                retarget_ms[variant]+=start.elapsed().as_secs_f64()*1000.;
                let solved=animation_ik::solve_pose_admitted(&h,&r,&ik).unwrap();drop(r);
                black_box(&solved);ms[variant]+=start.elapsed().as_secs_f64()*1000.;
                assert_eq!(bits(&solved),bits(&expected));comparisons+=1;
            }
        }
        rows.push(serde_json::json!({"tick":tick,"first":tick%2,"retargetIkMs":ms,"retargetMs":retarget_ms}));
    }
    println!("N08_RETARGET_VALIDATION_JSON:{}",serde_json::json!({"samples":120,"actors":32,"comparisons":comparisons,"rows":rows,"scope":"retarget+unchangedIK; syntheticneutralprofile,notordinary60Hz"}));
}
