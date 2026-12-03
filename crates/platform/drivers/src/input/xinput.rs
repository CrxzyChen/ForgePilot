//! The only native gamepad calls; no default device or successful fallback.
#![allow(unsafe_code)]
use super::{Error, Sample};
use windows_sys::Win32::UI::Input::XboxController::*;
pub(super) fn sample(slot: u32) -> Option<Sample> {
    let mut s = XINPUT_STATE::default();
    // SAFETY: fixed native POD, valid writable pointer for this synchronous call.
    if unsafe { XInputGetState(slot, &mut s) } != 0 {
        return None;
    }
    let g = s.Gamepad;
    let masks = [
        XINPUT_GAMEPAD_A,
        XINPUT_GAMEPAD_B,
        XINPUT_GAMEPAD_X,
        XINPUT_GAMEPAD_Y,
        XINPUT_GAMEPAD_LEFT_SHOULDER,
        XINPUT_GAMEPAD_RIGHT_SHOULDER,
        XINPUT_GAMEPAD_LEFT_THUMB,
        XINPUT_GAMEPAD_RIGHT_THUMB,
        XINPUT_GAMEPAD_START,
        XINPUT_GAMEPAD_BACK,
        XINPUT_GAMEPAD_DPAD_UP,
        XINPUT_GAMEPAD_DPAD_DOWN,
        XINPUT_GAMEPAD_DPAD_LEFT,
        XINPUT_GAMEPAD_DPAD_RIGHT,
    ];
    let buttons = masks.iter().enumerate().fold(0, |v, (i, m)| {
        v | if g.wButtons & m != 0 { 1 << i } else { 0 }
    });
    Some(Sample {
        buttons,
        axes: [
            stick(g.sThumbLX),
            -stick(g.sThumbLY),
            stick(g.sThumbRX),
            -stick(g.sThumbRY),
            f64::from(g.bLeftTrigger) / 255.,
            f64::from(g.bRightTrigger) / 255.,
        ],
    })
}
fn stick(v: i16) -> f64 {
    f64::from(v) / if v < 0 { 32768. } else { 32767. }
}
#[cfg(test)]
#[test]
fn native_signed_axis_endpoints_are_exact() {
    assert_eq!(stick(i16::MIN), -1.);
    assert_eq!(stick(i16::MAX), 1.);
    assert_eq!(stick(0), 0.);
}
pub(super) fn output(slot: u32, v: [f64; 2]) -> Result<(), Error> {
    let r = XINPUT_VIBRATION {
        wLeftMotorSpeed: (v[0] * 65535.).round() as u16,
        wRightMotorSpeed: (v[1] * 65535.).round() as u16,
    };
    // SAFETY: stack POD is valid for the synchronous native call.
    match unsafe { XInputSetState(slot, &r) } {
        0 => Ok(()),
        1167 => Err(Error::Unavailable),
        _ => Err(Error::Unsupported),
    }
}
