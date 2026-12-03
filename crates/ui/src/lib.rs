//! Engine layout math in logical pixels. No renderer, OS, clocks or game state.
//! This is an internal foundation; indices from `list_range` are not protocol IDs.
pub mod accessibility;

/// Maximum admitted logical coordinate and wheel magnitude.
pub const LIMIT: f64 = 1_000_000_000.0;

pub mod edit;
pub mod document;
pub mod document_v2;
pub mod interaction;
pub mod session;
pub use ai_game_core::text;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum LayoutError {
    InvalidGeometry,
    InvalidScale,
    InvalidAnchors,
    InvalidList,
}

#[derive(Debug, Clone, Copy, PartialEq, serde::Serialize)]
pub struct Rect {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

fn bounded(value: f64) -> bool {
    value.is_finite() && value.abs() <= LIMIT
}

impl Rect {
    /// # Errors
    /// Rejects nonfinite, out-of-budget or negative-sized geometry.
    pub fn new(x: f64, y: f64, width: f64, height: f64) -> Result<Self, LayoutError> {
        if ![x, y, width, height, x + width, y + height]
            .into_iter()
            .all(bounded)
            || width < 0.0
            || height < 0.0
        {
            return Err(LayoutError::InvalidGeometry);
        }
        Ok(Self {
            x,
            y,
            width,
            height,
        })
    }
    #[must_use]
    pub fn contains(self, point: [f64; 2]) -> bool {
        // Half-open boundaries prevent adjacent controls from both accepting a hit.
        Self::new(self.x, self.y, self.width, self.height).is_ok()
            && point.into_iter().all(bounded)
            && self.width > 0.0
            && self.height > 0.0
            && point[0] >= self.x
            && point[1] >= self.y
            && point[0] < self.x + self.width
            && point[1] < self.y + self.height
    }
    /// # Errors
    /// Rejects invalid input rectangles or out-of-budget results.
    pub fn intersect(self, other: Self) -> Result<Self, LayoutError> {
        Self::new(self.x, self.y, self.width, self.height)?;
        Self::new(other.x, other.y, other.width, other.height)?;
        let x = self.x.max(other.x);
        let y = self.y.max(other.y);
        Self::new(
            x,
            y,
            (self.x + self.width).min(other.x + other.width).max(x) - x,
            (self.y + self.height).min(other.y + other.height).max(y) - y,
        )
    }
}

/// Resolve normalized parent anchors with logical-pixel edge offsets.
/// Min/max offsets describe edges, so fixed and stretched rectangles share a rule.
/// # Errors
/// Rejects invalid geometry and reversed or out-of-range anchors.
pub fn anchored(
    parent: Rect,
    min: [f64; 2],
    max: [f64; 2],
    offsets: [f64; 4],
) -> Result<Rect, LayoutError> {
    Rect::new(parent.x, parent.y, parent.width, parent.height)?;
    if !min
        .into_iter()
        .chain(max)
        .all(|v| v.is_finite() && (0.0..=1.0).contains(&v))
        || min[0] > max[0]
        || min[1] > max[1]
    {
        return Err(LayoutError::InvalidAnchors);
    }
    if !offsets.into_iter().all(bounded) {
        return Err(LayoutError::InvalidGeometry);
    }
    let x = parent.x + parent.width * min[0] + offsets[0];
    let y = parent.y + parent.height * min[1] + offsets[1];
    let right = parent.x + parent.width * max[0] + offsets[2];
    let bottom = parent.y + parent.height * max[1] + offsets[3];
    Rect::new(x, y, right - x, bottom - y)
}

/// Host must provide the actual display scale; this does not query or emulate DPI.
/// # Errors
/// Rejects nonpositive/nonfinite scale and out-of-budget coordinates.
pub fn logical_point(physical: [f64; 2], scale: f64) -> Result<[f64; 2], LayoutError> {
    if !scale.is_finite() || scale <= 0.0 {
        return Err(LayoutError::InvalidScale);
    }
    let point = [physical[0] / scale, physical[1] / scale];
    if !physical.into_iter().chain(point).all(bounded) {
        return Err(LayoutError::InvalidGeometry);
    }
    Ok(point)
}

#[derive(Debug, Clone, PartialEq)]
pub struct VisibleRows {
    pub scroll: f64,
    pub first: usize,
    pub end: usize,
}

/// O(1) fixed-height list window, end-exclusive; consumers resolve semantic row IDs.
/// # Errors
/// Rejects more than 100,000 rows, invalid dimensions or out-of-budget extent.
// count is bounded to 100,000; floor/ceil are intentionally converted to indices
// and clamped to count. All inputs are finite and the quotients are nonnegative.
#[allow(
    clippy::cast_precision_loss,
    clippy::cast_possible_truncation,
    clippy::cast_sign_loss
)]
pub fn list_range(
    count: usize,
    row_height: f64,
    viewport_height: f64,
    requested_scroll: f64,
) -> Result<VisibleRows, LayoutError> {
    if count > 100_000
        || ![row_height, viewport_height, requested_scroll]
            .into_iter()
            .all(bounded)
        || row_height <= 0.0
        || viewport_height < 0.0
    {
        return Err(LayoutError::InvalidList);
    }
    let extent = count as f64 * row_height;
    if !bounded(extent) {
        return Err(LayoutError::InvalidList);
    }
    let scroll = requested_scroll.clamp(0.0, (extent - viewport_height).max(0.0));
    let first = ((scroll / row_height).floor() as usize).min(count);
    let end = if viewport_height == 0.0 {
        first
    } else {
        (((scroll + viewport_height) / row_height).ceil() as usize).min(count)
    };
    Ok(VisibleRows { scroll, first, end })
}

#[cfg(test)]
#[allow(clippy::float_cmp)] // Integer-valued fixtures must be exactly reproducible.
mod tests {
    use super::*;
    #[test]
    fn anchored_menu_scales_without_scaling_margins() {
        for (w, h) in [(1280.0, 720.0), (1920.0, 1080.0)] {
            let panel = anchored(
                Rect::new(0.0, 0.0, w, h).unwrap(),
                [0.0, 0.0],
                [1.0, 1.0],
                [20.0, 30.0, -20.0, -30.0],
            )
            .unwrap();
            assert_eq!(panel, Rect::new(20.0, 30.0, w - 40.0, h - 60.0).unwrap());
            let button =
                anchored(panel, [1.0, 1.0], [1.0, 1.0], [-120.0, -40.0, -20.0, -10.0]).unwrap();
            assert_eq!(button.width, 100.0);
            assert_eq!(button.height, 30.0);
            for scale in [1.0, 1.5] {
                assert!(
                    button.contains(
                        logical_point([(button.x + 1.0) * scale, (button.y + 1.0) * scale], scale)
                            .unwrap()
                    )
                );
                assert!(
                    !button.contains(
                        logical_point(
                            [(button.x + 100.0) * scale, (button.y + 1.0) * scale],
                            scale
                        )
                        .unwrap()
                    )
                );
            }
        }
    }
    #[test]
    fn clipping_and_half_open_hit_boundaries() {
        let parent = Rect::new(10.0, 10.0, 100.0, 100.0).unwrap();
        let child = Rect::new(0.0, 90.0, 150.0, 50.0)
            .unwrap()
            .intersect(parent)
            .unwrap();
        assert_eq!(child, Rect::new(10.0, 90.0, 100.0, 20.0).unwrap());
        assert!(child.contains([10.0, 90.0]));
        assert!(!child.contains([110.0, 100.0]));
        assert!(!child.contains([50.0, 110.0]));
        assert!(
            !parent
                .intersect(Rect::new(200.0, 200.0, 10.0, 10.0).unwrap())
                .unwrap()
                .contains([200.0, 200.0])
        );
    }
    #[test]
    fn hundred_row_list_reaches_both_ends_and_partial_rows() {
        assert_eq!(
            list_range(100, 24.0, 240.0, 0.0).unwrap(),
            VisibleRows {
                scroll: 0.0,
                first: 0,
                end: 10
            }
        );
        assert_eq!(
            list_range(100, 24.0, 240.0, 1.0).unwrap(),
            VisibleRows {
                scroll: 1.0,
                first: 0,
                end: 11
            }
        );
        assert_eq!(
            list_range(100, 24.0, 240.0, 10000.0).unwrap(),
            VisibleRows {
                scroll: 2160.0,
                first: 90,
                end: 100
            }
        );
        assert_eq!(list_range(100, 24.0, 240.0, -10.0).unwrap().first, 0);
        assert_eq!(list_range(0, 24.0, 240.0, 0.0).unwrap().end, 0);
        assert_eq!(
            list_range(100, 24.0, 0.0, 24.0).unwrap(),
            VisibleRows {
                scroll: 24.0,
                first: 1,
                end: 1
            }
        );
    }
    #[test]
    fn invalid_values_do_not_enter_layout() {
        for v in [f64::NAN, f64::INFINITY, -f64::INFINITY] {
            assert!(Rect::new(v, 0.0, 10.0, 10.0).is_err());
            assert!(logical_point([0.0, 0.0], v).is_err());
            assert!(list_range(100, 24.0, 240.0, v).is_err());
        }
        assert!(Rect::new(0.0, 0.0, -1.0, 1.0).is_err());
        assert!(list_range(100_001, 24.0, 240.0, 0.0).is_err());
        assert!(list_range(100, 0.0, 240.0, 0.0).is_err());
        assert!(logical_point([0.0, 0.0], 0.0).is_err());
        assert!(
            anchored(
                Rect::new(0.0, 0.0, 100.0, 100.0).unwrap(),
                [0.8, 0.0],
                [0.2, 1.0],
                [0.0; 4]
            )
            .is_err()
        );
    }
}
