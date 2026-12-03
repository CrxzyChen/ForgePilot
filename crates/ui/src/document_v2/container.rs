//! Source-owned row/column allocation, shared by viewport and dependency updates.
use crate::{LayoutError, Rect};
use serde::Deserialize;

#[derive(Debug, Clone, Copy, Deserialize)]
enum Version {
    #[serde(rename = "native-ui-container/1")]
    V1,
}
#[derive(Debug, Clone, Copy, Deserialize)]
enum ItemVersion {
    #[serde(rename = "native-ui-layout-item/1")]
    V1,
}
#[derive(Debug, Clone, Copy, Deserialize)]
enum ContentVersion {
    #[serde(rename = "native-ui-content-height/1")]
    V1,
}
#[derive(Debug, Clone, Copy, Deserialize)]
#[serde(deny_unknown_fields)]
struct ContentHeight {
    version: ContentVersion,
}
#[derive(Debug, Clone, Copy, Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
enum Direction {
    Row,
    Column,
}
#[derive(Debug, Clone, Copy, Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
enum Align {
    Start,
    Center,
    End,
    Stretch,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Container {
    version: Version,
    direction: Direction,
    gap: f64,
    padding: [f64; 4],
    align: Align,
    #[serde(default, deserialize_with = "choice")]
    responsive: Option<Box<Responsive>>,
}
#[derive(Debug, Clone, Copy, Deserialize)]
enum ResponsiveVersion {
    #[serde(rename = "native-ui-responsive/1")]
    V1,
}
#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
struct Responsive {
    version: ResponsiveVersion,
    rules: Vec<Rule>,
}
#[derive(Debug, Clone, Copy, Deserialize)]
#[serde(deny_unknown_fields)]
struct Rule {
    min_width: f64,
    direction: Direction,
    gap: f64,
    padding: [f64; 4],
    align: Align,
}
#[derive(Debug, Clone, Copy, PartialEq)]
pub(super) struct Allocation {
    direction: Direction,
    gap: f64,
    padding: [f64; 4],
    align: Align,
}
#[derive(Debug, Clone, Copy, Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Item {
    version: ItemVersion,
    size: [f64; 2],
    grow: f64,
    #[serde(default, deserialize_with = "choice")]
    content_height: Option<ContentHeight>,
}
pub(super) fn choice<'de, D: serde::Deserializer<'de>, T: Deserialize<'de>>(
    d: D,
) -> Result<Option<T>, D::Error> {
    T::deserialize(d).map(Some)
}
impl Item {
    pub(super) fn with_height(mut self, height: f64) -> Self {
        self.size[1] = height;
        self
    }
    pub(super) fn content_height(self) -> bool {
        self.content_height.is_some()
    }
    pub(super) fn minimum_height(self) -> f64 {
        self.size[1]
    }
    pub(super) fn valid(self) -> bool {
        let ItemVersion::V1 = self.version;
        if let Some(content) = self.content_height {
            let ContentVersion::V1 = content.version;
        }
        self.size
            .into_iter()
            .all(|v| v.is_finite() && (0.0..=1_000_000.0).contains(&v))
            && self.grow.is_finite()
            && (0.0..=100.0).contains(&self.grow)
    }
}
impl Container {
    fn base(&self) -> Allocation {
        Allocation {
            direction: self.direction,
            gap: self.gap,
            padding: self.padding,
            align: self.align,
        }
    }
    pub(super) fn select(&self, width: f64) -> Allocation {
        self.responsive
            .as_ref()
            .and_then(|r| r.rules.iter().rev().find(|r| r.min_width <= width))
            .map_or_else(|| self.base(), Rule::allocation)
    }
    pub(super) fn valid(&self) -> bool {
        let Version::V1 = self.version;
        if !self.base().valid() {
            return false;
        }
        let Some(responsive) = &self.responsive else {
            return true;
        };
        let ResponsiveVersion::V1 = responsive.version;
        if responsive.rules.is_empty() || responsive.rules.len() > 8 {
            return false;
        }
        let mut previous = 0.;
        for rule in &responsive.rules {
            if !rule.min_width.is_finite()
                || rule.min_width <= previous
                || rule.min_width > 1_000_000.
                || !rule.allocation().valid()
            {
                return false;
            }
            previous = rule.min_width;
        }
        true
    }
    pub(super) fn supports_content_height(&self) -> bool {
        self.base().supports_content_height()
            && self.responsive.as_ref().is_none_or(|r| {
                r.rules
                    .iter()
                    .all(|r| r.allocation().supports_content_height())
            })
    }
}
impl Rule {
    fn allocation(&self) -> Allocation {
        Allocation {
            direction: self.direction,
            gap: self.gap,
            padding: self.padding,
            align: self.align,
        }
    }
}
impl Allocation {
    pub(super) fn is_column(self) -> bool {
        matches!(self.direction, Direction::Column)
    }
    pub(super) fn column_width(self, parent: Rect, item: Item) -> f64 {
        if matches!(self.align, Align::Stretch) {
            (parent.width - self.padding[1] - self.padding[3]).max(0.0)
        } else {
            item.size[0]
        }
    }
    pub(super) fn supports_content_height(self) -> bool {
        self.is_column() || !matches!(self.align, Align::Stretch)
    }
    pub(super) fn fit_content_height(
        self,
        parent: Rect,
        allocated: Rect,
        height: f64,
    ) -> Result<Rect, LayoutError> {
        let space = (parent.height - self.padding[0] - self.padding[2] - height).max(0.0);
        let offset = match self.align {
            Align::Center => space / 2.0,
            Align::End => space,
            _ => 0.0,
        };
        Rect::new(
            allocated.x,
            parent.y + self.padding[0] + offset,
            allocated.width,
            height,
        )
    }
    pub(super) fn valid(self) -> bool {
        self.padding
            .into_iter()
            .chain([self.gap])
            .all(|v| v.is_finite() && (0.0..=4096.0).contains(&v))
    }

    // Items follow source child order. No sorting, remeasurement or tree scan.
    pub(super) fn allocate(
        self,
        bounds: Rect,
        items: impl Iterator<Item = Item> + Clone,
    ) -> Result<Vec<Rect>, LayoutError> {
        let [top, right, bottom, left] = self.padding;
        let origin = [bounds.x + left, bounds.y + top];
        let inner = [
            (bounds.width - left - right).max(0.0),
            (bounds.height - top - bottom).max(0.0),
        ];
        let axis = match self.direction {
            Direction::Row => 0,
            Direction::Column => 1,
        };
        let cross = 1 - axis;
        let (mut required, mut weight, mut count) = (0.0, 0.0, 0_usize);
        for item in items.clone() {
            if count > 0 {
                required += self.gap;
            }
            required += item.size[axis];
            weight += item.grow;
            count += 1;
        }
        let extra = (inner[axis] - required).max(0.0);
        let mut cursor = 0.0;
        let mut result = Vec::with_capacity(count);
        for item in items {
            let mut size = item.size;
            size[axis] += if weight > 0.0 {
                extra * (item.grow / weight)
            } else {
                0.0
            };
            let spare = (inner[cross] - size[cross]).max(0.0);
            let offset = match self.align {
                Align::Start => 0.0,
                Align::Center => spare / 2.0,
                Align::End => spare,
                Align::Stretch => {
                    size[cross] = inner[cross];
                    0.0
                }
            };
            let mut position = origin;
            position[axis] += cursor;
            position[cross] += offset;
            result.push(Rect::new(position[0], position[1], size[0], size[1])?);
            cursor += size[axis] + self.gap;
        }
        Ok(result)
    }
}
