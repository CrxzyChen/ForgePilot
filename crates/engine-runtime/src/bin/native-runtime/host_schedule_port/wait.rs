//! OS waiting only; the pure scheduler still owns every admission decision.
use std::{sync::mpsc, time::Duration};

pub(crate) fn receive<T>(
    input: &mpsc::Receiver<T>,
    deadline: Option<Duration>,
) -> Result<T, mpsc::RecvTimeoutError> {
    match deadline {
        None => input
            .recv()
            .map_err(|_| mpsc::RecvTimeoutError::Disconnected),
        Some(duration) => {
            // Windows channel timeouts do not use std's high-resolution sleep.
            // Input is read by the existing bounded reader thread. A queued
            // command wins both before and after this one deadline wait.
            #[cfg(windows)]
            return receive_after_wait(input, duration, std::thread::sleep);
            #[cfg(not(windows))]
            input.recv_timeout(duration)
        }
    }
}

#[cfg(any(windows, test))]
fn receive_after_wait<T>(
    input: &mpsc::Receiver<T>,
    duration: Duration,
    sleep: impl FnOnce(Duration),
) -> Result<T, mpsc::RecvTimeoutError> {
    match input.try_recv() {
        Ok(command) => return Ok(command),
        Err(mpsc::TryRecvError::Disconnected) => return Err(mpsc::RecvTimeoutError::Disconnected),
        Err(mpsc::TryRecvError::Empty) => {}
    }
    // No polling loop and no new thread: never request a control wait longer
    // than one existing tick period. OS scheduling may still delay wakeup.
    sleep(duration.min(Duration::from_nanos(
        ai_game_runtime::host_schedule::PERIOD_NS as u64,
    )));
    input.try_recv().map_err(|error| match error {
        mpsc::TryRecvError::Empty => mpsc::RecvTimeoutError::Timeout,
        mpsc::TryRecvError::Disconnected => mpsc::RecvTimeoutError::Disconnected,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn queued_command_avoids_sleep() {
        let (send, input) = mpsc::sync_channel(8);
        send.send("pause").unwrap();
        assert_eq!(
            receive_after_wait(&input, Duration::from_secs(1), |_| panic!("queued command")),
            Ok("pause")
        );
    }

    #[test]
    fn command_during_wait_precedes_timeout() {
        let (send, input) = mpsc::sync_channel(8);
        assert_eq!(
            receive_after_wait(&input, Duration::from_millis(2), |duration| {
                assert_eq!(duration, Duration::from_millis(2));
                send.send("pause").unwrap();
                send.send("reset").unwrap();
            }),
            Ok("pause")
        );
        assert_eq!(input.try_recv(), Ok("reset"));
    }

    #[test]
    fn disconnect_avoids_sleep() {
        let (send, input) = mpsc::sync_channel::<()>(8);
        drop(send);
        assert_eq!(
            receive_after_wait(&input, Duration::from_secs(1), |_| panic!("closed input")),
            Err(mpsc::RecvTimeoutError::Disconnected)
        );
        assert_eq!(
            receive(&input, None),
            Err(mpsc::RecvTimeoutError::Disconnected)
        );
    }

    #[test]
    fn empty_wake_rechecks_core_and_caps_sleep() {
        let (_send, input) = mpsc::sync_channel::<()>(8);
        let mut sleeps = 0;
        assert_eq!(
            receive_after_wait(&input, Duration::from_secs(60), |duration| {
                sleeps += 1;
                assert_eq!(
                    duration.as_nanos(),
                    ai_game_runtime::host_schedule::PERIOD_NS as u128
                );
            }),
            Err(mpsc::RecvTimeoutError::Timeout)
        );
        assert_eq!(sleeps, 1);
    }

    #[test]
    fn disconnect_during_wait_retires() {
        let (send, input) = mpsc::sync_channel::<()>(8);
        assert_eq!(
            receive_after_wait(&input, Duration::from_millis(2), |_| drop(send)),
            Err(mpsc::RecvTimeoutError::Disconnected)
        );
    }
}
