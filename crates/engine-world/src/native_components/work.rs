//! Non-authoritative cumulative work. Charge bytes use the existing conservative
//! value_charge model; they are not allocator, encoded JSON or GPU byte counts.
use serde::Serialize;
use std::cell::Cell;

const MAX_EXACT: u64 = (1_u64 << 53) - 1;
#[derive(Debug, Clone, Copy)]
pub(super) enum Metric {
    ConvertedNodes,
    ConvertedCharge,
    StagedClones,
    StagedCharge,
    CandidateValidations,
    CandidateCharge,
    FullSnapshots,
    FullSnapshotCharge,
    ProjectedCharge,
}
#[derive(Debug, Default)]
pub(super) struct Counters {
    values: [Cell<u64>; 9],
    overflowed: Cell<bool>,
}
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct WorldWork {
    pub version: &'static str,
    pub converted_value_nodes: u64,
    pub converted_value_charge_bytes: u64,
    pub staged_component_clones: u64,
    pub staged_component_charge_bytes: u64,
    pub candidate_validations: u64,
    pub candidate_charge_bytes: u64,
    pub full_world_snapshots: u64,
    pub full_world_snapshot_charge_bytes: u64,
    pub projected_component_charge_bytes: u64,
    pub query_candidates_visited: u64,
    pub type_index_updates: u64,
    pub overflowed: bool,
}
impl Counters {
    pub(super) fn note(&self, metric: Metric, amount: usize) {
        let counter = &self.values[metric as usize];
        let next = counter.get().saturating_add(amount as u64);
        if next > MAX_EXACT {
            self.overflowed.set(true);
        }
        counter.set(next.min(MAX_EXACT));
    }
    pub(super) fn snapshot(&self, query: super::QueryWork) -> WorldWork {
        let safe = |value: usize| (value as u64).min(MAX_EXACT);
        WorldWork {
            version: "native-world-work/1",
            converted_value_nodes: self.values[0].get(),
            converted_value_charge_bytes: self.values[1].get(),
            staged_component_clones: self.values[2].get(),
            staged_component_charge_bytes: self.values[3].get(),
            candidate_validations: self.values[4].get(),
            candidate_charge_bytes: self.values[5].get(),
            full_world_snapshots: self.values[6].get(),
            full_world_snapshot_charge_bytes: self.values[7].get(),
            projected_component_charge_bytes: self.values[8].get(),
            query_candidates_visited: safe(query.candidates_visited),
            type_index_updates: safe(query.index_updates),
            overflowed: self.overflowed.get()
                || query.candidates_visited as u64 > MAX_EXACT
                || query.index_updates as u64 > MAX_EXACT,
        }
    }
}
impl<V: super::ComponentValidator> super::ResidentComponents<V> {
    /// Called while constructing the detached VM result, without a second traversal.
    pub fn note_sdk_value_conversion(&self, nodes: usize, charge: usize) {
        self.work.note(Metric::ConvertedNodes, nodes);
        self.work.note(Metric::ConvertedCharge, charge);
    }
    /// Host-only snapshot. Failed or rolled-back work still consumed CPU and stays counted.
    #[must_use]
    pub fn world_work(&self) -> WorldWork {
        self.work.snapshot(self.query_work())
    }
}
#[cfg(test)]
#[test]
fn world_work_saturates_and_remains_independent_of_query_and_other_metrics() {
    let counters = Counters::default();
    counters.values[0].set(MAX_EXACT - 1);
    counters.note(Metric::ConvertedNodes, 2);
    counters.note(Metric::StagedClones, 1);
    let snapshot = counters.snapshot(super::QueryWork {
        index_updates: 2,
        candidates_visited: 3,
    });
    assert_eq!(snapshot.converted_value_nodes, MAX_EXACT);
    assert_eq!(snapshot.staged_component_clones, 1);
    assert_eq!(snapshot.query_candidates_visited, 3);
    assert!(snapshot.overflowed);
}
