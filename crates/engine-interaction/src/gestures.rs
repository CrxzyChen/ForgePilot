//! Optional screen gestures shared by touch and the primary mouse button.
use ai_game_platform_api::input::devices::Phase;

pub const POINT_X: &str = "TouchPointX";
pub const POINT_Y: &str = "TouchPointY";
pub const POINT_DOWN: &str = "TouchPointDown";
pub const POINT_CANCEL: &str = "TouchPointCancel";

pub fn is_point_binding(key: &str) -> bool {
    matches!(key, POINT_X | POINT_Y | POINT_DOWN | POINT_CANCEL)
}

pub const TAP_X: &str = "TouchTapX";
pub const TAP_Y: &str = "TouchTapY";
pub const TAP: &str = "TouchTap";
pub const SWIPE_LEFT: &str = "TouchSwipeLeft";
pub const SWIPE_RIGHT: &str = "TouchSwipeRight";

pub fn is_binding(key: &str) -> bool {
    matches!(key, TAP_X | TAP_Y | TAP | SWIPE_LEFT | SWIPE_RIGHT) || is_point_binding(key) || crate::thumb_controls::is_binding(key)
}

pub fn valid_binding(key: &str, kind: Option<&str>) -> bool {
    match key {
        TAP_X | TAP_Y | POINT_X | POINT_Y => kind == Some("number"),
        TAP | SWIPE_LEFT | SWIPE_RIGHT | POINT_DOWN | POINT_CANCEL => matches!(kind, Some("boolean" | "number")),
        crate::thumb_controls::ZONE => matches!(kind, Some("boolean" | "number")),
        _ => crate::thumb_controls::is_binding(key) && kind == Some("number"),
    }
}

#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Source {
    Touch,
    Mouse,
}

pub enum Gesture {
    Tap([f64; 2]),
    Swipe(&'static str),
}

pub enum Point {
    Start([f64; 2]),
    Move([f64; 2]),
    End([f64; 2]),
    Cancel,
}

#[derive(Default)]
pub struct Update {
    pub point: Option<Point>,
    pub gesture: Option<Gesture>,
}

struct Contact {
    source: Source,
    start: [f64; 2],
    size: [u32; 2],
    dragged: bool,
}

#[derive(Default)]
pub struct Gestures {
    contact: Option<Contact>,
    pub(crate) points: bool,
}

impl Gestures {
    pub fn cancel(&mut self) {
        self.contact = None;
    }

    pub fn with_points(points: bool) -> Self {
        Self { points, ..Default::default() }
    }

    pub fn observe(
        &mut self,
        source: Source,
        phase: Phase,
        pos: [f64; 2],
        size: [u32; 2],
        owned: bool,
    ) -> Update {
        let mut update = Update::default();
        if self.points && self.contact.as_ref().is_some_and(|c| c.source != source) {
            return update;
        }
        let invalid = size.contains(&0) || pos.iter().zip(size)
            .any(|(&value, limit)| !(0. ..=f64::from(limit)).contains(&value));
        if owned || invalid || phase == Phase::Cancel
            || (phase != Phase::Start && self.contact.as_ref().is_some_and(|c| c.source == source && c.size != size)) {
            if self.contact.take().is_some() && self.points { update.point = Some(Point::Cancel); }
            return update;
        }
        let [width, height] = size.map(f64::from);
        // Both discrete and continuous gestures use camera-plane half viewport heights.
        let normalized = || [(2. * pos[0] - width) / height, 1. - 2. * pos[1] / height];
        if phase == Phase::Start {
            if self.points && self.contact.is_some() { return update; }
            self.contact = Some(Contact { source, start: pos, size, dragged: false });
            if self.points { update.point = Some(Point::Start(normalized())); }
            return update;
        }
        let Some(contact) = self.contact.as_mut() else { return update; };
        if contact.source != source { return update; }
        let dx = pos[0] - contact.start[0];
        let dy = pos[1] - contact.start[1];
        let short_side = f64::from(size[0].min(size[1]));
        contact.dragged |= dx.hypot(dy) > short_side * 0.025;
        if phase != Phase::End {
            if self.points { update.point = Some(Point::Move(normalized())); }
            return update;
        }
        if self.points { update.point = Some(Point::End(normalized())); }
        if !contact.dragged {
            update.gesture = Some(Gesture::Tap(normalized()));
        } else if dx.abs() >= short_side * 0.10 && dx.abs() >= 1.45 * dy.abs() {
            update.gesture = Some(Gesture::Swipe(if dx < 0. { SWIPE_LEFT } else { SWIPE_RIGHT }));
        }
        self.cancel();
        update
    }
}
