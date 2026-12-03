//! The existing single bounded storage/preparation owner. Jobs carry owned data.
use std::{
    sync::mpsc::{self, Receiver, SyncSender, TryRecvError},
    thread::{self, JoinHandle},
};

/// A detached host operation. Runtime preparation remains in its implementation;
/// Storage owns admission, execution order, completion delivery and shutdown.
pub trait StorageJob: Send + 'static {
    type Context: Send + 'static;
    type Completion: Send + 'static;
    fn execute(self, context: &Self::Context) -> Self::Completion;
}
pub struct StorageServer<W: StorageJob> {
    sender: Option<SyncSender<W>>,
    receiver: Receiver<W::Completion>,
    thread: Option<JoinHandle<()>>,
    busy: bool,
}
impl<W: StorageJob> std::fmt::Debug for StorageServer<W> {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("StorageServer")
            .field("busy", &self.busy)
            .field("closed", &self.sender.is_none())
            .finish_non_exhaustive()
    }
}
impl<W: StorageJob> StorageServer<W> {
    pub fn start(wake: Box<dyn Fn() + Send>, options: W::Context) -> Result<Self, String> {
        let (sender, jobs) = mpsc::sync_channel::<W>(1);
        let (output, receiver) = mpsc::sync_channel(1);
        let thread = thread::Builder::new()
            .name("native-storage-prepare".into())
            .spawn(move || {
                // Drop the sender before the final wake even if serialization panics.
                let result = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
                    while let Ok(job) = jobs.recv() {
                        let completion = job.execute(&options);
                        if output.send(completion).is_err() {
                            break;
                        }
                        wake();
                    }
                }));
                drop(output);
                wake();
                if let Err(payload) = result {
                    std::panic::resume_unwind(payload);
                }
            })
            .map_err(|e| e.to_string())?;
        Ok(Self {
            sender: Some(sender),
            receiver,
            thread: Some(thread),
            busy: false,
        })
    }
    pub fn submit(&mut self, job: W) -> Result<(), String> {
        if self.busy {
            return Err("NATIVE_SAVE_IO_BUSY".into());
        }
        self.sender
            .as_ref()
            .ok_or("NATIVE_SAVE_IO_CLOSED")?
            .try_send(job)
            .map_err(|_| "NATIVE_SAVE_IO_UNAVAILABLE")?;
        self.busy = true;
        Ok(())
    }
    pub fn poll(&mut self) -> Result<Option<W::Completion>, String> {
        if !self.busy {
            return Ok(None);
        }
        match self.receiver.try_recv() {
            Ok(result) => {
                self.busy = false;
                Ok(Some(result))
            }
            Err(TryRecvError::Empty) => Ok(None),
            Err(TryRecvError::Disconnected) => {
                self.busy = false;
                Err("NATIVE_SAVE_IO_EXIT".into())
            }
        }
    }
    pub fn close(&mut self) -> Result<(), String> {
        self.sender.take();
        self.thread.take().map_or(Ok(()), |t| {
            t.join().map_err(|_| "NATIVE_SAVE_IO_PANIC".into())
        })
    }
}
impl<W: StorageJob> Drop for StorageServer<W> {
    fn drop(&mut self) {
        let _ = self.close();
    }
}
