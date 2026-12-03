use super::network::{Mode, TcpPort};
use ai_game_platform_api::network::{Event, MAX_SEND_BYTES, NetworkPort};
use std::{
    net::TcpListener,
    thread,
    time::{Duration, Instant},
};
fn endpoint() -> String {
    let l = TcpListener::bind("127.0.0.1:0").unwrap();
    l.local_addr().unwrap().to_string()
}
fn next(port: &mut TcpPort) -> Event {
    let deadline = Instant::now() + Duration::from_secs(3);
    loop {
        if let Some(e) = port.poll().unwrap() {
            return e;
        }
        assert!(Instant::now() < deadline, "socket completion deadline");
        thread::sleep(Duration::from_millis(1));
    }
}
#[test]
fn native_tcp_moves_partial_bytes_and_releases_listener_on_close() {
    let endpoint = endpoint();
    let mut server = TcpPort::open(&endpoint, Mode::Listen).unwrap();
    let mut client = TcpPort::open(&endpoint, Mode::Connect).unwrap();
    let Event::Connected { generation: g } = next(&mut client) else {
        panic!()
    };
    assert!(matches!(next(&mut server), Event::Connected { .. }));
    let bytes: Vec<u8> = (0..12000).map(|n| (n % 251) as u8).collect();
    client.send(g, bytes.clone()).unwrap();
    let mut received = vec![];
    while received.len() < bytes.len() {
        let Event::Bytes { bytes, .. } = next(&mut server) else {
            panic!()
        };
        received.extend(bytes);
    }
    assert_eq!(received, bytes);
    assert!(client.send(g, vec![0; MAX_SEND_BYTES + 1]).is_err());
    client.close().unwrap();
    server.close().unwrap();
    let listener = TcpListener::bind(endpoint).unwrap();
    drop(listener);
    assert!(server.send(g, vec![1]).is_err());
}
#[test]
fn native_tcp_reconnects_with_new_generation_and_rejects_public_or_named_endpoints() {
    for address in [
        "example.com:80",
        "0.0.0.0:8080",
        "8.8.8.8:443",
        "127.0.0.1:0",
    ] {
        assert!(TcpPort::open(address, Mode::Connect).is_err());
    }
    let endpoint = endpoint();
    let mut server = TcpPort::open(&endpoint, Mode::Listen).unwrap();
    let mut client = TcpPort::open(&endpoint, Mode::Connect).unwrap();
    assert!(matches!(
        next(&mut server),
        Event::Connected { generation: 1 }
    ));
    assert!(matches!(
        next(&mut client),
        Event::Connected { generation: 1 }
    ));
    client.disconnect(1).unwrap();
    let mut new = false;
    for _ in 0..3 {
        if matches!(next(&mut client), Event::Connected { generation: 2 }) {
            new = true;
            break;
        }
    }
    assert!(new);
    server.close().unwrap();
    client.close().unwrap();
}
#[test]
fn native_tcp_close_joins_even_when_send_queue_is_full() {
    let endpoint = endpoint();
    let mut server = TcpPort::open(&endpoint, Mode::Listen).unwrap();
    let mut client = TcpPort::open(&endpoint, Mode::Connect).unwrap();
    let Event::Connected { generation } = next(&mut client) else {
        panic!()
    };
    let _ = next(&mut server);
    let mut bounded = false;
    for _ in 0..1000 {
        if client.send(generation, vec![0; MAX_SEND_BYTES]).is_err() {
            bounded = true;
            break;
        }
    }
    assert!(bounded);
    client.close().unwrap();
    server.close().unwrap();
    assert!(client.close().is_ok());
}
