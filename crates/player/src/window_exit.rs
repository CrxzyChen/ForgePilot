use winit::event_loop::{ActiveEventLoop, ControlFlow};

pub(crate) fn request(event_loop: &ActiveEventLoop) {
    // Winit 0.30 on Windows enters its control-flow wait after AboutToWait,
    // before checking the exit flag. Make that final wait nonblocking so exit
    // never depends on another input/completion event. Normal idle stays Wait.
    event_loop.set_control_flow(ControlFlow::Poll);
    event_loop.exit();
}

#[cfg(all(test, target_os = "windows"))]
mod tests {
    use super::request;
    use std::{
        sync::mpsc,
        thread,
        time::{Duration, Instant},
    };
    use winit::{
        application::ApplicationHandler,
        event::WindowEvent,
        event_loop::{ActiveEventLoop, ControlFlow, EventLoop},
        platform::windows::EventLoopBuilderExtWindows,
        window::WindowId,
    };

    #[test]
    fn idle_exit_finishes_without_an_external_wake() {
        struct IdleExit {
            armed: bool,
        }
        impl ApplicationHandler for IdleExit {
            fn resumed(&mut self, _: &ActiveEventLoop) {}
            fn window_event(&mut self, _: &ActiveEventLoop, _: WindowId, _: WindowEvent) {}
            fn about_to_wait(&mut self, event_loop: &ActiveEventLoop) {
                if self.armed {
                    event_loop.set_control_flow(ControlFlow::Wait);
                    request(event_loop);
                } else {
                    // Drain startup messages before exercising a quiet wait.
                    self.armed = true;
                    event_loop.set_control_flow(ControlFlow::WaitUntil(
                        Instant::now() + Duration::from_millis(50),
                    ));
                }
            }
        }

        let event_loop = EventLoop::builder().with_any_thread(true).build().unwrap();
        event_loop.set_control_flow(ControlFlow::Wait);
        let proxy = event_loop.create_proxy();
        let (finished, receiver) = mpsc::channel();
        // Bound the failing case without relying on user input or a test window.
        let watchdog = thread::spawn(move || {
            if receiver.recv_timeout(Duration::from_secs(2)).is_err() {
                let _ = proxy.send_event(());
                true
            } else {
                false
            }
        });
        let result = event_loop.run_app(&mut IdleExit { armed: false });
        let _ = finished.send(());
        let needed_wake = watchdog.join().unwrap();
        result.unwrap();
        assert!(!needed_wake, "idle exit required an external watchdog wake");
    }
}
