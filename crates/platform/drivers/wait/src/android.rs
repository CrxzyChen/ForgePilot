//! The Android render-command queue must park on an empty FIFO. Its large
//! inline messages exposed indefinite slot-stamp spinning in sync_channel on
//! the ARM64 Android emulator. One lock covers publication and disconnection.
use super::ReceiveError;
use std::{
    cell::Cell,
    collections::VecDeque,
    marker::PhantomData,
    sync::{
        Arc, Condvar, Mutex,
        mpsc::{TryRecvError, TrySendError},
    },
    time::Instant,
};

#[derive(Debug)]
struct Queue<T> {
    messages: VecDeque<T>,
    capacity: usize,
    senders: usize,
    receiver_alive: bool,
}

#[derive(Debug)]
struct Shared<T> {
    queue: Mutex<Queue<T>>,
    readable: Condvar,
}

#[derive(Debug)]
pub(super) struct SyncSender<T>(Arc<Shared<T>>);

#[derive(Debug)]
pub(super) struct Receiver<T> {
    shared: Arc<Shared<T>>,
    single_consumer: PhantomData<Cell<()>>,
}

pub(super) fn sync_channel<T>(capacity: usize) -> (SyncSender<T>, Receiver<T>) {
    let shared = Arc::new(Shared {
        queue: Mutex::new(Queue {
            messages: VecDeque::with_capacity(capacity),
            capacity,
            senders: 1,
            receiver_alive: true,
        }),
        readable: Condvar::new(),
    });
    (
        SyncSender(shared.clone()),
        Receiver {
            shared,
            single_consumer: PhantomData,
        },
    )
}

impl<T> Clone for SyncSender<T> {
    fn clone(&self) -> Self {
        self.0.queue.lock().expect("deadline queue").senders += 1;
        Self(self.0.clone())
    }
}

impl<T> Drop for SyncSender<T> {
    fn drop(&mut self) {
        let mut queue = self.0.queue.lock().expect("deadline queue");
        queue.senders -= 1;
        if queue.senders == 0 {
            self.0.readable.notify_one();
        }
    }
}

impl<T> SyncSender<T> {
    pub(super) fn try_send(&self, value: T) -> Result<(), TrySendError<T>> {
        let mut queue = self.0.queue.lock().expect("deadline queue");
        if !queue.receiver_alive {
            return Err(TrySendError::Disconnected(value));
        }
        if queue.messages.len() == queue.capacity {
            return Err(TrySendError::Full(value));
        }
        queue.messages.push_back(value);
        self.0.readable.notify_one();
        Ok(())
    }
}

impl<T> Queue<T> {
    fn receive(&mut self) -> Result<T, TryRecvError> {
        self.messages.pop_front().ok_or(if self.senders == 0 {
            TryRecvError::Disconnected
        } else {
            TryRecvError::Empty
        })
    }
}

impl<T> Receiver<T> {
    pub(super) fn try_recv(&self) -> Result<T, TryRecvError> {
        self.shared.queue.lock().expect("deadline queue").receive()
    }

    pub(super) fn recv_deadline(&self, deadline: Instant) -> Result<T, ReceiveError> {
        let mut queue = self.shared.queue.lock().expect("deadline queue");
        loop {
            match queue.receive() {
                Ok(value) => return Ok(value),
                Err(TryRecvError::Disconnected) => return Err(ReceiveError::Disconnected),
                Err(TryRecvError::Empty) => {}
            }
            let now = Instant::now();
            if now >= deadline {
                return Err(ReceiveError::Timeout);
            }
            (queue, _) = self
                .shared
                .readable
                .wait_timeout(queue, deadline - now)
                .expect("deadline wait");
        }
    }
}

impl<T> Drop for Receiver<T> {
    fn drop(&mut self) {
        // A queued command can own another sender. Run its destructor unlocked.
        let retired = {
            let mut queue = self.shared.queue.lock().expect("deadline queue");
            queue.receiver_alive = false;
            std::mem::take(&mut queue.messages)
        };
        drop(retired);
    }
}
