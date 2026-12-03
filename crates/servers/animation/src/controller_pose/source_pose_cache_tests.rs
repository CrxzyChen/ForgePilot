// Original pre-change sampling body, frozen in N08/pose-source-before-LUDDSE.
use super::*;
fn with_nodes() -> Value {
    let mut d = definition();
    d["nodes"] = json!((0..128).map(|i| json!({"id":format!("node:item{i}"),"parentId":if i==0 {Value::Null}else{json!(format!("node:item{}",i-1))},
        "pose":{"translation":[0.01,0.02,-0.0],"rotation":[0,0,0,1],"scale":[1,1,1]}})).collect::<Vec<_>>());
    d
}
fn same(a: &PreparedPose, b: &PreparedPose) {
    assert_eq!(a.socket_id, b.socket_id);
    assert_eq!(a.socket_world.map(f64::to_bits), b.socket_world.map(f64::to_bits));
    assert_eq!(a.root_delta.map(f64::to_bits), b.root_delta.map(f64::to_bits));
    assert_eq!(a.poses.keys().collect::<Vec<_>>(), b.poses.keys().collect::<Vec<_>>());
    for (id, p) in &a.poses {
        let q = &b.poses[id];
        assert_eq!(p.translation.map(f64::to_bits), q.translation.map(f64::to_bits));
        assert_eq!(p.rotation.map(f64::to_bits), q.rotation.map(f64::to_bits));
        assert_eq!(p.scale.map(f64::to_bits), q.scale.map(f64::to_bits));
    }
    for (a, b) in [(&a.bone_worlds, &b.bone_worlds), (&a.node_worlds, &b.node_worlds)] {
        assert_eq!(a.keys().collect::<Vec<_>>(), b.keys().collect::<Vec<_>>());
        for (id, m) in a { assert_eq!(m.to_cols_array().map(f64::to_bits), b[id].to_cols_array().map(f64::to_bits)); }
    }
}
#[test]
fn exact_source_reuse_keeps_original_bits_keys_independent_actors_and_capacity() {
    let p = program(with_nodes());
    for i in 0..40 {
        let streams = PoseStreams { target_clip:"clip:walk".into(), target_phase:i as f64 + 10.125,
            origin:Some(("clip:idle".into(),i as f64 * 0.5 + 10.0,0.75)) };
        let layer = Some(LayerTime { absolute_tick:i as f64 + 0.25, looping:i%2==0 });
        let delta = if i%2==0 { 1.0 } else { 0.5 };
        let before = p.source_poses.work();
        for actor in 0..32 {
            let mut world = DMat4::from_scale_rotation_translation(DVec3::new(2.0,3.0,4.0),DQuat::from_rotation_y(actor as f64 * 0.05),DVec3::new(actor as f64,1.0,2.0)).to_cols_array();
            world[4] += 0.3; // Original affine shear and multiplication order.
            let expected = p.sample_reference(&streams,delta,layer,&world,None).unwrap();
            let mut actual = p.sample(&streams,delta,layer,&world).unwrap();
            same(&actual,&expected);
            actual.poses.clear(); actual.node_worlds.clear();
        }
        let (entries,bytes,hits,misses) = p.source_poses.work();
        assert_eq!(hits-before.2,31); assert_eq!(misses-before.3,1);
        assert!(entries<=32 && bytes<=512*1024);
    }
    // Bit-exact keys include signed zero, delta and layer presence/timing.
    for (phase,delta,layer) in [(0.0,0.0,None),(-0.0,0.0,None),(0.0,-0.0,None),
        (0.0,0.0,Some(LayerTime{absolute_tick:0.0,looping:false})),
        (0.0,0.0,Some(LayerTime{absolute_tick:-0.0,looping:false})),
        (0.0,0.0,Some(LayerTime{absolute_tick:0.0,looping:true}))] {
        let streams=stream("clip:idle",phase); let before=p.source_poses.work();
        let result=p.sample(&streams,delta,layer,&DMat4::IDENTITY.to_cols_array()).unwrap();
        same(&result,&p.sample_reference(&streams,delta,layer,&DMat4::IDENTITY.to_cols_array(),None).unwrap());
        assert_eq!(p.source_poses.work().3,before.3+1);
    }
}
#[test]
fn source_reuse_preserves_invalid_hits_failures_eviction_and_source_replacement() {
    let d=with_nodes(); let p=program(d.clone()); let world=DMat4::IDENTITY.to_cols_array();
    let streams=stream("clip:walk",3.0);p.sample(&streams,1.0,None,&world).unwrap();
    let cases=[(stream("clip:missing",3.0),1.0,None,world),(stream("clip:walk",f64::NAN),1.0,None,world),
        (stream("clip:walk",3.0),f64::INFINITY,None,world),
        (stream("clip:walk",3.0),1.0,Some(LayerTime{absolute_tick:-1.0,looping:false}),world),
        (stream("clip:walk",3.0),1.0,None,[0.0;16])];
    for (s,delta,layer,w) in cases {
        let before=p.source_poses.work().0;
        assert_eq!(p.sample(&s,delta,layer,&w).unwrap_err(),p.sample_reference(&s,delta,layer,&w,None).unwrap_err());
        assert_eq!(p.source_poses.work().0,before);
    }
    let mut changed=d;changed["nodes"][0]["pose"]["translation"]=json!([9,0,0]);let next=program(changed);
    assert_eq!(next.source_poses.work().0,0);
    assert_ne!(p.sample(&streams,1.0,None,&world).unwrap().node_worlds["node:item127"],next.sample(&streams,1.0,None,&world).unwrap().node_worlds["node:item127"]);
    for i in 10..100 { p.sample(&stream("clip:walk",i as f64),1.0,None,&world).unwrap(); }
    let before=p.source_poses.work();p.sample(&streams,1.0,None,&world).unwrap();
    assert_eq!(p.source_poses.work().3,before.3+1);
}
#[test]
fn source_reuse_never_reuses_actor_constraints_or_socket_worlds() {
    use crate::controller_constraints::{ConstraintProgram,IkTarget};
    let mut d=with_nodes();
    d["bones"][1]["pose"]["translation"]=json!([1,0,0]);
    d["bones"][2]["pose"]["translation"]=json!([1,0,0]);d["bones"][2]["parentId"]=json!("bone:joint1");
    let p=program(d.clone());let profile=json!({"version":"native-controller-constraints/1","poseSourceHash":"a".repeat(64),
        "sourceBones":d["bones"],"receiverBones":d["bones"],
        "mapping":(0..16).map(|i|json!({"sourceBoneId":format!("bone:joint{i}"),"targetBoneId":format!("bone:joint{i}"),"translationScale":1})).collect::<Vec<_>>(),
        "ik":{"rootBoneId":"bone:joint0","jointBoneId":"bone:joint1","tipBoneId":"bone:joint2","target":[1,1,0],"pole":[0,0,1],"minBend":0,"maxBend":std::f64::consts::PI,"weight":1}});
    let constraint=ConstraintProgram::parse(&serde_json::to_vec(&profile).unwrap(),&"b".repeat(64)).unwrap();
    let s=stream("clip:idle",12.0);
    for i in 0..32 {
        let world=DMat4::from_translation(DVec3::new(i as f64,0.0,0.0)).to_cols_array();
        let target=IkTarget{target:[0.5,0.5+i as f64*0.01,0.0],pole:[0.0,0.0,1.0],weight:1.0};
        same(&p.sample_constrained(&s,1.0,None,&world,&constraint,target).unwrap(),
            &p.sample_reference(&s,1.0,None,&world,Some((&constraint,target))).unwrap());
    }
    assert_eq!(p.source_poses.work().2,31);assert_eq!(p.source_poses.work().3,1);
    let invalid=IkTarget{target:[f64::NAN,0.0,0.0],pole:[0.0,0.0,1.0],weight:1.0};
    assert_eq!(p.sample_constrained(&s,1.0,None,&DMat4::IDENTITY.to_cols_array(),&constraint,invalid).unwrap_err(),
        p.sample_reference(&s,1.0,None,&DMat4::IDENTITY.to_cols_array(),Some((&constraint,invalid))).unwrap_err());
}
impl PoseProgram {
    fn sample_reference(
        &self,
        streams: &PoseStreams,
        effective_delta: f64,
        layer: Option<LayerTime>,
        actor_world: &[f64; 16],
        constraints: Option<(
            &crate::controller_constraints::ConstraintProgram,
            crate::controller_constraints::IkTarget,
        )>,
    ) -> Result<PreparedPose, String> {
        if !effective_delta.is_finite() || !(0.0..=16.0).contains(&effective_delta) {
            return Err("Controller pose effective delta".into());
        }
        let actor = affine(actor_world)?;
        let (target, target_root) =
            self.stream(&streams.target_clip, streams.target_phase, effective_delta)?;
        let (mut final_targets, root) = if let Some((id, phase, blend)) = &streams.origin {
            if !weight(*blend) {
                return Err("Controller pose crossfade weight".into());
            }
            let (origin, origin_root) = self.stream(id, *phase, effective_delta)?;
            let root = origin_root.lerp(target_root, *blend);
            (
                self.blend_layout.compose(&origin, &target, *blend)?,
                root,
            )
        } else {
            (target, target_root)
        };
        if let Some(time) = layer {
            final_targets = self.upper_layout.compose(&final_targets,
                &self.targets("clip:attack", time.absolute_tick, time.looping)?,self.layer_weight)?;
        }
        let mut poses: BTreeMap<_, _> = final_targets.into_iter().map(|t| (t.id, t.pose)).collect();
        let root_rest = &self
            .bones
            .iter()
            .find(|b| b.id == self.root_bone_id)
            .ok_or("Missing admitted root")?
            .pose;
        let root_pose = poses
            .get_mut(&self.root_bone_id)
            .ok_or("Missing sampled root")?;
        root_pose.translation[0] = root_rest.translation[0];
        root_pose.translation[2] = root_rest.translation[2];
        let (bones, socket_bone) = if let Some((profile, ik)) = constraints {
            poses = profile.apply(&self.source_hash, &self.bones, &poses, ik)?;
            (
                profile.receiver_bones(),
                profile.receiver_for_source(&self.socket.bone_id)?,
            )
        } else {
            (self.bones.as_slice(), self.socket.bone_id.as_str())
        };
        let bone_poses = bones
            .iter()
            .map(|b| (b.id.clone(), poses[&b.id].clone()))
            .collect();
        let node_poses = self
            .nodes
            .iter()
            .map(|n| (n.id.clone(), poses[&n.id].clone()))
            .collect();
        let bone_worlds = if let Some((profile,_))=constraints {profile.receiver_worlds(&bone_poses)?} else {self.bone_hierarchy.matrices(&bone_poses)?};
        let node_worlds = self.node_hierarchy.matrices(&node_poses)?;
        let socket = actor * bone_worlds[socket_bone] * self.socket_offset;
        if !socket.is_finite() || !root.is_finite() {
            return Err("Controller pose affine/root overflow".into());
        }
        Ok(PreparedPose {
            poses,
            bone_worlds,
            node_worlds,
            socket_id: self.socket.id.clone(),
            socket_world: socket.to_cols_array(),
            root_delta: [root.x, 0.0, root.z],
        })
    }
}
