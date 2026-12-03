//! Host-only binding-entry diagnostics, independent of authoritative state.
use serde::Serialize;
use std::cell::Cell;

const MAX_EXACT: u64 = (1_u64 << 53) - 1;

#[derive(Debug, Clone, Copy)]
pub enum Access {
    ReadField,
    WriteField,
    ReadBatch,
    WriteBatch,
    ReadView,
    ViewRead,
}

/// Cumulative entries after QuickJS argument conversion, including rejected calls.
/// A batch is one entry, not a count of its elements. No guest access is exposed.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct SdkAccessWork {
    pub version: &'static str,
    pub read_field: u64,
    pub write_field: u64,
    pub read_batch: u64,
    pub write_batch: u64,
    pub read_view: u64,
    pub view_read: u64,
    pub overflowed: bool,
}

/// Host-only cumulative spatial SDK entries; not index traversal or hit counts.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct SdkSpatialWork {
    pub version: &'static str,
    pub query_spatial_snapshot: u64,
    pub overflowed: bool,
}

#[derive(Debug, Default)]
pub(super) struct Counters {
    entries: [Cell<u64>; 6],
    overflowed: Cell<bool>,
    spatial_entries: Cell<u64>,
    spatial_overflowed: Cell<bool>,
}

impl Counters {
    pub(super) fn note_spatial_query(&self) {
        if self.spatial_entries.get() == MAX_EXACT {
            self.spatial_overflowed.set(true);
        } else {
            self.spatial_entries.set(self.spatial_entries.get() + 1);
        }
    }

    pub(super) fn spatial_snapshot(&self) -> SdkSpatialWork {
        SdkSpatialWork {
            version: "native-sdk-spatial-counters/1",
            query_spatial_snapshot: self.spatial_entries.get(),
            overflowed: self.spatial_overflowed.get(),
        }
    }

    pub(super) fn note(&self, access: Access) {
        let counter = &self.entries[access as usize];
        if counter.get() == MAX_EXACT {
            self.overflowed.set(true);
        } else {
            counter.set(counter.get() + 1);
        }
    }

    pub(super) fn snapshot(&self) -> SdkAccessWork {
        SdkAccessWork {
            version: "native-sdk-access-counters/1",
            read_field: self.entries[Access::ReadField as usize].get(),
            write_field: self.entries[Access::WriteField as usize].get(),
            read_batch: self.entries[Access::ReadBatch as usize].get(),
            write_batch: self.entries[Access::WriteBatch as usize].get(),
            read_view: self.entries[Access::ReadView as usize].get(),
            view_read: self.entries[Access::ViewRead as usize].get(),
            overflowed: self.overflowed.get(),
        }
    }
}

#[cfg(test)]
#[test]
fn saturation_is_explicit_and_does_not_wrap_other_counters() {
    let counters = Counters::default();
    counters.entries[0].set(MAX_EXACT - 1);
    counters.note(Access::ReadField);
    assert!(!counters.snapshot().overflowed);
    counters.note(Access::ReadField);
    counters.note(Access::WriteBatch);
    let snapshot = counters.snapshot();
    assert_eq!(snapshot.read_field, MAX_EXACT);
    assert_eq!(snapshot.write_batch, 1);
    assert!(snapshot.overflowed);
}

#[cfg(test)]
#[test]
fn spatial_saturation_is_separate_from_component_access() {
    let counters = Counters::default();
    counters.spatial_entries.set(MAX_EXACT - 1);
    counters.note_spatial_query();
    assert!(!counters.spatial_snapshot().overflowed);
    counters.note_spatial_query();
    assert_eq!(
        counters.spatial_snapshot().query_spatial_snapshot,
        MAX_EXACT
    );
    assert!(counters.spatial_snapshot().overflowed);
    assert!(!counters.snapshot().overflowed);
    assert_eq!(counters.snapshot().read_field, 0);
}
