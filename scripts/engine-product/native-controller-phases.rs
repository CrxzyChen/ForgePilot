// Appended only to the isolated diagnostic counter adapter.
use std::{cell::RefCell, collections::VecDeque, time::Instant};
pub struct PhaseStamp(Instant, [u64; 2]);
pub fn phase_begin() -> PhaseStamp {
    PhaseStamp(Instant::now(), read_current_thread().expect("PHASE_COUNTER"))
}
thread_local! {
    static PHASES: RefCell<VecDeque<[u64; 5]>> = RefCell::new(VecDeque::with_capacity(4096));
}
pub fn phase_end(stage: u64, tick: u64, start: PhaseStamp) {
    let counters = read_current_thread().expect("PHASE_COUNTER");
    let row = [stage, tick, start.0.elapsed().as_nanos().try_into().unwrap(),
               counters[0].checked_sub(start.1[0]).unwrap(),
               counters[1].checked_sub(start.1[1]).unwrap()];
    PHASES.with_borrow_mut(|rows| {
        if rows.len() == 4096 { rows.pop_front(); }
        rows.push_back(row);
    });
}
pub fn phase_rows() -> Vec<[u64; 5]> {
    PHASES.with_borrow(|rows| rows.iter().copied().collect())
}
