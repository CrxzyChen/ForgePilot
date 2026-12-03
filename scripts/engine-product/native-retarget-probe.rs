//! Experimental exact-key reuse, confined to an isolated diagnostic test module.
use super::*;
use crate::controller_pose::PoseProgram;
use crate::motion_controller::PoseStreams;
use std::time::Instant;

type Key = Vec<Option<[u64; 10]>>;
#[derive(Default)]
struct Cache { entry: Option<(Key, BTreeMap<String,Pose>)>, hits: usize, misses: usize }
fn bits(p: &Pose) -> [u64;10] {
    [p.translation[0].to_bits(),p.translation[1].to_bits(),p.translation[2].to_bits(),
     p.rotation[0].to_bits(),p.rotation[1].to_bits(),p.rotation[2].to_bits(),p.rotation[3].to_bits(),
     p.scale[0].to_bits(),p.scale[1].to_bits(),p.scale[2].to_bits()]
}
fn same(a: &BTreeMap<String,Pose>, b: &BTreeMap<String,Pose>) {
    assert_eq!(a.keys().collect::<Vec<_>>(),b.keys().collect::<Vec<_>>());
    for (id,p) in a { assert_eq!(bits(p),bits(&b[id]),"{id}"); }
}
fn probe<'a>(p: &ConstraintProgram, hash: &str, source: &'a [Node], sampled: &BTreeMap<String,Pose>, target: IkTarget, cache: Option<&mut Cache>)
    -> Result<(BTreeMap<&'a str,&'a Node>,BTreeMap<String,Pose>,[f64;3]),String> {
    let start=Instant::now(); let d=&p.definition;
    if hash!=d.pose_source_hash || source.len()!=16 {return Err("Controller constraint pose source mismatch".into());}
    let actual:BTreeMap<_,_>=source.iter().map(|b|(b.id.as_str(),b)).collect();
    if actual.len()!=16 || d.source_bones.iter().any(|b|actual.get(b.id.as_str()).is_none_or(|v|!same_node(b,v))) {
        return Err("Controller constraint source skeleton mismatch".into());
    }
    let validated=Instant::now();
    let retargeted=if let Some(c)=cache {
        let key:Key=d.source_bones.iter().map(|b|sampled.get(&b.id).map(bits)).collect();
        if let Some((_,value))=c.entry.as_ref().filter(|(k,_)|*k==key) {c.hits+=1;value.clone()}
        else {c.misses+=1;let v=p.retarget.sample(sampled)?;c.entry=Some((key,v.clone()));v}
    } else {p.retarget.sample(sampled)?};
    let retargeted_at=Instant::now();
    let constraint=Constraint {root_bone_id:d.ik.root_bone_id.clone(),joint_bone_id:d.ik.joint_bone_id.clone(),tip_bone_id:d.ik.tip_bone_id.clone(),min_bend:d.ik.min_bend,max_bend:d.ik.max_bend,target:target.target,pole:target.pole,weight:target.weight};
    let result=animation_ik::solve_pose_admitted(&p.receiver_hierarchy,&retargeted,&constraint)?;
    let end=Instant::now();
    Ok((actual,result,[(validated-start).as_secs_f64()*1000.,(retargeted_at-validated).as_secs_f64()*1000.,(end-retargeted_at).as_secs_f64()*1000.]))
}
#[test]
fn paired_profile_retarget_attribution_and_exact_reuse() {
    let fixture:serde_json::Value=serde_json::from_str(include_str!("n08-controllers.json")).unwrap();
    let source=&fixture["runtimeSource"];let profile=&source["deformations"]["constraints"];
    let hash=profile["poseSourceHash"].as_str().unwrap();
    let p=ConstraintProgram::parse(&serde_json::to_vec(profile).unwrap(),&"b".repeat(64)).unwrap();
    let pose=PoseProgram::parse(&serde_json::to_vec(&source["roots"]["definition"]).unwrap(),hash).unwrap();
    let bones:Vec<Node>=serde_json::from_value(profile["sourceBones"].clone()).unwrap();
    let mut rows=Vec::new();let mut cache=Cache::default();let mut comparisons=0;
    for tick in 0..120 {
        // Preserve shared source state but vary every actor's IK target.
        let streams=PoseStreams {target_clip:"clip:walk".into(),target_phase:10.+tick as f64*0.125,origin:Some(("clip:idle".into(),10.+tick as f64*0.125,0.75))};
        let sampled=pose.sample(&streams,1.,None,&glam::DMat4::IDENTITY.to_cols_array()).unwrap().poses;
        cache.entry=None;
        let mut sums=[[0.;3];2];
        for actor in 0..32 {
            let target=IkTarget {target:[0.5,0.5+actor as f64*0.01,0.],pole:[0.,0.,1.],weight:1.};
            let expected=p.constrain(hash,&bones,&sampled,target).unwrap();
            for variant in if tick%2==0 {[0,1]}else{[1,0]} {
                let (actual,result,ms)=probe(&p,hash,&bones,&sampled,target,if variant==1 {Some(&mut cache)}else{None}).unwrap();
                assert_eq!(actual.keys().collect::<Vec<_>>(),expected.0.keys().collect::<Vec<_>>());same(&result,&expected.1);comparisons+=1;
                for (sum,time) in sums[variant].iter_mut().zip(ms) {*sum+=time;}
            }
        }
        rows.push(serde_json::json!({"tick":tick,"baselineMs":sums[0],"candidateMs":sums[1]}));
    }
    println!("N08_RETARGET_JSON:{}",serde_json::json!({"samples":120,"actors":32,"comparisons":comparisons,"hits":cache.hits,"misses":cache.misses,"phaseNames":["sourceValidation","retarget","ik"],"rows":rows}));
}
