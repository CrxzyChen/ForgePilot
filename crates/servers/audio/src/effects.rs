//! Fixed stereo bus workspace; coefficients are prepared on the owner thread.
use crate::buses::{Compiled, MAX_BUSES};
#[derive(Clone, Copy)]
pub(crate) struct Plan {
    pub graph: Compiled,
    pub alpha: [f32; MAX_BUSES],
}
impl Plan {
    pub fn new(graph: Compiled, rate: u32) -> Self {
        let mut alpha = [1.; MAX_BUSES];
        for (i, p) in graph.buses.iter().enumerate().take(graph.count) {
            alpha[i] = 1.
                - (-std::f32::consts::TAU * p.cutoff.min(rate as f32 * 0.49) / rate as f32).exp();
        }
        Self { graph, alpha }
    }
}
pub(crate) struct Effects {
    pub plan: Plan,
    history: [[f32; 2]; MAX_BUSES],
    room: crate::advanced::Room,
}
impl Effects {
    pub fn new(plan: Plan, rate: u32) -> Self {
        Self {
            plan,
            history: [[0.; 2]; MAX_BUSES],
            room: crate::advanced::Room::new(rate),
        }
    }
    pub fn reset(&mut self) {
        self.history.fill([0.; 2]);
        self.room.reset();
    }
    pub fn replace(&mut self, plan: Plan) {
        if self.plan.graph != plan.graph { self.room.reset(); }
        for i in 0..MAX_BUSES {
            if self.plan.graph.buses[i].filtered != plan.graph.buses[i].filtered
                || self.plan.alpha[i] != plan.alpha[i]
            {
                self.history[i] = [0.; 2];
            }
        }
        self.plan = plan;
    }
    pub fn frame(&mut self, mut buses: [[f32; 2]; MAX_BUSES]) -> [f32; 2] {
        for &i in self.plan.graph.order.iter().take(self.plan.graph.count) {
            let p = self.plan.graph.buses[i];
            if !p.audible {
                buses[i] = [0.; 2];
                self.history[i] = [0.; 2];
                continue;
            }
            for channel in 0..2 {
                let mut value = buses[i][channel];
                if p.filtered {
                    self.history[i][channel] +=
                        self.plan.alpha[i] * (value - self.history[i][channel]);
                    value = self.history[i][channel];
                }
                value *= p.volume;
                buses[i][channel] = value;
                if let Some(target) = p.target {
                    buses[target][channel] += value * p.send;
                }
            }
        }
        let master = self.plan.graph.master;
        if self.plan.graph.advanced && !self.plan.graph.advanced_bypass && self.plan.graph.buses[master].audible {
            self.room.frame(buses[master])
        } else { self.room.reset(); buses[master] }
    }
}
