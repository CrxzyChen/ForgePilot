use super::*;
use serde_json::json;
use std::{
    collections::VecDeque,
    sync::{Arc, Mutex},
};
#[derive(Default)]
struct Io {
    events: VecDeque<Event>,
    sent: Vec<Vec<u8>>,
    disconnects: Vec<u64>,
    closed: bool,
}
struct Port(Arc<Mutex<Io>>);
impl NetworkPort for Port {
    fn poll(&mut self) -> Result<Option<Event>, &'static str> {
        Ok(self.0.lock().unwrap().events.pop_front())
    }
    fn send(&mut self, _: u64, b: Vec<u8>) -> Result<(), &'static str> {
        self.0.lock().unwrap().sent.push(b);
        Ok(())
    }
    fn disconnect(&mut self, g: u64) -> Result<(), &'static str> {
        self.0.lock().unwrap().disconnects.push(g);
        Ok(())
    }
    fn close(&mut self) -> Result<(), &'static str> {
        self.0.lock().unwrap().closed = true;
        Ok(())
    }
}
fn definition() -> Definition {
    serde_json::from_value(json!({"version":VERSION,"authority_system":"game:net","client_system":"game:net","fields":[{"id":"state:x","kind":"number","initial":0}],"intents":[{"id":"intent:x","kind":"number","initial":0}]})).unwrap()
}
fn session(role: Role) -> (Session, Arc<Mutex<Io>>) {
    let io = Arc::new(Mutex::new(Io::default()));
    let config = Configuration {
        version: VERSION.into(),
        role,
        endpoint: "127.0.0.1:34567".into(),
        session: "test".into(),
        token: "fixture-token-0001".into(),
    };
    let s = Session::open(
        config,
        definition(),
        "revision",
        if role == Role::Authority {
            "authority"
        } else {
            "client"
        },
        Box::new(Port(Arc::clone(&io))),
    )
    .unwrap();
    (s, io)
}
fn bytes(io: &Arc<Mutex<Io>>, generation: u64, value: serde_json::Value) {
    let b = serde_json::to_vec(&value).unwrap();
    let mut frame = (b.len() as u32).to_be_bytes().to_vec();
    frame.extend(b);
    io.lock().unwrap().events.push_back(Event::Bytes {
        generation,
        bytes: frame,
    });
}
fn connected(s: &mut Session, io: &Arc<Mutex<Io>>, g: u64) {
    io.lock()
        .unwrap()
        .events
        .push_back(Event::Connected { generation: g });
    s.poll(0).unwrap();
}
fn welcome(s: &mut Session, io: &Arc<Mutex<Io>>, g: u64) {
    bytes(
        io,
        g,
        json!({"kind":"welcome","version":VERSION,"project":s.project,"session":"test","token":"fixture-token-0001","epoch":format!("authority:{g}"),"nonce":format!("client:{g}")}),
    );
    assert!(matches!(
        s.poll(1).unwrap().as_slice(),
        [Incoming::Connected { .. }]
    ));
}
#[test]
fn protocol_framing_hello_permissions_and_retirement() {
    let (mut server, a) = session(Role::Authority);
    let (mut client, b) = session(Role::Client);
    connected(&mut server, &a, 1);
    connected(&mut client, &b, 1);
    let hello = b.lock().unwrap().sent.pop().unwrap();
    for chunk in hello.chunks(3) {
        a.lock().unwrap().events.push_back(Event::Bytes {
            generation: 1,
            bytes: chunk.to_vec(),
        });
        server.poll(1).unwrap();
    }
    assert!(server.connected());
    let welcome = a.lock().unwrap().sent.pop().unwrap();
    b.lock().unwrap().events.push_back(Event::Bytes {
        generation: 1,
        bytes: welcome,
    });
    assert_eq!(client.poll(2).unwrap().len(), 1);
    assert!(
        client
            .submit(Outgoing::Snapshot {
                tick: 0,
                values: definition().initial()
            })
            .is_err()
    );
    server
        .submit(Outgoing::Snapshot {
            tick: 2,
            values: definition().initial(),
        })
        .unwrap();
    let data = a.lock().unwrap().sent.pop().unwrap();
    b.lock().unwrap().events.push_back(Event::Bytes {
        generation: 1,
        bytes: data,
    });
    assert!(matches!(
        client.poll(3).unwrap().as_slice(),
        [Incoming::Snapshot { sequence: 1, .. }]
    ));
    server.close().unwrap();
    client.close().unwrap();
    assert!(a.lock().unwrap().closed && b.lock().unwrap().closed);
}
#[test]
fn protocol_rejects_loss_order_duplicates_epoch_role_types_and_unknown_fields() {
    let mutations: Vec<(&str, serde_json::Value)> = vec![
        ("sequence", json!(2)),
        ("sequence", json!(0)),
        ("epoch", json!("authority:0")),
        ("values", json!({"state:unknown":1})),
        ("values", json!({"state:x":"wrong"})),
        ("kind", json!("intents")),
        ("unknown", json!(true)),
        ("tick", json!(-1)),
    ];
    for (key, value) in mutations {
        let (mut c, io) = session(Role::Client);
        connected(&mut c, &io, 1);
        welcome(&mut c, &io, 1);
        let mut packet = json!({"kind":"snapshot","epoch":"authority:1","sequence":1,"tick":1,"values":{"state:x":1}});
        packet[key] = value;
        bytes(&io, 1, packet);
        c.poll(2).unwrap();
        assert!(!c.connected());
        assert_eq!(c.work.rejected, 1);
        assert_eq!(io.lock().unwrap().disconnects, vec![1]);
    }
    let (mut c, io) = session(Role::Client);
    connected(&mut c, &io, 1);
    welcome(&mut c, &io, 1);
    let packet = json!({"kind":"snapshot","epoch":"authority:1","sequence":1,"tick":1,"values":{"state:x":1}});
    bytes(&io, 1, packet.clone());
    assert_eq!(c.poll(2).unwrap().len(), 1);
    bytes(&io, 1, packet);
    c.poll(3).unwrap();
    assert!(!c.connected());
}
#[test]
fn protocol_reconnect_challenge_rejects_old_welcome_and_old_transport() {
    let (mut c, io) = session(Role::Client);
    connected(&mut c, &io, 1);
    welcome(&mut c, &io, 1);
    connected(&mut c, &io, 2);
    bytes(&io, 1, json!({"kind":"snapshot"}));
    assert!(c.poll(1).unwrap().is_empty());
    bytes(
        &io,
        2,
        json!({"kind":"welcome","version":VERSION,"project":c.project,"session":"test","token":"fixture-token-0001","epoch":"authority:1","nonce":"client:1"}),
    );
    c.poll(2).unwrap();
    assert!(!c.connected());
    connected(&mut c, &io, 3);
    welcome(&mut c, &io, 3);
    assert_eq!(c.generation, 2);
    assert_eq!(c.receive_sequence, 0);
    bytes(
        &io,
        3,
        json!({"kind":"snapshot","epoch":"authority:1","sequence":1,"tick":1,"values":{"state:x":1}}),
    );
    c.poll(3).unwrap();
    assert!(!c.connected());
}
#[test]
fn protocol_bounds_malformed_length_credentials_and_slow_handshake() {
    for b in [
        vec![0, 0, 0, 0],
        (MAX_FRAME as u32 + 1).to_be_bytes().to_vec(),
        vec![0, 0, 0, 1, 0xff],
    ] {
        let (mut s, io) = session(Role::Authority);
        connected(&mut s, &io, 1);
        io.lock().unwrap().events.push_back(Event::Bytes {
            generation: 1,
            bytes: b,
        });
        s.poll(1).unwrap();
        assert_eq!(s.work.rejected, 1);
    }
    let (mut s, io) = session(Role::Authority);
    connected(&mut s, &io, 1);
    bytes(
        &io,
        1,
        json!({"kind":"hello","version":VERSION,"project":s.project,"session":"test","token":"wrong","nonce":"n"}),
    );
    s.poll(1).unwrap();
    assert!(!s.connected());
    assert_eq!(s.work.rejected, 1);
    connected(&mut s, &io, 2);
    s.poll(3001).unwrap();
    assert_eq!(s.work.rejected, 2);
}

#[test]
fn protocol_idle_heartbeat_and_pump_budget_are_enforced() {
    let (mut c, io) = session(Role::Client);
    connected(&mut c, &io, 1);
    welcome(&mut c, &io, 1);
    c.poll(501).unwrap();
    let frame = io.lock().unwrap().sent.pop().unwrap();
    assert_eq!(
        serde_json::from_slice::<serde_json::Value>(&frame[4..]).unwrap()["kind"],
        "heartbeat"
    );
    bytes(&io, 1, json!({"kind":"heartbeat","epoch":"authority:1"}));
    c.poll(1000).unwrap();
    c.poll(3999).unwrap();
    assert!(c.connected());
    c.poll(4001).unwrap();
    assert!(!c.connected());
    let (mut c, io) = session(Role::Client);
    connected(&mut c, &io, 1);
    welcome(&mut c, &io, 1);
    let body = serde_json::to_vec(&json!({"kind":"heartbeat","epoch":"authority:1"})).unwrap();
    let mut frame = (body.len() as u32).to_be_bytes().to_vec();
    frame.extend(body);
    io.lock().unwrap().events.push_back(Event::Bytes {
        generation: 1,
        bytes: frame.repeat(33),
    });
    c.poll(2).unwrap();
    assert!(!c.connected());
    assert_eq!(c.work.rejected, 1);
    let (mut s, io) = session(Role::Authority);
    connected(&mut s, &io, 1);
    bytes(
        &io,
        1,
        json!({"kind":"hello","version":VERSION,"project":s.project,"session":"test","token":"fixture-token-0001","nonce":"n"}),
    );
    s.poll(1).unwrap();
    assert_eq!(
        s.submit(Outgoing::Snapshot {
            tick: MAX_SEQUENCE + 1,
            values: definition().initial()
        }),
        Err("NETWORK_TICK_LIMIT")
    );
}
