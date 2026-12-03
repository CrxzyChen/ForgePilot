//! Diagnostic-only OS adapter, copied into an isolated binary by the probe builder.
use std::{cell::RefCell, io, time::Instant};

#[derive(Clone, Copy)]
struct Stamp { wall: Instant, cpu: u64, cycles: u64 }
impl Stamp {
    fn read() -> io::Result<Self> {
        let [cpu, cycles] = n08_thread_counter::read_current_thread()?;
        Ok(Self { wall: Instant::now(), cpu, cycles })
    }
    fn delta(self, before: Self) -> [u64; 3] {
        [u64::try_from(self.wall.duration_since(before.wall).as_nanos()).expect("wall overflow"),
         self.cpu.checked_sub(before.cpu).expect("CPU counter regressed"),
         self.cycles.checked_sub(before.cycles).expect("cycle counter regressed")]
    }
}
#[derive(Default)]
struct Trace { enabled: bool, blocks: u64, row: [u64; 10] }
thread_local! { static TRACE: RefCell<Trace> = RefCell::new(Trace::default()); }
pub fn init(enabled: bool) -> io::Result<()> {
    if enabled { Stamp::read()?; }
    TRACE.with_borrow_mut(|t| *t = Trace { enabled, ..Trace::default() });
    Ok(())
}
pub struct Sample { start: Stamp, advance: Option<Stamp> }
impl Sample {
    pub fn begin() -> Option<Self> {
        TRACE.with_borrow(|t| t.enabled && t.blocks < 120)
            .then(|| Self { start: Stamp::read().expect("N08_THREAD_COUNTER_FAILED"), advance: None })
    }
    pub fn advanced(&mut self) {
        self.advance = Some(Stamp::read().expect("N08_THREAD_COUNTER_FAILED"));
    }
    pub fn finish(self, tick: u64, simulation_ms: f64) {
        let end = Stamp::read().expect("N08_THREAD_COUNTER_FAILED");
        let advance = self.advance.expect("missing advance boundary");
        let a = advance.delta(self.start);
        let e = end.delta(advance);
        assert!(simulation_ms.is_finite() && simulation_ms >= 0.0);
        TRACE.with_borrow_mut(|t| {
            if t.row[2] == 0 { t.row[0] = tick; }
            else { assert_eq!(tick, t.row[1] + 1, "N08_TRACE_NONCONTIGUOUS"); }
            t.row[1] = tick;
            t.row[2] += 1;
            for i in 0..3 { t.row[3+i] += a[i]; t.row[6+i] += e[i]; }
            t.row[9] += (simulation_ms * 1_000_000.0).round() as u64;
            if t.row[2] == 60 {
                eprintln!("{}", serde_json::json!({
                    "version": "native-thread-cost/1", "block": t.blocks, "row": t.row
                }));
                t.blocks += 1;
                t.row = [0; 10];
            }
        });
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn real_current_thread_counters_are_monotonic_and_disabled_is_quiet() {
        init(false).unwrap();
        assert!(Sample::begin().is_none());
        let first = Stamp::read().unwrap();
        let until = Instant::now() + std::time::Duration::from_millis(40);
        let mut value = 1_u64;
        while Instant::now() < until {
            value = std::hint::black_box(value.wrapping_mul(1664525).wrapping_add(1013904223));
        }
        let delta = Stamp::read().unwrap().delta(first);
        assert!(delta[0] > 0 && delta[1] > 0 && delta[2] > 0);
        init(true).unwrap();
        TRACE.with_borrow_mut(|t| t.blocks = 120);
        assert!(Sample::begin().is_none());
        init(false).unwrap();
    }
    #[test]
    fn aggregated_phase_units_and_sixty_sample_boundary() {
        init(true).unwrap();
        for tick in 1..60 {
            let mut sample = Sample::begin().unwrap();
            sample.advanced();
            sample.finish(tick, 1.25);
        }
        TRACE.with_borrow(|t| {
            assert_eq!(t.blocks, 0);
            assert_eq!(&t.row[..3], &[1,59,59]);
            assert_eq!(t.row[9], 59 * 1_250_000);
        });
        let mut sample = Sample::begin().unwrap();
        sample.advanced();
        sample.finish(60, 1.25);
        TRACE.with_borrow(|t| { assert_eq!(t.blocks, 1); assert_eq!(t.row, [0;10]); });
        init(false).unwrap();
    }
}
