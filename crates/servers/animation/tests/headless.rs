use ai_game_animation::{animation_hierarchy::{Node,world_matrices},animation_instance::{Clip,Instance,sample_instance}};
use serde_json::json;

#[test]
#[ignore = "requires neutral cross-language fixture"]
fn neutral_crossfades_and_skin_palettes_match_typescript() {
    use ai_game_animation::{animation_instance::sample_crossfade,animation_hierarchy::{Pose,Binding,skin_palette}};
    use std::collections::BTreeMap;
    let fixture:serde_json::Value=serde_json::from_slice(&std::fs::read(std::env::var("R10_ANIMATION_CORE_FIXTURE").unwrap()).unwrap()).unwrap();
    assert_eq!(fixture["cases"].as_array().unwrap().len(),12);
    for case in fixture["cases"].as_array().unwrap() {
        let source=&case["source"];let state=&case["state"];
        let nodes:Vec<Node>=serde_json::from_value(source["nodes"].clone()).unwrap();
        let bones:Vec<Node>=source["skeletons"].as_array().unwrap().iter().flat_map(|s|serde_json::from_value::<Vec<Node>>(s["bones"].clone()).unwrap()).collect();
        let clips:Vec<Clip>=serde_json::from_value(source["clips"].clone()).unwrap();
        let (_,poses)=sample_crossfade(source["animationId"].as_str().unwrap(),source["ticksPerSecond"].as_u64().unwrap(),
            &serde_json::from_value(state["transition"]["blend"].clone()).unwrap(),&clips,&nodes,&bones,case["tick"].as_u64().unwrap()).unwrap();
        for expected in case["expected"].as_array().unwrap() {
            let target:Pose=serde_json::from_value(expected["pose"].clone()).unwrap();
            let actual=&poses[expected["id"].as_str().unwrap()];
            for (a,b) in actual.translation.iter().chain(&actual.rotation).chain(&actual.scale).zip(target.translation.iter().chain(&target.rotation).chain(&target.scale)) {
                assert!((a-b).abs()<1e-12);
            }
        }
        for expected in case["palettes"].as_array().unwrap() {
            let skin=source["skins"].as_array().unwrap().iter().find(|s|s["id"]==expected["skinId"]).unwrap();
            let skeleton=source["skeletons"].as_array().unwrap().iter().find(|s|s["id"]==skin["skeletonId"]).unwrap();
            let bones:Vec<Node>=serde_json::from_value(skeleton["bones"].clone()).unwrap();
            let selected:BTreeMap<_,_>=bones.iter().map(|n|(n.id.clone(),poses[&n.id].clone())).collect();
            let world=world_matrices(&bones,&selected).unwrap();
            let bindings:Vec<Binding>=serde_json::from_value(skin["bindings"].clone()).unwrap();
            let actual=skin_palette(&world,&serde_json::from_value(skin["bindMatrix"].clone()).unwrap(),&bindings,skin["bindingMode"].as_str().unwrap_or("rest-pose")).unwrap();
            let reference:BTreeMap<String,[f64;16]>=serde_json::from_value(expected["values"].clone()).unwrap();
            assert_eq!(actual.len(),reference.len());
            for (id,matrix) in actual {for (a,b) in matrix.iter().zip(reference[&id]) {assert!((a-b).abs()<1e-10);}}
        }
    }
}

#[test]
fn independent_clocks_pause_loop_and_invalid_identity_without_a_device() {
    let nodes:Vec<Node> = serde_json::from_value(json!([
        {"id":"node:root","parentId":null,"pose":{"translation":[0,0,0],"rotation":[0,0,0,1],"scale":[1,1,1]}},
        {"id":"node:child","parentId":"node:root","pose":{"translation":[0,2,0],"rotation":[0,0,0,1],"scale":[1,1,1]}}
    ])).unwrap();
    let clip:Clip = serde_json::from_value(json!({"id":"clip:move","durationTicks":60,"tracks":[
        {"id":"track:move","target":{"kind":"node","id":"node:root"},"path":"translation","interpolation":"LINEAR","keys":[
            {"id":"key:start","tick":0,"value":[0,0,0]}, {"id":"key:end","tick":60,"value":[6,0,0]}
        ]}
    ]})).unwrap();
    let base=json!({"schemaVersion":"1.0.0","instanceId":"animation-instance:a","animationId":"animation:test",
        "clipId":"clip:move","simulationTicksPerSecond":60,"anchorTick":0,"positionTick":0,"speed":{"numerator":1,"denominator":1},"playing":true,"loop":true});
    for tick in [0,8,30,60,73] {
        for paused in [false,true] {
            let mut state=base.clone(); state["playing"]=(!paused).into();
            if paused {state["instanceId"]="animation-instance:b".into();state["positionTick"]=15.into();}
            let state:Instance=serde_json::from_value(state).unwrap();
            let (time,poses)=sample_instance("animation:test",60,&state,&clip,&nodes,&[],tick).unwrap();
            let expected=if paused {15.0} else {(tick%60) as f64};
            assert_eq!(time,expected);
            let world=world_matrices(&nodes,&poses).unwrap();
            assert!((world["node:child"].w_axis.x-expected/10.0).abs()<1e-12);
            assert_eq!(world["node:child"].w_axis.y,2.0);
        }
    }
    let mut invalid=base.clone();invalid["animationId"]="animation:other".into();
    assert!(sample_instance("animation:test",60,&serde_json::from_value(invalid).unwrap(),&clip,&nodes,&[],8).is_err());
    let mut invalid=base;invalid["speed"]["denominator"]=0.into();
    assert!(sample_instance("animation:test",60,&serde_json::from_value(invalid).unwrap(),&clip,&nodes,&[],8).is_err());
}
