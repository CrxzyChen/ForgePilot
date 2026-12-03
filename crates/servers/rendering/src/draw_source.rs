//! Immutable, detached display parts. Materialization belongs to the consumer.
use serde_json::Value;
use std::{
    ops::Deref,
    sync::{Arc, Weak},
};

#[derive(Debug)]
pub struct Part {
    rows: (Vec<Value>, Vec<Value>),
    private_binding: bool,
    world_primitives: bool,
    pub charge: Result<crate::input_charge::ProjectionCharge, String>,
}
impl Part {
    pub fn new(rows: (Vec<Value>, Vec<Value>)) -> Arc<Self> {
        let charge = crate::input_charge::projection_charge(&rows.0, &rows.1);
        let private_binding = rows.1.iter().any(private_binding);
        let world_primitives = rows.1.iter().any(world_primitive);
        Arc::new(Self { rows, private_binding, world_primitives, charge })
    }
}
impl Deref for Part {
    type Target = (Vec<Value>, Vec<Value>);
    fn deref(&self) -> &Self::Target {
        &self.rows
    }
}
/// Immutable row ownership and ordering, detached from the preparation Scene.
/// Indices are private allocation addresses, never serialized as semantic IDs.
#[derive(Debug)]
pub struct Drawables {
    parts: Vec<Arc<Part>>,
    order: Vec<(usize, usize)>,
    private_binding: bool,
    world_primitives: bool,
    pub charge: crate::input_charge::ProjectionCharge,
}
impl Drawables {
    #[cfg(feature = "inspection")]
    pub fn inspect_parts(&self) -> &[Arc<Part>] {
        &self.parts
    }
    pub fn new(parts: Vec<Arc<Part>>, selected: bool) -> Result<Self, String> {
        let mut order = parts
            .iter()
            .enumerate()
            .flat_map(|(p, part)| (0..part.1.len()).map(move |r| (p, r)))
            .collect::<Vec<_>>();
        if selected {
            order.sort_by(|&(ap, ar), &(bp, br)| {
                let a = &parts[ap].1[ar];
                let b = &parts[bp].1[br];
                a["layer"]
                    .as_f64()
                    .unwrap_or(0.)
                    .total_cmp(&b["layer"].as_f64().unwrap_or(0.))
                    .then_with(|| a["id"].as_str().cmp(&b["id"].as_str()))
            });
        }
        let mut charge = crate::input_charge::ProjectionCharge {
            bytes: std::mem::size_of::<Self>()
                + 32
                + parts.capacity() * std::mem::size_of::<Arc<Part>>()
                + order.capacity() * std::mem::size_of::<(usize, usize)>(),
            nodes: 0,
        };
        for p in &parts {
            let c = p.charge.as_ref().map_err(Clone::clone)?;
            charge.bytes = charge
                .bytes
                .checked_add(c.bytes + std::mem::size_of::<Part>() + 32)
                .ok_or("NATIVE_DELIVERY_MESSAGE_BYTES")?;
            charge.nodes = charge
                .nodes
                .checked_add(c.nodes)
                .ok_or("NATIVE_DELIVERY_CHARGE_LIMIT")?;
        }
        if charge.bytes > crate::input_charge::frame_limit() {
            return Err("NATIVE_DELIVERY_MESSAGE_BYTES".into());
        }
        if charge.nodes > 262144 {
            return Err("NATIVE_DELIVERY_CHARGE_LIMIT".into());
        }
        let private_binding = parts.iter().any(|p| p.private_binding);
        let world_primitives = parts.iter().any(|p| p.world_primitives);
        Ok(Self {
            parts,
            order,
            private_binding,
            world_primitives,
            charge,
        })
    }
    pub fn iter(&self) -> DrawIter<'_> {
        DrawIter::Shared {
            data: self,
            order: self.order.iter(),
        }
    }
}
#[derive(Clone)]
pub enum DrawIter<'a> {
    Plain(std::slice::Iter<'a, Value>),
    Shared {
        data: &'a Drawables,
        order: std::slice::Iter<'a, (usize, usize)>,
    },
}
impl<'a> Iterator for DrawIter<'a> {
    type Item = &'a Value;
    fn next(&mut self) -> Option<Self::Item> {
        match self {
            Self::Plain(i) => i.next(),
            Self::Shared { data, order } => order.next().map(|&(p, r)| &data.parts[p].1[r]),
        }
    }
    fn size_hint(&self) -> (usize, Option<usize>) {
        match self {
            Self::Plain(i) => i.size_hint(),
            Self::Shared { order, .. } => order.size_hint(),
        }
    }
}
impl ExactSizeIterator for DrawIter<'_> {}

pub(crate) fn private_binding(row: &Value) -> bool {
    row["animation"]["schemaVersion"] == crate::native_controller_presentation::BINDING
}

pub(crate) fn world_primitive(row: &Value) -> bool {
    row.get("visible").and_then(Value::as_bool) != Some(false)
        && !matches!(row.get("space").and_then(Value::as_str), Some("ui" | "3d"))
}

impl DrawIter<'_> {
    // Only use the summaries for the exact immutable publication. Plain JSON,
    // custom row orders and partially consumed iterators take the original checks.
    pub(crate) fn frame_flags(&self) -> Option<(bool, bool)> {
        match self {
            Self::Shared { data, order } if std::ptr::eq(order.as_slice(), data.order.as_slice()) =>
                Some((data.private_binding, data.world_primitives)),
            _ => None,
        }
    }
}

#[cfg(test)]
mod frame_summary_tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn immutable_summaries_match_plain_rows_and_do_not_apply_to_subsets() {
        let mesh = Part::new((vec![], vec![json!({"space":"3d"}), json!({"space":"ui"})]));
        let hidden = Part::new((vec![], vec![json!({"visible":false,"animation":{
            "schemaVersion":crate::native_controller_presentation::BINDING}})]));
        let two_d = Part::new((vec![], vec![json!({"primitive":"rect"})]));
        for (parts, expected) in [
            (vec![mesh.clone()], (false, false)),
            (vec![mesh.clone(), hidden.clone()], (true, false)),
            (vec![mesh.clone(), two_d.clone()], (false, true)),
            (vec![two_d, hidden, mesh], (true, true)),
        ] {
            let data = Drawables::new(parts, true).unwrap();
            let expected_by_scan = (data.iter().any(private_binding), data.iter().any(world_primitive));
            assert_eq!(data.iter().frame_flags(), Some(expected));
            assert_eq!(expected, expected_by_scan);
            let mut partial = data.iter();
            partial.next();
            assert_eq!(partial.frame_flags(), None);
            assert_eq!(DrawIter::Plain([].iter()).frame_flags(), None);
        }
    }
}
pub trait DrawSource {
    fn header(&self) -> &Value;
    fn draws(&self) -> DrawIter<'_>;
    /// Retain one detached input while a bounded resource read is pending.
    /// Ordinary shared snapshots override this without materializing draw rows.
    fn retained(&self) -> (Arc<Value>, Option<Arc<Drawables>>) {
        (Arc::new(self.header().clone()), None)
    }
}
impl DrawSource for Value {
    fn header(&self) -> &Value {
        self
    }
    fn draws(&self) -> DrawIter<'_> {
        DrawIter::Plain(
            self["payload"]["drawables"]
                .as_array()
                .map_or(&[][..], Vec::as_slice)
                .iter(),
        )
    }
}
impl serde::Serialize for Drawables {
    fn serialize<S: serde::Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        use serde::ser::SerializeSeq;
        let mut seq = s.serialize_seq(Some(self.order.len()))?;
        for row in self.iter() {
            seq.serialize_element(row)?;
        }
        seq.end()
    }
}
// Private provenance; never deserialized or obtained from a public snapshot.
// Weak ownership retains allocation identity without retaining the source rows.
pub const VERSION_BYTES: usize = 512 * 1024;
pub const VERSION_ENTRIES: usize = 4096;
#[derive(Default)]
pub struct Versions {
    ids: Box<str>,
    entries: Box<[(std::ops::Range<u32>, Weak<Part>)]>,
    bytes: usize,
}
impl Versions {
    pub fn from_parts(parts: &[Arc<Part>], affects: impl Fn(&Value) -> bool) -> Self {
        if parts.iter().map(|p| p.1.len()).sum::<usize>() > VERSION_ENTRIES {
            return Self::default();
        }
        // Borrow immutable rows while checking all IDs, including ineligible
        // rows. One bounded contiguous sort replaces two per-frame trees.
        let mut rows = parts
            .iter()
            .flat_map(|part| {
                part.1
                    .iter()
                    .filter_map(move |row| row["id"].as_str().map(|id| (id, row, part)))
            })
            .collect::<Vec<_>>();
        rows.sort_unstable_by(|a, b| a.0.cmp(b.0));
        if rows.windows(2).any(|pair| pair[0].0 == pair[1].0) {
            return Self::default();
        }
        let mut entries = Vec::with_capacity(rows.len());
        let mut ids = String::new();
        let mut retained = 0;
        for (id, row, part) in rows {
            if row["primitive"] != "mesh3d" || row.get("animation").is_some() || affects(row) {
                continue;
            }
            let bytes = id.len()
                + std::mem::size_of::<(String, Weak<Part>)>()
                + 64
                + std::mem::size_of::<Part>()
                + 2 * std::mem::size_of::<usize>();
            if retained + bytes > VERSION_BYTES {
                continue;
            }
            // The immutable table owns one contiguous string. Replacing a
            // committed version no longer frees one heap allocation per draw.
            let start = ids.len() as u32;
            ids.push_str(id);
            entries.push((start..ids.len() as u32, Arc::downgrade(part)));
            retained += bytes;
        }
        // Retain the conservative original charge; boxing removes spare
        // capacity for skipped rows. The snapshot's draw ordering is unchanged.
        Self {
            ids: ids.into_boxed_str(),
            entries: entries.into_boxed_slice(),
            bytes: retained,
        }
    }
    fn id(&self, span: &std::ops::Range<u32>) -> &str {
        &self.ids[span.start as usize..span.end as usize]
    }
    pub(crate) fn ordered(&self) -> impl Iterator<Item = (&str, &Weak<Part>)> {
        self.entries.iter().map(|(span, part)| (self.id(span), part))
    }
    pub fn get(&self, id: &str) -> Option<&Weak<Part>> {
        self.entries
            .binary_search_by(|(span, _)| self.id(span).cmp(id))
            .ok()
            .map(|i| &self.entries[i].1)
    }
    pub fn retained_bytes(&self) -> usize {
        self.bytes
    }
}
