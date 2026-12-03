use super::*;
#[test]
fn connection_generation_changes_repeat_filter_and_removal() {
    let mut p = Gamepads::default();
    let mut events = vec![];
    p.observe(0, None, &mut events);
    assert!(events.is_empty());
    assert!(p.devices().is_empty());
    let s = Sample {
        buttons: 1,
        axes: [-1., 1., 0., 0., 0., 1.],
    };
    p.observe(0, Some(s), &mut events);
    assert_eq!(events.len(), 21);
    let d = p.devices()[0];
    assert_eq!(d.generation, 1);
    events.clear();
    p.observe(0, Some(s), &mut events);
    assert!(events.is_empty());
    p.observe(0, None, &mut events);
    assert_eq!(events, vec![PadEvent::Removed { device: d }]);
    assert!(p.devices().is_empty());
    events.clear();
    p.observe(0, Some(s), &mut events);
    assert_eq!(p.devices()[0].generation, 2);
}
#[test]
fn physical_port_enumeration_does_not_invent_devices_or_virtual_keyboard() {
    let mut p = Gamepads::default();
    let events = p.poll(Instant::now());
    assert!(p.devices().len() <= 4);
    assert!(events.len() <= 84);
    assert_eq!(
        p.rumble(
            Rumble {
                device: Device {
                    id: 999,
                    generation: 1
                },
                low: 1.,
                high: 1.,
                milliseconds: 5
            },
            Instant::now()
        ),
        Err(if supported() {
            Error::Unavailable
        } else {
            Error::Unsupported
        })
    );
    assert_eq!(virtual_keyboard(true), Err(Error::Unsupported));
    assert_eq!(p.active_rumbles(), 0);
}
#[cfg(windows)]
#[test]
fn fake_output_deadline_focus_shutdown_and_failed_stop_use_same_owner() {
    use std::sync::atomic::{AtomicUsize, Ordering};
    static STOPS: AtomicUsize = AtomicUsize::new(0);
    fn fake(_: usize, v: [f64; 2]) -> Result<(), Error> {
        if v == [0., 0.] {
            STOPS.fetch_add(1, Ordering::Relaxed);
        }
        Ok(())
    }
    let now = Instant::now();
    let mut p = Gamepads::default();
    p.output = fake;
    p.next = now + Duration::from_secs(10);
    p.observe(0, Some(Sample::default()), &mut vec![]);
    let r = Rumble {
        device: p.devices()[0],
        low: 0.2,
        high: 0.4,
        milliseconds: 5,
    };
    assert_eq!(
        p.rumble(
            Rumble {
                milliseconds: 5001,
                ..r
            },
            now
        ),
        Err(Error::InvalidRequest)
    );
    assert_eq!(
        p.rumble(
            Rumble {
                device: Device {
                    generation: 2,
                    ..r.device
                },
                ..r
            },
            now
        ),
        Err(Error::StaleDevice)
    );
    p.rumble(r, now).unwrap();
    assert_eq!(p.active_rumbles(), 1);
    p.poll(now + Duration::from_millis(6));
    assert_eq!(p.active_rumbles(), 0);
    assert_eq!(STOPS.load(Ordering::Relaxed), 1);
    p.rumble(r, now).unwrap();
    p.stop_all();
    assert_eq!(p.active_rumbles(), 0);
    p.rumble(r, now).unwrap();
    p.output = |_, _| Err(Error::Unsupported);
    p.stop_all();
    assert_eq!(p.stop_errors, 1);
    assert_eq!(p.active_rumbles(), 1);
    assert!(p.deadline().unwrap() > now + Duration::from_millis(6));
    p.output = fake;
    drop(p);
    assert_eq!(STOPS.load(Ordering::Relaxed), 3);
}
#[test]
fn winit_touch_identity_phases_and_removal_use_native_adapter() {
    let mut port = touch::Devices::default();
    let id = winit::event::DeviceId::dummy();
    let event = winit::event::Touch {
        device_id: id,
        phase: winit::event::TouchPhase::Started,
        location: winit::dpi::PhysicalPosition::new(12., 24.),
        force: None,
        id: 7,
    };
    assert_eq!(
        crate::window::classify(&winit::event::WindowEvent::Touch(event)),
        ai_game_platform_api::input::EventClass::Input
    );
    let first = port.event(event).unwrap();
    assert!(first.device.id < DIAGNOSTIC_DEVICE_BASE);
    assert_eq!(first.contact, 7);
    assert_eq!(first.position, [12., 24.]);
    assert_eq!(first.phase, Phase::Start);
    assert_eq!(
        port.event(winit::event::Touch {
            phase: winit::event::TouchPhase::Cancelled,
            ..event
        })
        .unwrap()
        .phase,
        Phase::Cancel
    );
    assert_eq!(port.event(event).unwrap().device, first.device);
    port.removed(id);
    assert_ne!(port.event(event).unwrap().device, first.device);
    assert_eq!(
        port.event(winit::event::Touch {
            location: winit::dpi::PhysicalPosition::new(f64::NAN, 24.),
            ..event
        }),
        Err(Error::InvalidRequest)
    );
}
