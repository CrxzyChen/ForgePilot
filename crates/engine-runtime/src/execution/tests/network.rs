use super::{open, source};
use ai_game_core::network::{Definition, Incoming, Outgoing, Role};
use serde_json::json;
fn definition() -> Definition {
    serde_json::from_value(json!({"version":"network-session/1","authority_system":"fixture:movement","client_system":"fixture:movement","fields":[{"id":"state:x","kind":"number","initial":0}],"intents":[{"id":"intent:move","kind":"number","initial":0}]})).unwrap()
}
#[test]
fn network_authority_and_client_use_real_sdk_with_tick_commit() {
    let mut server = open(&source(
        "exports.movement={onFixedUpdate(c){let x=c.network.read('state:x');for(const m of c.network.messages())x+=m.value;c.network.publish('state:x',x);c.setState(c.network.status());}};",
    ));
    let mut client = open(&source(
        "exports.movement={onFixedUpdate(c){c.writeField('fixture:actor','instance:transform','/position/x',c.network.read('state:x'));if(c.tick===0)c.network.send('intent:move',7);}};",
    ));
    server.bind_network(definition(), Role::Authority).unwrap();
    client.bind_network(definition(), Role::Client).unwrap();
    for s in [&mut server, &mut client] {
        s.accept_network(vec![Incoming::Connected { generation: 1 }])
            .unwrap();
    }
    client.advance(&[]).unwrap();
    let Some(Outgoing::Intents { tick, values }) = client.take_network_output() else {
        panic!("committed intent");
    };
    server
        .accept_network(vec![Incoming::Intents {
            generation: 1,
            sequence: 1,
            tick,
            values,
        }])
        .unwrap();
    server.advance(&[]).unwrap();
    let Some(Outgoing::Snapshot { tick, values }) = server.take_network_output() else {
        panic!("committed snapshot");
    };
    assert_eq!(values["state:x"], 7);
    client
        .accept_network(vec![Incoming::Snapshot {
            generation: 1,
            sequence: 1,
            tick,
            values,
        }])
        .unwrap();
    let receipt = client.advance(&[]).unwrap();
    assert!(!receipt.world.components.is_empty());
    let checkpoint = client.diagnostic_checkpoint();
    let transform = &checkpoint
        .components
        .iter()
        .find(|(k, _)| k.object == "fixture:actor" && k.component == "instance:transform")
        .unwrap()
        .1
        .value;
    assert_eq!(transform["position"]["x"].as_f64(), Some(7.0));
    server.advance(&[]).unwrap();
    assert!(
        server.take_network_output().is_none(),
        "unchanged state has no output"
    );
    assert_eq!(
        server.capture_save(None).unwrap_err().code,
        "NETWORK_ONLINE_PERSISTENCE"
    );
}
#[test]
fn network_failed_tick_discards_output_and_preserves_world() {
    let mut s = open(&source(
        "exports.movement={onFixedUpdate(c){c.network.publish('state:x',9);c.writeField('fixture:actor','instance:transform','/position/x',99);throw Error('rollback');}};",
    ));
    s.bind_network(definition(), Role::Authority).unwrap();
    s.accept_network(vec![Incoming::Connected { generation: 1 }])
        .unwrap();
    let before = s.diagnostic_checkpoint();
    assert!(s.advance(&[]).is_err());
    assert_eq!(s.tick(), 0);
    assert_eq!(s.diagnostic_checkpoint(), before);
    assert!(s.take_network_output().is_none());
    assert!(s.advance(&[]).is_err());
}
#[test]
fn network_permissions_generation_and_scope_cannot_be_bypassed() {
    for code in [
        "c.network.publish('state:x',2)",
        "c.network.send('intent:unknown',2)",
        "c.requestSave('online')",
    ] {
        let mut p = source(&format!(
            "exports.movement={{onFixedUpdate(c){{{code};}}}};"
        ));
        p["persistence"] = json!("native-persistence-mailbox/1");
        let mut s = open(&p);
        s.bind_network(definition(), Role::Client).unwrap();
        s.accept_network(vec![Incoming::Connected { generation: 1 }])
            .unwrap();
        assert!(s.advance(&[]).is_err());
        assert!(s.take_network_output().is_none());
    }
    let mut p = source(
        "let saved;exports.movement={onFixedUpdate(c){saved=c.network.status;}};exports.check={onFixedUpdate(){saved();}};",
    );
    let mut second = p["systems"][0].clone();
    second["id"] = json!("fixture:check");
    second["export"] = json!("check");
    p["systems"].as_array_mut().unwrap().push(second);
    let mut s = open(&p);
    s.bind_network(definition(), Role::Client).unwrap();
    assert!(s.advance(&[]).is_err());
    let mut s = open(&source("exports.movement={};"));
    s.bind_network(definition(), Role::Client).unwrap();
    s.accept_network(vec![Incoming::Connected { generation: 2 }])
        .unwrap();
    assert!(
        s.accept_network(vec![Incoming::Snapshot {
            generation: 1,
            sequence: 1,
            tick: 0,
            values: definition().initial()
        }])
        .is_err()
    );
    assert!(s.advance(&[]).is_err());
}
#[test]
fn network_reconnect_resets_client_copy_and_never_changes_role() {
    let mut s = open(&source(
        "exports.movement={onFixedUpdate(c){c.setState({value:c.network.read('state:x'),...c.network.status()});}};",
    ));
    s.bind_network(definition(), Role::Client).unwrap();
    s.accept_network(vec![
        Incoming::Connected { generation: 1 },
        Incoming::Snapshot {
            generation: 1,
            sequence: 1,
            tick: 50,
            values: [("state:x".into(), json!(8))].into(),
        },
    ])
    .unwrap();
    s.advance(&[]).unwrap();
    s.accept_network(vec![
        Incoming::Disconnected { generation: 1 },
        Incoming::Connected { generation: 2 },
    ])
    .unwrap();
    let receipt = s.advance(&[]).unwrap();
    assert_eq!(receipt.state.systems["fixture:movement"]["value"], 0);
    assert_eq!(receipt.state.systems["fixture:movement"]["role"], "client");
    assert_eq!(receipt.state.systems["fixture:movement"]["generation"], 2);
    assert!(s.bind_network(definition(), Role::Authority).is_err());
}
