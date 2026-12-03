use super::*;
use serde_json::{Value, json};

fn fixture() -> (ConstraintProgram, Vec<Node>, BTreeMap<String, Pose>) {
    let bones = |prefix: &str| json!((0..16).map(|i|json!({"id":format!("bone:{prefix}{i}"),
        "parentId":if i==0 {Value::Null}else{json!(format!("bone:{prefix}{}",if i==2 {1}else{0}))},
        "pose":{"translation":if i==1||i==2 {[1,0,0]}else{[0,0,0]},"rotation":[0,0,0,1],"scale":[1,1,1]}})).collect::<Vec<_>>());
    let d=json!({"version":"native-controller-constraints/1","poseSourceHash":"a".repeat(64),
        "sourceBones":bones("source"),"receiverBones":bones("receiver"),
        "mapping":(0..16).map(|i|json!({"sourceBoneId":format!("bone:source{i}"),"targetBoneId":format!("bone:receiver{i}"),"translationScale":1})).collect::<Vec<_>>(),
        "ik":{"rootBoneId":"bone:receiver0","jointBoneId":"bone:receiver1","tipBoneId":"bone:receiver2","target":[1,1,0],"pole":[0,0,1],"minBend":0,"maxBend":std::f64::consts::PI,"weight":1}});
    let p=ConstraintProgram::parse(&serde_json::to_vec(&d).unwrap(), &"b".repeat(64)).unwrap();
    let source:Vec<Node>=serde_json::from_value(d["sourceBones"].clone()).unwrap();
    let mut sampled:BTreeMap<_,_>=source.iter().map(|n|(n.id.clone(),n.pose.clone())).collect();
    for i in 0..128 {sampled.insert(format!("node:item{i}"),Pose{translation:[-0.,i as f64,0.25],rotation:[0.,-0.,0.,1.],scale:[1.;3]});}
    // A preexisting receiver entry must be overwritten by the constrained pose.
    sampled.insert("bone:receiver2".into(),source[0].pose.clone());
    (p,source,sampled)
}
fn bits(p:&Pose)->Vec<u64>{p.translation.iter().chain(&p.rotation).chain(&p.scale).map(|v|v.to_bits()).collect()}
fn target(weight:f64)->IkTarget{IkTarget{target:[1.,1.,0.],pole:[0.,0.,1.],weight}}

#[test]
fn owned_handoff_matches_every_borrowed_pose_bit_and_preserves_node_allocations() {
    let(p,source,sampled)=fixture();
    let original:Vec<_>=sampled.iter().map(|(k,v)|(k.clone(),bits(v))).collect();
    for weight in [0.,0.25,0.5,1.] {for x in [0.1,1.,8.] {
        let mut t=target(weight);t.target[0]=x;
        let expected=p.apply(&"a".repeat(64),&source,&sampled,t).unwrap();
        let owned=sampled.clone();
        let pointers:BTreeMap<_,_>=owned.keys().filter(|k|k.starts_with("node:")).map(|k|(k.clone(),k.as_ptr())).collect();
        let actual=p.apply_owned(&"a".repeat(64),&source,owned,t).unwrap();
        assert_eq!(expected.keys().collect::<Vec<_>>(),actual.keys().collect::<Vec<_>>());
        assert_eq!(actual.len(),144);
        for (id,pose) in &expected {assert_eq!(bits(pose),bits(&actual[id]),"{id}");}
        for (id,pointer) in pointers {assert_eq!(actual.get_key_value(&id).unwrap().0.as_ptr(),pointer);}
        assert_eq!(original,sampled.iter().map(|(k,v)|(k.clone(),bits(v))).collect::<Vec<_>>());
    }}
}

#[test]
fn owned_handoff_preserves_original_error_precedence_and_unrelated_entries() {
    for case in 0..8 {
        let(p,mut source,mut sampled)=fixture();let mut hash="a".repeat(64);let mut t=target(1.);
        match case {
            0=>hash="c".repeat(64),
            1=>{source.pop();},
            2=>source[1].id=source[0].id.clone(),
            3=>source[1].pose.translation[0]=2.,
            4=>{sampled.remove("bone:source1");},
            5=>sampled.get_mut("bone:source1").unwrap().rotation[0]=f64::NAN,
            6=>t.weight=f64::NAN,
            7=>t.target[0]=f64::INFINITY,
            _=>unreachable!(),
        }
        let expected=p.apply(&hash,&source,&sampled,t);
        let actual=p.apply_owned(&hash,&source,sampled,t);
        if case==4 {
            // Original retarget admission uses the admitted rest pose when an
            // optional sampled source bone is absent; retain that behavior.
            let expected=expected.unwrap();let actual=actual.unwrap();
            assert_eq!(expected.keys().collect::<Vec<_>>(),actual.keys().collect::<Vec<_>>());
            for(id,pose)in expected {assert_eq!(bits(&pose),bits(&actual[&id]));}
        } else {
            assert!(expected.is_err(),"original unexpectedly accepted case{case}");
            assert_eq!(actual.unwrap_err(),expected.unwrap_err(),"case{case}");
        }
    }
    let(p,source,mut sampled)=fixture();
    sampled.insert("other:unrelated".into(),Pose{translation:[f64::NAN,-0.,0.],rotation:[0.,0.,0.,1.],scale:[1.;3]});
    let expected=p.apply(&"a".repeat(64),&source,&sampled,target(1.)).unwrap();
    let actual=p.apply_owned(&"a".repeat(64),&source,sampled,target(1.)).unwrap();
    assert_eq!(bits(&expected["other:unrelated"]),bits(&actual["other:unrelated"]));
}
