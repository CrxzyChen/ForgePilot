use super::*;
use ai_game_physics::{Body,Shape,Joint,JointFrame,JointKind};
#[test]
fn restored_joint_connection_requires_one_system_to_control_both_endpoints(){
    macro_rules! check{($driver:ident,$module:ident,$n:literal)=>{{
        let key=|id:&str|ComponentKey{object:id.into(),component:"fixture:transform".into()};
        let make=|connected: bool|{
            let mut world=ai_game_physics::$module::World::new([0.;$n],4).unwrap();
            for id in ["body:a","body:b"]{world.apply(&[ai_game_physics::Command::Insert(Body{id:id.into(),motion:if id=="body:a"{Motion::Fixed}else{Motion::Dynamic},position:[0.;$n],shape:Shape::Ball{radius:0.5},density:1.,restitution:0.,friction:0.5,sensor:false,memberships:1,filter:1})]).unwrap();}
            let f=JointFrame{position:vec![0.;$n],rotation:if $n==2{vec![0.]}else{vec![0.,0.,0.,1.]}};
            world.define_joints(&[Joint{id:"joint:main".into(),body1:"body:a".into(),body2:"body:b".into(),frame1:f.clone(),frame2:f,kind:JointKind::Fixed,contacts_enabled:false}]).unwrap();
            if !connected{world.apply(&[ai_game_physics::Command::JointConnected{id:"joint:main".into(),connected:false}]).unwrap();}
            $driver::new(world,vec![("body:a".into(),key("body:a")),("body:b".into(),key("body:b"))]).unwrap()
        };
        let source=make(true);let definition=source.restore_definition().unwrap();let mut candidate=make(false);candidate.world.step(0).unwrap();
        assert!(definition.validate_restore_authority(&candidate,&[]).is_err());
        let system=|keys:Vec<ComponentKey>|NativeSystem{id:"fixture:system".into(),module:"fixture:module".into(),export:"run".into(),writable:Rc::new(keys.into_iter().collect()),object_namespace:Some("body".into())};
        assert!(definition.validate_restore_authority(&candidate,&[system(vec![key("body:a")]),system(vec![key("body:b")])]).is_err());
        definition.validate_restore_authority(&candidate,&[system(vec![key("body:a"),key("body:b")])]).unwrap();
        // A trusted cold source may start disconnected; that unchanged state is valid.
        make(false).restore_definition().unwrap().validate_restore_authority(&candidate,&[]).unwrap();
    }}}
    check!(PhysicsSystem2,two,2);check!(PhysicsSystem3,three,3);
}
