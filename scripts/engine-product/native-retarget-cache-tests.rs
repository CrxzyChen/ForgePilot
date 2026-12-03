use super::*;
use serde_json::{json, Value};
fn fixture() -> (ConstraintProgram,Vec<Node>,BTreeMap<String,Pose>,Value) {
    let profile=definition();
    let p=ConstraintProgram::parse(&serde_json::to_vec(&profile).unwrap(),&"b".repeat(64)).unwrap();
    let source:Vec<Node>=serde_json::from_value(profile["sourceBones"].clone()).unwrap();
    let sampled=source.iter().map(|b|(b.id.clone(),b.pose.clone())).collect();
    (p,source,sampled,profile)
}
fn bits(p:&Pose)->Vec<u64>{p.translation.iter().chain(&p.rotation).chain(&p.scale).map(|v|v.to_bits()).collect()}
fn same(a:&BTreeMap<String,Pose>,b:&BTreeMap<String,Pose>){assert_eq!(a.keys().collect::<Vec<_>>(),b.keys().collect::<Vec<_>>());for(id,p)in a{assert_eq!(bits(p),bits(&b[id]),"{id}");}}
fn target()->IkTarget{IkTarget{target:[0.5,0.7,0.],pole:[0.,0.,1.],weight:1.}}
fn reference(p:&ConstraintProgram,hash:&str,source:&[Node],sampled:&BTreeMap<String,Pose>,target:IkTarget)->Result<BTreeMap<String,Pose>,String>{
    let d=&p.definition;
    if hash!=d.pose_source_hash||source.len()!=16{return Err("Controller constraint pose source mismatch".into());}
    let actual:BTreeMap<_,_>=source.iter().map(|b|(b.id.as_str(),b)).collect();
    if actual.len()!=16||d.source_bones.iter().any(|b|actual.get(b.id.as_str()).is_none_or(|v|!same_node(b,v))){return Err("Controller constraint source skeleton mismatch".into());}
    let retargeted=p.retarget.sample(sampled)?;
    let c=Constraint{root_bone_id:d.ik.root_bone_id.clone(),joint_bone_id:d.ik.joint_bone_id.clone(),tip_bone_id:d.ik.tip_bone_id.clone(),min_bend:d.ik.min_bend,max_bend:d.ik.max_bend,target:target.target,pole:target.pole,weight:target.weight};
    animation_ik::solve_pose_admitted(&p.receiver_hierarchy,&retargeted,&c)
}
#[test]
fn retarget_reuse_keeps_independent_ik_and_detached_results() {
    let(p,source,sampled,_)=fixture();let hash=&p.definition.pose_source_hash;
    for actor in 0..32 {let mut t=target();t.target[1]+=actor as f64*0.01;
        let expected=reference(&p,hash,&source,&sampled,t).unwrap();
        let mut actual=p.constrain(hash,&source,&sampled,t).unwrap().1;same(&expected,&actual);actual.clear();
    }
    let(n,bytes,hits,misses)=p.retarget_cache.work();assert_eq!((n,hits,misses),(1,31,1));assert!(bytes<=32768);
}
#[test]
fn exact_source_bits_presence_and_one_entry_eviction() {
    let(p,source,mut sampled,_)=fixture();let hash=&p.definition.pose_source_hash;let id=source[0].id.clone();
    for i in 0..96 {sampled.get_mut(&id).unwrap().translation[0]=if i==0{0.}else if i==1{-0.}else{i as f64*0.001};
        let before=p.retarget_cache.work();let actual=p.constrain(hash,&source,&sampled,target()).unwrap().1;
        same(&actual,&reference(&p,hash,&source,&sampled,target()).unwrap());let after=p.retarget_cache.work();assert_eq!(after.3,before.3+1);assert_eq!(after.0,1);assert!(after.1<=32768);
    }
    sampled.remove(&id);let before=p.retarget_cache.work();same(&p.constrain(hash,&source,&sampled,target()).unwrap().1,&reference(&p,hash,&source,&sampled,target()).unwrap());assert_eq!(p.retarget_cache.work().3,before.3+1);
    sampled.insert(id,source[0].pose.clone());let before=p.retarget_cache.work();same(&p.constrain(hash,&source,&sampled,target()).unwrap().1,&reference(&p,hash,&source,&sampled,target()).unwrap());assert_eq!(p.retarget_cache.work().3,before.3+1);
}
#[test]
fn warm_cache_preserves_invalid_input_error_precedence() {
    for case in 0..9 {let(p,mut source,mut sampled,_)=fixture();let mut hash=p.definition.pose_source_hash.clone();let mut t=target();p.constrain(&hash,&source,&sampled,t).unwrap();
        match case {0=>hash="c".repeat(64),1=>{source.pop();},2=>source[1].id=source[0].id.clone(),3=>source[1].pose.translation[0]+=1.,4=>sampled.get_mut(&source[0].id).unwrap().scale[0]=2.,5=>sampled.get_mut(&source[0].id).unwrap().rotation[0]=f64::NAN,6=>t.weight=f64::NAN,7=>t.target[0]=f64::INFINITY,8=>t.pole[0]=f64::NAN,_=>unreachable!()}
        let expected=reference(&p,&hash,&source,&sampled,t).unwrap_err();assert_eq!(p.constrain(&hash,&source,&sampled,t).unwrap_err(),expected);
    }
}
#[test]
fn profile_replacement_is_independent_even_with_equal_claimed_hash() {
    let(p,source,sampled,mut profile)=fixture();let hash=&p.definition.pose_source_hash;let first=p.constrain(hash,&source,&sampled,target()).unwrap().1;
    profile["receiverBones"][0]["pose"]["translation"]=json!([3,0,0]);
    let replacement=ConstraintProgram::parse(&serde_json::to_vec(&profile).unwrap(),p.profile_hash()).unwrap();assert_eq!(replacement.retarget_cache.work().0,0);
    let next=replacement.constrain(hash,&source,&sampled,target()).unwrap().1;same(&next,&reference(&replacement,hash,&source,&sampled,target()).unwrap());
    assert!(first.iter().any(|(id,pose)|bits(pose)!=bits(&next[id])));assert_eq!(p.retarget_cache.work().3,1);assert_eq!(replacement.retarget_cache.work().3,1);
}
