//! Window wake policy for the Server candidate deadline.
pub(crate) use ai_game_rendering::native_gpu_candidate_deadline::{MAX_AGE, expired};
use std::time::{Duration, Instant};
use winit::event_loop::ControlFlow;
pub fn with_deadline(flow: ControlFlow, deadline: Option<Instant>) -> ControlFlow {
    match (flow, deadline) {
        (ControlFlow::Poll, _) => ControlFlow::Poll,
        (ControlFlow::WaitUntil(previous), Some(next)) => {
            ControlFlow::WaitUntil(previous.min(next))
        }
        (ControlFlow::Wait, Some(next)) => ControlFlow::WaitUntil(next),
        (flow, None) => flow,
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn player_gpu_candidate_exact_age_and_existing_earlier_wake() {
        let start = Instant::now();
        let deadline = start + MAX_AGE;
        assert!(!expired(Some(deadline), deadline - Duration::from_nanos(1)));
        assert!(expired(Some(deadline), deadline));
        assert!(expired(Some(deadline), deadline + MAX_AGE));
        assert!(!expired(None, deadline));
        assert_eq!(
            with_deadline(ControlFlow::Wait, Some(deadline)),
            ControlFlow::WaitUntil(deadline)
        );
        assert_eq!(
            with_deadline(ControlFlow::WaitUntil(start), Some(deadline)),
            ControlFlow::WaitUntil(start)
        );
        assert_eq!(
            with_deadline(ControlFlow::WaitUntil(deadline + MAX_AGE), Some(deadline)),
            ControlFlow::WaitUntil(deadline)
        );
        assert_eq!(
            with_deadline(ControlFlow::Poll, Some(deadline)),
            ControlFlow::Poll
        );
    }
    #[cfg(target_os = "windows")]
    #[test]
    fn player_gpu_candidate_deadline_wakes_quiet_winit_without_visible_window() {
        // Winit permits only one EventLoop per process. Preserve the original
        // window_exit regression by running this additional real loop in a child.
        const CHILD: &str = "AIGAME_GPU_DEADLINE_TEST_CHILD";
        if std::env::var_os(CHILD).is_none() {
            let output=std::process::Command::new(std::env::current_exe().unwrap())
                .args(["--exact","native_gpu_candidate_deadline::tests::player_gpu_candidate_deadline_wakes_quiet_winit_without_visible_window","--nocapture"])
                .env(CHILD,"1").output().unwrap();
            assert!(
                output.status.success(),
                "isolated Winit check failed: {} {}",
                String::from_utf8_lossy(&output.stdout),
                String::from_utf8_lossy(&output.stderr)
            );
            return;
        }
        use winit::{
            application::ApplicationHandler,
            event::WindowEvent,
            event_loop::{ActiveEventLoop, EventLoop},
            platform::windows::EventLoopBuilderExtWindows,
            window::WindowId,
        };
        struct Idle {
            deadline: Option<Instant>,
            expired: bool,
        }
        impl ApplicationHandler for Idle {
            fn resumed(&mut self, _: &ActiveEventLoop) {}
            fn window_event(&mut self, _: &ActiveEventLoop, _: WindowId, _: WindowEvent) {}
            fn about_to_wait(&mut self, event_loop: &ActiveEventLoop) {
                let deadline = *self
                    .deadline
                    .get_or_insert_with(|| Instant::now() + Duration::from_millis(25));
                if expired(Some(deadline), Instant::now()) {
                    self.expired = true;
                    crate::window_exit::request(event_loop);
                } else {
                    event_loop.set_control_flow(with_deadline(ControlFlow::Wait, Some(deadline)));
                }
            }
        }
        let event_loop = EventLoop::builder().with_any_thread(true).build().unwrap();
        let proxy = event_loop.create_proxy();
        let (finished, receiver) = std::sync::mpsc::channel();
        let watchdog = std::thread::spawn(move || {
            if receiver.recv_timeout(Duration::from_secs(2)).is_err() {
                let _ = proxy.send_event(());
                true
            } else {
                false
            }
        });
        let mut idle = Idle {
            deadline: None,
            expired: false,
        };
        let result = event_loop.run_app(&mut idle);
        let _ = finished.send(());
        let needed_wake = watchdog.join().unwrap();
        result.unwrap();
        assert!(idle.expired);
        assert!(
            !needed_wake,
            "candidate expiry needed an external watchdog wake"
        );
    }
}
