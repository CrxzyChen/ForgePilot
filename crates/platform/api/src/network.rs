//! Byte transport only. Implementations own sockets and bounded I/O workers.
pub const CHUNK_BYTES: usize = 4096;
pub const QUEUE_SLOTS: usize = 32;
pub const MAX_SEND_BYTES: usize = 16 * 1024 + 4;
#[derive(Debug)]
pub enum Event {
    Connected {
        generation: u64,
    },
    Bytes {
        generation: u64,
        bytes: Vec<u8>,
    },
    Disconnected {
        generation: u64,
        reason: &'static str,
    },
}
pub trait NetworkPort: Send {
    fn poll(&mut self) -> Result<Option<Event>, &'static str>;
    fn send(&mut self, generation: u64, bytes: Vec<u8>) -> Result<(), &'static str>;
    fn disconnect(&mut self, generation: u64) -> Result<(), &'static str>;
    fn close(&mut self) -> Result<(), &'static str>;
}
