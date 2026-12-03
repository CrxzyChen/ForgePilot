//! Host-independent interaction state. Hosts supply clipped logical rectangles
//! in paint order and normalize OS input; no native host is connected yet.
use crate::Rect;
use std::collections::{BTreeMap, BTreeSet};

#[derive(Debug, Clone, PartialEq)]
pub struct Control {
    pub id: String,
    pub bounds: Rect,
    pub enabled: bool,
    pub visible: bool,
}

impl Control {
    fn eligible(&self) -> bool {
        self.enabled && self.visible && self.bounds.width > 0.0 && self.bounds.height > 0.0
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct InvalidControls;

/// Internal delta: identity and paint order cannot be changed by a field update.
#[derive(Debug, Clone)]
pub struct ControlPatch {
    pub id: String,
    pub bounds: Option<Rect>,
    pub enabled: Option<bool>,
    pub visible: Option<bool>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct UpdateWork {
    pub validated: usize,
    pub changed: usize,
}

#[derive(Debug, Clone, Copy, serde::Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Key {
    Tab,
    Enter,
    Space,
}

impl Key {
    fn index(self) -> usize {
        match self {
            Self::Tab => 0,
            Self::Enter => 1,
            Self::Space => 2,
        }
    }
}

#[derive(Debug, Clone, Copy)]
pub enum Input {
    Navigate { previous: bool },
    Confirm,
    PointerCancel,
    PointerDown([f64; 2]),
    PointerUp([f64; 2]),
    KeyDown { key: Key, shift: bool },
    KeyUp(Key),
    Blur,
}

/// Hosts forward only unconsumed events to gameplay. Blur additionally requires
/// the host to release game-held input; it is a lifecycle event, not a key event.
#[derive(Debug, Default, PartialEq, Eq, serde::Serialize)]
pub struct Routed {
    pub consumed: bool,
    pub activated: Option<String>,
}

#[derive(Debug, Default)]
struct KeyPress {
    held: bool,
    owned: bool,
    target: Option<String>,
}

#[derive(Debug, Default)]
pub struct Interaction {
    controls: Vec<Control>,
    index: BTreeMap<String, usize>,
    focus: Option<String>,
    pressed: Option<String>,
    pointer_down: bool,
    pointer_owned: bool,
    keys: [KeyPress; 3],
}

impl Interaction {
    /// Replace a layout revision, preserving semantic focus and capture only
    /// while their targets remain eligible. Rejected revisions change no state.
    /// # Errors
    /// Rejects duplicate/empty/oversized IDs, invalid geometry or capacity overflow.
    pub fn replace(&mut self, controls: Vec<Control>) -> Result<(), InvalidControls> {
        if controls.len() > 4096 {
            return Err(InvalidControls);
        }
        let mut index = BTreeMap::new();
        for (position, control) in controls.iter().enumerate() {
            let b = control.bounds;
            if control.id.is_empty()
                || control.id.len() > 256
                || index.insert(control.id.clone(), position).is_some()
                || Rect::new(b.x, b.y, b.width, b.height).is_err()
            {
                return Err(InvalidControls);
            }
        }
        let retained = |id: &Option<String>| {
            id.as_ref()
                .is_some_and(|id| controls.iter().any(|c| &c.id == id && c.eligible()))
        };
        if !retained(&self.focus) {
            self.focus = None;
        }
        if !retained(&self.pressed) {
            self.pressed = None;
        }
        for key in &mut self.keys {
            if !retained(&key.target) {
                key.target = None;
            }
        }
        self.controls = controls;
        self.index = index;
        Ok(())
    }

    /// Update only supplied records in O(K log N + K log K), without replacing
    /// the control collection or scanning unrelated controls. No structural edits.
    /// # Errors
    /// Rejects oversized batches, repeated/unknown IDs and invalid rectangles.
    /// The entire batch validates before any live state is changed.
    pub fn patch(&mut self, patches: &[ControlPatch]) -> Result<UpdateWork, InvalidControls> {
        if patches.len() > 4096 {
            return Err(InvalidControls);
        }
        let mut seen = BTreeSet::new();
        for patch in patches {
            if !self.index.contains_key(&patch.id) || !seen.insert(&patch.id) {
                return Err(InvalidControls);
            }
            if let Some(b) = patch.bounds {
                Rect::new(b.x, b.y, b.width, b.height).map_err(|_| InvalidControls)?;
            }
        }
        let mut changed = 0;
        for patch in patches {
            let control = &mut self.controls[self.index[&patch.id]];
            let bounds = patch.bounds.unwrap_or(control.bounds);
            let enabled = patch.enabled.unwrap_or(control.enabled);
            let visible = patch.visible.unwrap_or(control.visible);
            if control.bounds == bounds && control.enabled == enabled && control.visible == visible
            {
                continue;
            }
            control.bounds = bounds;
            control.enabled = enabled;
            control.visible = visible;
            changed += 1;
            if !control.eligible() {
                if self.focus.as_ref() == Some(&control.id) {
                    self.focus = None;
                }
                if self.pressed.as_ref() == Some(&control.id) {
                    self.pressed = None;
                }
                for key in &mut self.keys {
                    if key.target.as_ref() == Some(&control.id) {
                        key.target = None;
                    }
                }
            }
        }
        Ok(UpdateWork {
            validated: patches.len(),
            changed,
        })
    }

    #[must_use]
    pub fn focused(&self) -> Option<&str> {
        self.focus.as_deref()
    }
    /// Read current capture for paint only; activation still uses ordered input.
    pub fn pressed(&self) -> Option<&str> {
        if self.pointer_down && self.pressed.is_some() { self.pressed.as_deref() }
        else { self.keys.iter().find_map(|k| k.held.then_some(k.target.as_deref()).flatten()) }
    }
    pub fn tab_held(&self) -> bool {
        self.keys[Key::Tab.index()].held
    }
    pub fn focus_control(&mut self, id: &str) {
        if self.controls.iter().any(|c| c.id == id && c.eligible()) {
            if self.focus.as_deref() != Some(id) {
                self.cancel_key_targets();
            }
            self.focus = Some(id.into());
        }
    }

    /// A single navigation event; the host owns repeat policy.
    pub fn tab(&mut self, reverse: bool) {
        self.cancel_key_targets();
        let current = self
            .controls
            .iter()
            .position(|c| Some(c.id.as_str()) == self.focus.as_deref());
        let n = self.controls.len();
        let start = current.unwrap_or(if reverse { 0 } else { n.saturating_sub(1) });
        self.focus = (1..=n)
            .map(|offset| {
                if reverse {
                    (start + n - offset) % n
                } else {
                    (start + offset) % n
                }
            })
            .find(|&i| self.controls[i].eligible())
            .map(|i| self.controls[i].id.clone());
    }

    fn hit(&self, point: [f64; 2]) -> Option<String> {
        self.controls
            .iter()
            .rev()
            .find(|c| c.eligible() && c.bounds.contains(point))
            .map(|c| c.id.clone())
    }

    /// Returns whether UI owns this press. Duplicate downs preserve capture.
    pub fn pointer_down(&mut self, point: [f64; 2]) -> bool {
        if !self.pointer_down {
            self.pointer_down = true;
            self.pressed = self.hit(point);
            self.pointer_owned = self.pressed.is_some();
            if self.focus != self.pressed {
                self.cancel_key_targets();
            }
            self.focus.clone_from(&self.pressed);
        }
        self.pointer_owned
    }

    /// One semantic activation at most, on matching release. No OS side effects.
    pub fn pointer_up(&mut self, point: [f64; 2]) -> Option<String> {
        self.pointer_down = false;
        self.pointer_owned = false;
        let pressed = self.pressed.take()?;
        (self.hit(point).as_ref() == Some(&pressed)).then_some(pressed)
    }

    /// Window deactivation must clear held input before any later release.
    pub fn blur(&mut self) {
        self.focus = None;
        self.pressed = None;
        self.pointer_down = false;
        self.pointer_owned = false;
        self.keys = Default::default();
    }

    fn cancel_key_targets(&mut self) {
        for key in &mut self.keys {
            key.target = None;
        }
    }

    /// Routes one normalized primary-pointer or supported key event. Ownership
    /// lasts through release even if its target disappears. Unknown keys belong
    /// to the host/game; this module does not claim modal or text-input support.
    pub fn route(&mut self, input: Input) -> Routed {
        match input {
            Input::Navigate { previous } => {
                let consumed=self.controls.iter().any(Control::eligible);
                if consumed {self.tab(previous);}
                Routed {consumed,activated:None}
            }
            Input::Confirm => Routed {consumed:self.focus.is_some(),activated:self.focus.clone()},
            Input::PointerCancel => {
                let consumed=self.pointer_owned;
                self.pointer_down=false;self.pointer_owned=false;self.pressed=None;
                Routed{consumed,activated:None}
            }
            Input::PointerDown(point) => Routed {
                consumed: self.pointer_down(point),
                activated: None,
            },
            Input::PointerUp(point) => {
                let consumed = self.pointer_owned;
                Routed {
                    consumed,
                    activated: self.pointer_up(point),
                }
            }
            Input::KeyDown { key, shift } => {
                let index = key.index();
                if !self.keys[index].held {
                    let owned = if matches!(key, Key::Tab) {
                        let owned = self.controls.iter().any(Control::eligible);
                        if owned {
                            self.tab(shift);
                        }
                        owned
                    } else {
                        self.focus.is_some()
                    };
                    self.keys[index] = KeyPress {
                        held: true,
                        owned,
                        target: if matches!(key, Key::Tab) {
                            None
                        } else {
                            self.focus.clone()
                        },
                    };
                }
                Routed {
                    consumed: self.keys[index].owned,
                    activated: None,
                }
            }
            Input::KeyUp(key) => {
                let press = std::mem::take(&mut self.keys[key.index()]);
                let activated = press.target.filter(|id| Some(id) == self.focus.as_ref());
                Routed {
                    consumed: press.owned,
                    activated,
                }
            }
            Input::Blur => {
                self.blur();
                Routed::default()
            }
        }
    }
}

#[cfg(test)]
#[path = "interaction_delta_tests.rs"]
mod delta_tests;

#[cfg(test)]
mod tests {
    use super::*;
    fn control(id: &str) -> Control {
        Control {
            id: id.into(),
            bounds: Rect::new(0.0, 0.0, 20.0, 20.0).unwrap(),
            enabled: true,
            visible: true,
        }
    }
    #[test]
    fn paint_capture_follows_pointer_keys_disabling_and_blur_without_activating() {
        let mut ui=Interaction::default();ui.replace(vec![control("button")]).unwrap();
        ui.route(Input::PointerDown([10.,10.]));assert_eq!(ui.pressed(),Some("button"));
        ui.blur();assert_eq!(ui.pressed(),None);assert_eq!(ui.pointer_up([10.,10.]),None);
        ui.focus_control("button");ui.route(Input::KeyDown{key:Key::Space,shift:false});assert_eq!(ui.pressed(),Some("button"));
        ui.patch(&[ControlPatch{id:"button".into(),bounds:None,visible:None,enabled:Some(false)}]).unwrap();
        assert_eq!(ui.pressed(),None);assert_eq!(ui.route(Input::KeyUp(Key::Space)).activated,None);
    }
    #[test]
    fn focus_order_and_disabled_removal() {
        let mut ui = Interaction::default();
        let mut disabled = control("disabled");
        disabled.enabled = false;
        ui.replace(vec![control("first"), disabled, control("last")])
            .unwrap();
        for expected in ["first", "last", "first"] {
            ui.tab(false);
            assert_eq!(ui.focused(), Some(expected));
        }
        ui.tab(true);
        assert_eq!(ui.focused(), Some("last"));
        let mut last = control("last");
        last.visible = false;
        ui.replace(vec![control("first"), last]).unwrap();
        assert_eq!(ui.focused(), None);
        ui.tab(true);
        assert_eq!(ui.focused(), Some("first"));
        ui.replace(vec![]).unwrap();
        ui.tab(false);
        assert_eq!(ui.focused(), None);
    }
    #[test]
    fn paint_order_capture_and_single_activation() {
        let mut ui = Interaction::default();
        ui.replace(vec![control("back"), control("front")]).unwrap();
        assert!(ui.pointer_down([1.0, 1.0]));
        assert!(ui.pointer_down([30.0, 30.0]));
        assert_eq!(ui.pointer_up([1.0, 1.0]).as_deref(), Some("front"));
        assert_eq!(ui.pointer_up([1.0, 1.0]), None);
        ui.pointer_down([1.0, 1.0]);
        assert_eq!(ui.pointer_up([20.0, 1.0]), None);
        assert!(!ui.pointer_down([20.0, 1.0]));
        assert_eq!(ui.pointer_up([1.0, 1.0]), None);
        ui.pointer_down([1.0, 1.0]);
        ui.blur();
        assert_eq!(ui.pointer_up([1.0, 1.0]), None);
        ui.pointer_down([1.0, 1.0]);
        ui.replace(vec![control("back")]).unwrap();
        assert_eq!(ui.pointer_up([1.0, 1.0]), None);
    }
    #[test]
    fn rejected_revision_preserves_live_interaction() {
        let mut ui = Interaction::default();
        ui.replace(vec![control("live")]).unwrap();
        ui.pointer_down([1.0, 1.0]);
        let mut invalid = control("bad");
        invalid.bounds.width = f64::NAN;
        for controls in [
            vec![control("")],
            vec![control("same"), control("same")],
            vec![invalid],
            vec![control("x"); 4097],
        ] {
            assert_eq!(ui.replace(controls), Err(InvalidControls));
            assert_eq!(ui.focused(), Some("live"));
        }
        assert_eq!(ui.pointer_up([1.0, 1.0]).as_deref(), Some("live"));
    }

    #[test]
    fn pointer_ownership_survives_close_but_never_steals_game_press() {
        let mut ui = Interaction::default();
        ui.replace(vec![control("button")]).unwrap();
        assert!(ui.route(Input::PointerDown([1.0, 1.0])).consumed);
        ui.replace(vec![]).unwrap();
        assert!(ui.route(Input::PointerDown([1.0, 1.0])).consumed);
        assert_eq!(
            ui.route(Input::PointerUp([1.0, 1.0])),
            Routed {
                consumed: true,
                activated: None
            }
        );
        assert_eq!(ui.route(Input::PointerUp([1.0, 1.0])), Routed::default());
        assert!(!ui.route(Input::PointerDown([1.0, 1.0])).consumed);
        ui.replace(vec![control("button")]).unwrap();
        assert!(!ui.route(Input::PointerDown([1.0, 1.0])).consumed);
        assert_eq!(ui.route(Input::PointerUp([1.0, 1.0])), Routed::default());
    }

    #[test]
    fn keyboard_repeat_release_and_reverse_navigation() {
        let mut ui = Interaction::default();
        ui.replace(vec![control("first"), control("last")]).unwrap();
        for _ in 0..3 {
            assert!(
                ui.route(Input::KeyDown {
                    key: Key::Tab,
                    shift: true
                })
                .consumed
            );
        }
        assert_eq!(ui.focused(), Some("last"));
        assert_eq!(
            ui.route(Input::KeyUp(Key::Tab)),
            Routed {
                consumed: true,
                activated: None
            }
        );
        for key in [Key::Enter, Key::Space] {
            for _ in 0..3 {
                assert_eq!(
                    ui.route(Input::KeyDown { key, shift: false }),
                    Routed {
                        consumed: true,
                        activated: None
                    }
                );
            }
            assert_eq!(
                ui.route(Input::KeyUp(key)),
                Routed {
                    consumed: true,
                    activated: Some("last".into())
                }
            );
            assert_eq!(ui.route(Input::KeyUp(key)), Routed::default());
        }
    }

    #[test]
    fn focus_lifecycle_cancels_keyboard_activation() {
        let mut ui = Interaction::default();
        ui.replace(vec![control("first"), control("last")]).unwrap();
        ui.tab(false);
        ui.route(Input::KeyDown {
            key: Key::Space,
            shift: false,
        });
        ui.tab(false);
        ui.tab(false); // Leaving then returning must not revive capture.
        assert_eq!(
            ui.route(Input::KeyUp(Key::Space)),
            Routed {
                consumed: true,
                activated: None
            }
        );
        ui.route(Input::KeyDown {
            key: Key::Enter,
            shift: false,
        });
        let mut disabled = control("first");
        disabled.enabled = false;
        ui.replace(vec![disabled, control("last")]).unwrap();
        assert_eq!(
            ui.route(Input::KeyUp(Key::Enter)),
            Routed {
                consumed: true,
                activated: None
            }
        );
        ui.tab(false);
        ui.route(Input::KeyDown {
            key: Key::Enter,
            shift: false,
        });
        ui.route(Input::Blur);
        assert_eq!(ui.route(Input::KeyUp(Key::Enter)), Routed::default());
        assert_eq!(ui.focused(), None);
    }

    #[test]
    fn keyboard_ownership_and_atomic_capacity_admission() {
        let mut ui = Interaction::default();
        assert!(
            !ui.route(Input::KeyDown {
                key: Key::Enter,
                shift: false
            })
            .consumed
        );
        let controls: Vec<_> = (0..4096).map(|i| control(&format!("button:{i}"))).collect();
        ui.replace(controls.clone()).unwrap();
        ui.tab(false);
        assert!(
            !ui.route(Input::KeyDown {
                key: Key::Enter,
                shift: false
            })
            .consumed
        );
        assert_eq!(ui.route(Input::KeyUp(Key::Enter)), Routed::default());
        ui.route(Input::KeyDown {
            key: Key::Enter,
            shift: false,
        });
        let mut oversized = controls;
        oversized.push(control("overflow"));
        assert_eq!(ui.replace(oversized), Err(InvalidControls));
        assert_eq!(
            ui.route(Input::KeyUp(Key::Enter)),
            Routed {
                consumed: true,
                activated: Some("button:0".into())
            }
        );
    }
}
