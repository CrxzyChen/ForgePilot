//! Host-only cumulative traversal and committed index work. No world snapshot,
//! traversal, VM value or authority is created when collecting these scalars.
use super::{ComponentValidator, ResidentComponents};
use crate::native_spatial::{QueryWork, SpatialWork};
use serde::Serialize;
use std::cell::Cell;

const MAX_EXACT: u64 = (1_u64 << 53) - 1;
#[derive(Debug, Default)]
pub(super) struct Counters {
    calls: Cell<u64>,
    visited: Cell<u64>,
    leaves: Cell<u64>,
    max_visited: Cell<u64>,
    max_leaves: Cell<u64>,
    overflowed: Cell<bool>,
}
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct SpatialWorkSnapshot {
    pub version: &'static str,
    pub query_calls: u64,
    pub query_visited_nodes: u64,
    pub query_tested_leaves: u64,
    pub max_query_visited_nodes: u64,
    pub max_query_tested_leaves: u64,
    pub index2d_updates: u64,
    pub index3d_updates: u64,
    pub index2d_refits: u64,
    pub index3d_refits: u64,
    pub index2d_rotations: u64,
    pub index3d_rotations: u64,
    pub overflowed: bool,
}
impl Counters {
    fn add(&self, counter: &Cell<u64>, amount: u64) {
        match counter.get().checked_add(amount) {
            Some(n) if n <= MAX_EXACT => counter.set(n),
            _ => {
                counter.set(MAX_EXACT);
                self.overflowed.set(true);
            }
        }
    }
    fn note(&self, work: QueryWork) {
        self.add(&self.calls, 1);
        self.add(&self.visited, work.visited_nodes as u64);
        self.add(&self.leaves, work.tested_leaves as u64);
        self.max_visited
            .set(self.max_visited.get().max(work.visited_nodes as u64));
        self.max_leaves
            .set(self.max_leaves.get().max(work.tested_leaves as u64));
    }
    fn snapshot(&self, two: SpatialWork, three: SpatialWork) -> SpatialWorkSnapshot {
        let mut overflowed = self.overflowed.get();
        let mut clamp = |n: u64| {
            overflowed |= n > MAX_EXACT;
            n.min(MAX_EXACT)
        };
        let mut result = SpatialWorkSnapshot {
            version: "native-spatial-work/1",
            query_calls: clamp(self.calls.get()),
            query_visited_nodes: clamp(self.visited.get()),
            query_tested_leaves: clamp(self.leaves.get()),
            max_query_visited_nodes: clamp(self.max_visited.get()),
            max_query_tested_leaves: clamp(self.max_leaves.get()),
            index2d_updates: clamp(two.updates),
            index3d_updates: clamp(three.updates),
            index2d_refits: clamp(two.refits),
            index3d_refits: clamp(three.refits),
            index2d_rotations: clamp(two.rotations),
            index3d_rotations: clamp(three.rotations),
            overflowed: false,
        };
        result.overflowed = overflowed;
        result
    }
}
impl<V: ComponentValidator> ResidentComponents<V> {
    /// Count the actual successful query walk, even if a later Tick rolls back.
    /// Rejected pre-walk requests remain in the separate SDK entry counter.
    pub fn note_spatial_traversal(&self, work: QueryWork) {
        self.spatial_work.note(work);
    }
    #[must_use]
    pub fn spatial_work_snapshot(&self) -> SpatialWorkSnapshot {
        self.spatial_work.snapshot(
            self.spatial2d
                .as_ref()
                .map_or_else(SpatialWork::default, |index| index.work()),
            self.spatial3d
                .as_ref()
                .map_or_else(SpatialWork::default, |index| index.work()),
        )
    }
}
#[cfg(test)]
#[test]
fn spatial_work_saturates_explicitly_and_keeps_maxima_and_dimensions_separate() {
    let counters = Counters::default();
    counters.visited.set(MAX_EXACT - 1);
    counters.note(QueryWork {
        visited_nodes: 3,
        tested_leaves: 2,
    });
    let snapshot = counters.snapshot(
        SpatialWork {
            updates: 5,
            refits: 7,
            rotations: 1,
        },
        SpatialWork::default(),
    );
    assert!(snapshot.overflowed);
    assert_eq!(snapshot.query_visited_nodes, MAX_EXACT);
    assert_eq!(snapshot.query_tested_leaves, 2);
    assert_eq!(snapshot.max_query_visited_nodes, 3);
    assert_eq!(snapshot.query_calls, 1);
    assert_eq!(snapshot.index2d_updates, 5);
    assert_eq!(snapshot.index3d_updates, 0);
}
