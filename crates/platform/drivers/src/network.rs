//! Bounded native TCP worker; no game protocol, authority or World access.
use ai_game_platform_api::network::{CHUNK_BYTES, Event, NetworkPort, QUEUE_SLOTS};
use std::{
    io::{ErrorKind, Read, Write},
    net::{SocketAddr, TcpListener, TcpStream},
    sync::{
        Arc,
        atomic::{AtomicBool, AtomicU64, Ordering},
        mpsc::{self, Receiver, SyncSender, TryRecvError},
    },
    thread::{self, JoinHandle},
    time::{Duration, Instant},
};

#[derive(Debug, Clone, Copy)]
pub enum Mode {
    Listen,
    Connect,
}
#[derive(Debug)]
enum Command {
    Send(u64, Vec<u8>),
}
#[derive(Debug)]
pub struct TcpPort {
    commands: SyncSender<Command>,
    events: Receiver<Event>,
    stop: Arc<AtomicBool>,
    worker: Option<JoinHandle<()>>,
    disconnect: Arc<AtomicU64>,
}
impl TcpPort {
    pub fn open(endpoint: &str, mode: Mode) -> Result<Self, &'static str> {
        let address: SocketAddr = endpoint.parse().map_err(|_| "NETWORK_ENDPOINT")?;
        // This first transport is explicitly a trusted local/LAN development port.
        let allowed = match address.ip() {
            std::net::IpAddr::V4(ip) => ip.is_loopback() || ip.is_private(),
            std::net::IpAddr::V6(ip) => ip.is_loopback(),
        };
        if !allowed || address.port() == 0 {
            return Err("NETWORK_ENDPOINT_SCOPE");
        }
        let listener = if matches!(mode, Mode::Listen) {
            let l = TcpListener::bind(address).map_err(|_| "NETWORK_BIND")?;
            l.set_nonblocking(true).map_err(|_| "NETWORK_NONBLOCKING")?;
            Some(l)
        } else {
            None
        };
        let (commands, rx) = mpsc::sync_channel(QUEUE_SLOTS);
        let (tx, events) = mpsc::sync_channel(QUEUE_SLOTS);
        let stop = Arc::new(AtomicBool::new(false));
        let stopped = Arc::clone(&stop);
        let disconnect = Arc::new(AtomicU64::new(0));
        let disconnect_requested = Arc::clone(&disconnect);
        let worker = thread::Builder::new()
            .name("network-io".into())
            .spawn(move || run(address, listener, rx, tx, &stopped, &disconnect_requested))
            .map_err(|_| "NETWORK_WORKER")?;
        Ok(Self {
            commands,
            events,
            stop,
            worker: Some(worker),
            disconnect,
        })
    }
}
impl NetworkPort for TcpPort {
    fn poll(&mut self) -> Result<Option<Event>, &'static str> {
        match self.events.try_recv() {
            Ok(e) => Ok(Some(e)),
            Err(TryRecvError::Empty) => Ok(None),
            Err(TryRecvError::Disconnected) => Err("NETWORK_WORKER_CLOSED"),
        }
    }
    fn send(&mut self, generation: u64, bytes: Vec<u8>) -> Result<(), &'static str> {
        if self.worker.is_none() {
            return Err("NETWORK_CLOSED");
        }
        if bytes.is_empty() || bytes.len() > ai_game_platform_api::network::MAX_SEND_BYTES {
            return Err("NETWORK_SEND_LIMIT");
        }
        self.commands
            .try_send(Command::Send(generation, bytes))
            .map_err(|_| "NETWORK_BACKPRESSURE")
    }
    fn disconnect(&mut self, generation: u64) -> Result<(), &'static str> {
        if self.worker.is_none() {
            return Err("NETWORK_CLOSED");
        }
        self.disconnect.store(generation, Ordering::Release);
        Ok(())
    }
    fn close(&mut self) -> Result<(), &'static str> {
        self.stop.store(true, Ordering::Release);
        if let Some(worker) = self.worker.take() {
            worker.join().map_err(|_| "NETWORK_JOIN")?;
        }
        Ok(())
    }
}
impl Drop for TcpPort {
    fn drop(&mut self) {
        let _ = self.close();
    }
}
fn run(
    address: SocketAddr,
    listener: Option<TcpListener>,
    commands: Receiver<Command>,
    events: SyncSender<Event>,
    stop: &AtomicBool,
    disconnect: &AtomicU64,
) {
    let mut stream: Option<TcpStream> = None;
    let mut generation = 0_u64;
    let mut next_connect = Instant::now();
    let mut pending: Option<(Vec<u8>, usize)> = None;
    let mut bytes = [0_u8; CHUNK_BYTES];
    while !stop.load(Ordering::Acquire) {
        if stream.is_none() {
            let candidate = if let Some(listener) = &listener {
                listener.accept().map(|(s, _)| s)
            } else if Instant::now() >= next_connect {
                next_connect = Instant::now() + Duration::from_millis(250);
                TcpStream::connect_timeout(&address, Duration::from_millis(50))
            } else {
                Err(std::io::Error::from(ErrorKind::WouldBlock))
            };
            if let Ok(s) = candidate {
                if s.set_nonblocking(true).is_err() || s.set_nodelay(true).is_err() {
                    return;
                }
                let Some(next) = generation.checked_add(1) else {
                    return;
                };
                generation = next;
                if events.try_send(Event::Connected { generation }).is_err() {
                    return;
                }
                stream = Some(s);
            }
        }
        let mut reason = if stream.is_some() && disconnect.load(Ordering::Acquire) == generation {
            Some("NETWORK_DISCONNECTED")
        } else {
            None
        };
        if pending.is_none() {
            match commands.try_recv() {
                Ok(Command::Send(g, b)) if g == generation && stream.is_some() => {
                    pending = Some((b, 0))
                }
                Err(TryRecvError::Disconnected) => return,
                _ => {}
            }
        }
        if let Some(s) = &mut stream {
            if let Some((data, at)) = &mut pending {
                match s.write(&data[*at..]) {
                    Ok(0) => reason = Some("NETWORK_EOF"),
                    Ok(n) => {
                        *at += n;
                        if *at == data.len() {
                            pending = None;
                        }
                    }
                    Err(e) if e.kind() == ErrorKind::WouldBlock => {}
                    Err(e) if e.kind() == ErrorKind::Interrupted => {}
                    Err(_) => reason = Some("NETWORK_WRITE"),
                }
            }
            match s.read(&mut bytes) {
                Ok(0) => reason = Some("NETWORK_EOF"),
                Ok(n) => {
                    if events
                        .try_send(Event::Bytes {
                            generation,
                            bytes: bytes[..n].to_vec(),
                        })
                        .is_err()
                    {
                        return;
                    }
                }
                Err(e) if e.kind() == ErrorKind::WouldBlock => {}
                Err(e) if e.kind() == ErrorKind::Interrupted => {}
                Err(_) => reason = Some("NETWORK_READ"),
            }
        }
        if let Some(reason) = reason {
            stream = None;
            pending = None;
            if events
                .try_send(Event::Disconnected { generation, reason })
                .is_err()
            {
                return;
            }
        }
        thread::sleep(Duration::from_millis(1));
    }
}
