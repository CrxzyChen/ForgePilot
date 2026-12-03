//! winit adaptation. Device events carry no application or gameplay policy.
use ai_game_platform_api::{
    input::{
        DeviceEvent, ElementState, EventClass, KeyCode, KeyboardInput, MouseButton, PhysicalKey,
        WindowEvent,
    },
    window::{Size, WindowRequest},
};
use std::sync::Arc;
use winit::{
    dpi::{LogicalSize, PhysicalSize},
    event_loop::ActiveEventLoop,
    window::{Window, WindowAttributes},
};

pub mod ports;
pub mod clipboard;

pub fn attributes(request: WindowRequest<'_>) -> WindowAttributes {
    // Mobile surface geometry belongs to the OS, including rotation and insets.
    // Desktop authoring dimensions must not become a fixed UIKit window frame.
    #[cfg(any(target_os = "android", target_os = "ios"))]
    { Window::default_attributes().with_title(request.title).with_active(request.activate) }
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
    let mut attributes = Window::default_attributes()
        .with_title(request.title)
        .with_inner_size(LogicalSize::new(
            request.logical_size[0],
            request.logical_size[1],
        ))
        .with_min_inner_size(LogicalSize::new(
            request.minimum_logical_size[0],
            request.minimum_logical_size[1],
        ))
        .with_active(request.activate);
    if let Some(size) = request.physical_size {
        attributes = attributes.with_inner_size(PhysicalSize::new(size.width, size.height));
    }
    if let Some(size) = request.minimum_physical_size {
        attributes = attributes.with_min_inner_size(PhysicalSize::new(size.width, size.height));
    }
    attributes
    }
}
/// Initial display fact only. The caller owns window sizing policy.
pub fn startup_scale(event_loop: &ActiveEventLoop) -> f64 {
    event_loop.primary_monitor().or_else(|| event_loop.available_monitors().next())
        .map_or(1., |monitor| monitor.scale_factor())
}
pub fn create(
    event_loop: &ActiveEventLoop,
    request: WindowRequest<'_>,
) -> Result<Arc<Window>, String> {
    event_loop
        .create_window(attributes(request))
        .map(Arc::new)
        .map_err(|error| format!("window creation failed: {error}"))
}
/// Accessible desktop windows install their system adapter before first showing.
pub fn create_hidden(event_loop:&ActiveEventLoop,request:WindowRequest<'_>)->Result<Arc<Window>,String>{
    event_loop.create_window(attributes(request).with_visible(false)).map(Arc::new).map_err(|e|format!("window creation failed: {e}"))
}
pub fn key_code(key: winit::keyboard::KeyCode) -> KeyCode {
    match key {
        winit::keyboard::KeyCode::ArrowUp => KeyCode::ArrowUp,
        winit::keyboard::KeyCode::ArrowDown => KeyCode::ArrowDown,
        winit::keyboard::KeyCode::ArrowLeft => KeyCode::ArrowLeft,
        winit::keyboard::KeyCode::ArrowRight => KeyCode::ArrowRight,
        winit::keyboard::KeyCode::KeyW => KeyCode::KeyW,
        winit::keyboard::KeyCode::KeyA => KeyCode::KeyA,
        winit::keyboard::KeyCode::KeyS => KeyCode::KeyS,
        winit::keyboard::KeyCode::KeyD => KeyCode::KeyD,
        winit::keyboard::KeyCode::KeyB => KeyCode::KeyB,
        winit::keyboard::KeyCode::KeyC => KeyCode::KeyC,
        winit::keyboard::KeyCode::KeyE => KeyCode::KeyE,
        winit::keyboard::KeyCode::KeyF => KeyCode::KeyF,
        winit::keyboard::KeyCode::KeyG => KeyCode::KeyG,
        winit::keyboard::KeyCode::KeyH => KeyCode::KeyH,
        winit::keyboard::KeyCode::KeyI => KeyCode::KeyI,
        winit::keyboard::KeyCode::KeyJ => KeyCode::KeyJ,
        winit::keyboard::KeyCode::KeyK => KeyCode::KeyK,
        winit::keyboard::KeyCode::KeyL => KeyCode::KeyL,
        winit::keyboard::KeyCode::KeyM => KeyCode::KeyM,
        winit::keyboard::KeyCode::KeyN => KeyCode::KeyN,
        winit::keyboard::KeyCode::KeyO => KeyCode::KeyO,
        winit::keyboard::KeyCode::KeyP => KeyCode::KeyP,
        winit::keyboard::KeyCode::KeyQ => KeyCode::KeyQ,
        winit::keyboard::KeyCode::KeyR => KeyCode::KeyR,
        winit::keyboard::KeyCode::KeyT => KeyCode::KeyT,
        winit::keyboard::KeyCode::KeyU => KeyCode::KeyU,
        winit::keyboard::KeyCode::KeyV => KeyCode::KeyV,
        winit::keyboard::KeyCode::KeyX => KeyCode::KeyX,
        winit::keyboard::KeyCode::KeyY => KeyCode::KeyY,
        winit::keyboard::KeyCode::KeyZ => KeyCode::KeyZ,
        winit::keyboard::KeyCode::Digit0 => KeyCode::Digit0,
        winit::keyboard::KeyCode::Digit1 => KeyCode::Digit1,
        winit::keyboard::KeyCode::Digit2 => KeyCode::Digit2,
        winit::keyboard::KeyCode::Digit3 => KeyCode::Digit3,
        winit::keyboard::KeyCode::Digit4 => KeyCode::Digit4,
        winit::keyboard::KeyCode::Digit5 => KeyCode::Digit5,
        winit::keyboard::KeyCode::Digit6 => KeyCode::Digit6,
        winit::keyboard::KeyCode::Digit7 => KeyCode::Digit7,
        winit::keyboard::KeyCode::Digit8 => KeyCode::Digit8,
        winit::keyboard::KeyCode::Digit9 => KeyCode::Digit9,
        winit::keyboard::KeyCode::BracketLeft => KeyCode::BracketLeft,
        winit::keyboard::KeyCode::BracketRight => KeyCode::BracketRight,
        winit::keyboard::KeyCode::Tab => KeyCode::Tab,
        winit::keyboard::KeyCode::Backspace => KeyCode::Backspace,
        winit::keyboard::KeyCode::ShiftLeft => KeyCode::ShiftLeft,
        winit::keyboard::KeyCode::ShiftRight => KeyCode::ShiftRight,
        winit::keyboard::KeyCode::ControlLeft => KeyCode::ControlLeft,
        winit::keyboard::KeyCode::ControlRight => KeyCode::ControlRight,
        winit::keyboard::KeyCode::AltLeft => KeyCode::AltLeft,
        winit::keyboard::KeyCode::AltRight => KeyCode::AltRight,
        winit::keyboard::KeyCode::Minus => KeyCode::Minus,
        winit::keyboard::KeyCode::Equal => KeyCode::Equal,
        winit::keyboard::KeyCode::Enter => KeyCode::Enter,
        winit::keyboard::KeyCode::Space => KeyCode::Space,
        winit::keyboard::KeyCode::Escape => KeyCode::Escape,
        winit::keyboard::KeyCode::F1 => KeyCode::F1,
        winit::keyboard::KeyCode::F2 => KeyCode::F2,
        winit::keyboard::KeyCode::F3 => KeyCode::F3,
        winit::keyboard::KeyCode::F4 => KeyCode::F4,
        winit::keyboard::KeyCode::F5 => KeyCode::F5,
        winit::keyboard::KeyCode::F6 => KeyCode::F6,
        winit::keyboard::KeyCode::F7 => KeyCode::F7,
        winit::keyboard::KeyCode::F8 => KeyCode::F8,
        winit::keyboard::KeyCode::F9 => KeyCode::F9,
        winit::keyboard::KeyCode::F10 => KeyCode::F10,
        winit::keyboard::KeyCode::F11 => KeyCode::F11,
        winit::keyboard::KeyCode::F12 => KeyCode::F12,
        _ => KeyCode::Unmapped(format!("{key:?}")),
    }
}
fn state(value: winit::event::ElementState) -> ElementState {
    match value {
        winit::event::ElementState::Pressed => ElementState::Pressed,
        winit::event::ElementState::Released => ElementState::Released,
    }
}
pub fn keyboard(
    key: winit::keyboard::PhysicalKey,
    value: winit::event::ElementState,
    repeat: bool,
) -> KeyboardInput {
    KeyboardInput {
        physical_key: match key {
            winit::keyboard::PhysicalKey::Code(key) => PhysicalKey::Code(key_code(key)),
            _ => PhysicalKey::Unidentified,
        },
        state: state(value),
        repeat,
    }
}
pub fn classify(event: &winit::event::WindowEvent) -> EventClass {
    use winit::event::WindowEvent as Native;
    match event {
        Native::RedrawRequested => EventClass::Redraw,
        Native::Resized(_) | Native::ScaleFactorChanged { .. } => EventClass::Resize,
        Native::KeyboardInput { .. }
        | Native::MouseInput { .. }
        | Native::MouseWheel { .. }
        | Native::CursorMoved { .. }
        | Native::Ime(_)
        | Native::Touch(_)
        | Native::ModifiersChanged(_) => EventClass::Input,
        Native::Focused(_) => EventClass::Focus,
        Native::CloseRequested => EventClass::Close,
        _ => EventClass::Other,
    }
}
pub fn wheel(delta: winit::event::MouseScrollDelta, scale: f64) -> WindowEvent {
    let (delta, unit) = match delta {
        winit::event::MouseScrollDelta::LineDelta(_, y) => (-f64::from(y), 1),
        winit::event::MouseScrollDelta::PixelDelta(p) => (-p.y / scale, 0),
    };
    WindowEvent::MouseWheel { delta, unit, scale }
}
pub fn event(event: winit::event::WindowEvent, scale: impl FnOnce() -> f64) -> WindowEvent {
    use winit::event::WindowEvent as Native;
    match event {
        Native::CloseRequested => WindowEvent::CloseRequested,
        Native::Focused(value) => WindowEvent::Focused(value),
        Native::Moved(p)=>WindowEvent::Moved([p.x,p.y]),
        Native::ModifiersChanged(value) => WindowEvent::ModifiersChanged {shift:value.state().shift_key(),control:value.state().control_key(),alt:value.state().alt_key(),super_key:value.state().super_key()},
        Native::ScaleFactorChanged {scale_factor,..} => WindowEvent::ScaleChanged(scale_factor),
        Native::Ime(value) => WindowEvent::Ime(match value {
            winit::event::Ime::Enabled=>ai_game_platform_api::input::Ime::Enabled,
            winit::event::Ime::Disabled=>ai_game_platform_api::input::Ime::Disabled,
            winit::event::Ime::Preedit(s,r)=>ai_game_platform_api::input::Ime::Preedit(s,r),
            winit::event::Ime::Commit(s)=>ai_game_platform_api::input::Ime::Commit(s),
        }),
        Native::Occluded(value) => WindowEvent::Occluded(value),
        Native::Resized(size) => WindowEvent::Resized(Size {
            width: size.width,
            height: size.height,
        }),
        Native::MouseWheel { delta, .. } => wheel(delta, scale()),
        Native::KeyboardInput { event, .. } => WindowEvent::KeyboardInput {
            text: if event.state==winit::event::ElementState::Pressed {event.text.map(|s|s.to_string())} else {None},
            event: keyboard(event.physical_key, event.state, event.repeat),
        },
        Native::CursorMoved { position, .. } => WindowEvent::CursorMoved {
            position: [position.x, position.y],
        },
        Native::CursorLeft { .. } => WindowEvent::CursorLeft,
        Native::CursorEntered { .. } => WindowEvent::CursorEntered,
        Native::MouseInput {
            state: value,
            button,
            ..
        } => WindowEvent::MouseInput {
            state: state(value),
            button: match button {
                winit::event::MouseButton::Left => MouseButton::Left,
                winit::event::MouseButton::Right => MouseButton::Right,
                winit::event::MouseButton::Middle => MouseButton::Middle,
                winit::event::MouseButton::Back => MouseButton::Back,
                winit::event::MouseButton::Forward => MouseButton::Forward,
                winit::event::MouseButton::Other(value) => MouseButton::Other(value),
            },
        },
        Native::RedrawRequested => WindowEvent::RedrawRequested,
        _ => WindowEvent::Other,
    }
}
pub fn device_event(event: winit::event::DeviceEvent) -> DeviceEvent {
    match event {
        winit::event::DeviceEvent::Removed => DeviceEvent::Removed,
        _ => DeviceEvent::Other,
    }
}
pub fn logical_position(position: [f64; 2], scale: f64) -> [f64; 2] {
    [position[0] / scale, position[1] / scale]
}

/// Resolution/DPI-independent client coordinates. Out-of-window events do not
/// become motion; re-entry establishes a fresh interaction-owned origin.
pub fn normalized_position(position: [f64; 2], size: [u32; 2]) -> Option<[f64; 2]> {
    if size.contains(&0) || position.iter().any(|v| !v.is_finite()) {
        return None;
    }
    let value = [
        position[0] / f64::from(size[0]),
        position[1] / f64::from(size[1]),
    ];
    value
        .iter()
        .all(|v| (0. ..=1.).contains(v))
        .then_some(value)
}

pub fn refresh_millihertz(window: &Window) -> Option<u32> {
    window
        .current_monitor()
        .and_then(|monitor| monitor.refresh_rate_millihertz())
}

#[cfg(test)]
mod tests {
    use super::{classify, device_event, event, keyboard, wheel};
    use ai_game_platform_api::input::{
        DeviceEvent, ElementState, EventClass, KeyCode, PhysicalKey, WindowEvent,
    };
    use winit::{
        dpi::{PhysicalPosition, PhysicalSize},
        event::{ElementState as NativeState, MouseScrollDelta, WindowEvent as NativeEvent},
        keyboard::{KeyCode as NativeKey, NativeKeyCode, PhysicalKey as NativePhysicalKey},
    };

    #[test]
    fn keyboard_preserves_release_repeat_and_unmapped_diagnostics() {
        let release = keyboard(
            NativePhysicalKey::Code(NativeKey::Tab),
            NativeState::Released,
            true,
        );
        assert_eq!(release.physical_key, PhysicalKey::Code(KeyCode::Tab));
        assert_eq!(release.state, ElementState::Released);
        assert!(release.repeat);
        let unknown = keyboard(
            NativePhysicalKey::Code(NativeKey::Numpad0),
            NativeState::Pressed,
            false,
        );
        let PhysicalKey::Code(key) = unknown.physical_key else {
            panic!("physical code lost")
        };
        assert_eq!(key.binding(), None);
        assert_eq!(format!("{key:?}"), "Numpad0");
        assert!(!unknown.repeat);
        assert_eq!(
            keyboard(
                NativePhysicalKey::Unidentified(NativeKeyCode::Unidentified),
                NativeState::Pressed,
                false
            )
            .physical_key,
            PhysicalKey::Unidentified
        );
    }

    #[test]
    fn wheel_pixels_follow_dpi_and_lines_keep_their_unit() {
        assert_eq!(
            wheel(
                MouseScrollDelta::PixelDelta(PhysicalPosition::new(4., 24.)),
                2.
            ),
            WindowEvent::MouseWheel {
                delta: -12.,
                unit: 0,
                scale: 2.
            }
        );
        assert_eq!(
            wheel(MouseScrollDelta::LineDelta(3., -2.), 2.),
            WindowEvent::MouseWheel {
                delta: 2.,
                unit: 1,
                scale: 2.
            }
        );
        assert_eq!(
            event(NativeEvent::Focused(false), || panic!(
                "focus does not query DPI"
            )),
            WindowEvent::Focused(false)
        );
    }

    #[test]
    fn resize_close_and_device_removal_are_policy_free_events() {
        let resize = NativeEvent::Resized(PhysicalSize::new(0, 720));
        assert_eq!(classify(&resize), EventClass::Resize);
        assert_eq!(
            event(resize, || panic!("resize does not query DPI")),
            WindowEvent::Resized(ai_game_platform_api::window::Size {
                width: 0,
                height: 720
            })
        );
        assert_eq!(classify(&NativeEvent::CloseRequested), EventClass::Close);
        assert_eq!(
            event(NativeEvent::CloseRequested, || panic!(
                "close does not query DPI"
            )),
            WindowEvent::CloseRequested
        );
        assert_eq!(
            device_event(winit::event::DeviceEvent::Removed),
            DeviceEvent::Removed
        );
    }
}
