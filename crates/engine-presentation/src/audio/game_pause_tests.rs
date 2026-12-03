use super::projection::AudioProjection;
use crate::read_model::ReadModel;
use ai_game_runtime::native_execution::{TickReceipt,game_pause::Clock};
use serde_json::{Value,json};
#[test]
fn game_pause_audio_projection_freezes_reanchors_and_sends_only_changed_rows() {
    let raw:Value=serde_json::from_str(include_str!("../../../../fixtures/engine/runtime/audio-control-source.json")).unwrap();
    let mut components=std::collections::BTreeMap::<String,std::collections::BTreeMap<String,ai_game_core::ComponentData>>::new();
    for row in raw["components"].as_array().unwrap() {components.entry(row[0]["object"].as_str().unwrap().into()).or_default().insert(row[0]["component"].as_str().unwrap().into(),serde_json::from_value(row[1].clone()).unwrap());}
    for object in components.values_mut(){for c in object.values_mut(){if c.component_type.as_deref()==Some("audio:voice"){c.value["playing"]=json!(true);c.value["loop"]=json!(true);}}}
    let metadata=components.keys().map(|id|(id.clone(),json!({"enabled":true}))).collect();
    let mut model=ReadModel{game_pause:Some((0,Clock::default())),failed:false,components,metadata,transforms:None,transforms3d:None};
    let mut p=AudioProjection::open(&json!({"program":{"audio":raw["audio"]}}),&model).unwrap();
    let original=model.components.clone();let mut pause=Clock{paused:true,gameplay_tick:2,route_revision:2,..Default::default()};
    for (tick,changed) in [(2,true),(3,false),(12,false),(13,true)] {
        if tick==13 {pause.paused=false;pause.route_revision=3;}
        let receipt:TickReceipt=serde_json::from_value(json!({"world":{"tick":tick,"components":[],"objects":[],"types":[]},"state":{"game_pause":pause,"inputs":{},"input_events":[],"random":0,"systems":{},"pending_events":[]}})).unwrap();
        let dirty=p.invalidated(&receipt);assert_eq!(!dirty.is_empty(),changed);model.apply(receipt).unwrap();p.apply(&model,&dirty).unwrap();let packet=p.take("session:test","revision",tick);
        assert_eq!(packet.is_some(),changed);
        if let Some(packet)=packet {let voice=&packet["voices"][0]["state"];assert_eq!(voice["anchorTick"],tick);assert_eq!(voice["positionUnits"],16000);assert_eq!(voice["playing"],!pause.paused);}
    }
    assert_eq!(model.components,original);
    let cold=AudioProjection::open(&json!({"program":{"audio":raw["audio"]}}),&model).unwrap().reset("session:restored","revision",13).unwrap();
    assert_eq!(cold["voices"][0]["state"]["positionUnits"],16000);
}
