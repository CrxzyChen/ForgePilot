//! Bounds for detached transport ownership, not a process/RSS measurement.
use crate::frame::{CommittedFrame, ControllerFrame, PersistenceReceipt, ProjectionRefresh};
use ai_game_runtime::{commit::CommitIdentity, native_execution::PersistenceOutcome};
use serde_json::{Value, json};
use std::mem::size_of;

pub use ai_game_rendering::input_charge::{
    Charge, OUTPUT_BYTES, ProjectionCharge, enter_frame_limit, frame_limit, observer_charge, projection_charge, typed_pose_bytes,
    value_bytes,
};
pub const QUEUE_BYTES: usize = 32 * 1024 * 1024;
pub const INPUT_BYTES: usize = 256 * 1024;
pub const TERMINAL_BYTES: usize = INPUT_BYTES + 64 * 1024;
pub const RESERVATION: usize = OUTPUT_BYTES + 2 * INPUT_BYTES + 64 * 1024;
pub const AGE_NS: i128 = 5_000_000_000;
pub fn queue_limit_for(frame_bytes: usize) -> usize {
    4 * frame_bytes
}
pub fn reservation() -> usize {
    reservation_for(frame_limit())
}
pub fn reservation_for(frame_bytes: usize) -> usize {
    frame_bytes + 2 * INPUT_BYTES + 64 * 1024
}
const ERROR: &str = "NATIVE_DELIVERY_MESSAGE_BYTES";

trait HostCharge {
    fn identity(&mut self, i: &CommitIdentity) -> Result<(), String>;
    fn controller(&mut self, c: Option<&ControllerFrame>) -> Result<(), String>;
    fn packet(&mut self, packet: &crate::projection::packet::Packet) -> Result<(), String>;
    fn outcome(&mut self, o: &PersistenceOutcome) -> Result<(), String>;
}
impl HostCharge for Charge {
    fn identity(&mut self, i: &CommitIdentity) -> Result<(), String> {
        self.string(&i.version)?;
        self.string(&i.session)?;
        self.string(&i.execution_revision)?;
        Ok(())
    }
    fn controller(&mut self, c: Option<&ControllerFrame>) -> Result<(), String> {
        if let Some(c) = c {
            self.add(size_of::<ControllerFrame>())?;
            self.add(c.frame.retained_bytes())?;
            self.add(c.identity.retained_bytes())?;
            self.value(&c.catalog, 0)?;
            self.value(&c.runtime_work, 0)?;
        }
        Ok(())
    }
    fn packet(&mut self, packet: &crate::projection::packet::Packet) -> Result<(), String> {
        if let Some(job) = &packet.display {
            self.add(*job.bytes.as_ref().map_err(Clone::clone)?)?;
        }
        self.add(crate::projection::packet::VERSION_BYTES)?;
        if let Some(rows) = &packet.prepared {
            self.add(rows.charge.bytes)?;
            self.node_count(rows.charge.nodes)?;
        }
        if let Some(observer) = &packet.observer {
            let summary = observer.charge()?;
            self.node_count(summary.nodes)?;
            self.add(summary.bytes)?;
        }
        self.add(packet.parts.capacity().saturating_mul(size_of::<
            std::sync::Arc<crate::projection::packet::Part>,
        >()))?;
        if let Some(order) = &packet.order {
            if order.len() != packet.parts.len() {
                return Err("NATIVE_COMMIT_PROJECTION_ORDER".into());
            }
            self.add(order.capacity().saturating_mul(size_of::<f64>()))?;
            // Includes simultaneous old/new vectors and stable-sort scratch.
            self.add(packet.parts.len().saturating_mul(64))?;
        }
        for part in &packet.parts {
            let summary = part.charge.as_ref().map_err(Clone::clone)?;
            self.nodes = self.nodes.checked_add(summary.nodes).ok_or(ERROR)?;
            if self.nodes > 262144 {
                return Err("NATIVE_DELIVERY_CHARGE_LIMIT".into());
            }
            self.add(summary.bytes)?;
            self.add(size_of::<crate::projection::packet::Part>() + 32)?;
        }
        if let Some(plan) = &packet.attachments {
            let n = plan.binding_count();
            self.add(n * 4096)?; // admitted bounded strings, matrices and expanded affine fields
            self.nodes = self.nodes.checked_add(n * 64).ok_or(ERROR)?;
            if self.nodes > 262144 {
                return Err("NATIVE_DELIVERY_CHARGE_LIMIT".into());
            }
        }
        Ok(())
    }
    fn outcome(&mut self, o: &PersistenceOutcome) -> Result<(), String> {
        if let PersistenceOutcome::Failed { code } = o {
            self.string(code)?;
        }
        Ok(())
    }
}

pub fn input_bytes(inputs: &[Value]) -> Result<usize, String> {
    let mut c = Charge::new(INPUT_BYTES);
    c.add(inputs.len().next_power_of_two() * size_of::<Value>())?;
    for v in inputs {
        c.value(v, 0)?;
    }
    Ok(c.bytes)
}
pub fn frame_bytes(frame: &CommittedFrame, limit: usize) -> Result<usize, String> {
    let mut c = Charge::new(limit);
    c.add(size_of::<CommittedFrame>())?;
    c.add(
        frame.reliable.input_rejections.capacity()
            * size_of::<ai_game_runtime::input::InputRejection>(),
    )?;
    for rejected in &frame.reliable.input_rejections {
        c.string(&rejected.code)?;
    }
    // The independent audio lane moves its Value, but retains a second identity.
    // Reserve it before queue admission even for consumers that do not split.
    c.add(size_of::<crate::frame::AudioCommit>())?;
    c.identity(&frame.identity)?;
    if let Some(preparation) = &frame.preparation {
        c.add(preparation.bytes)?;
        c.value(&preparation.runtime_work, 0)?;
    }
    c.identity(&frame.identity)?;
    if let Some(i) = &frame.render_base {
        c.identity(i)?;
    }
    c.optional(frame.snapshot.as_ref())?;
    if let Some(visual) = &frame.visual {
        c.add(size_of::<crate::delivery::Visual>() + 2 * size_of::<usize>())?;
        c.identity(&visual.identity)?;
        c.value(visual.snapshot.header(), 0)?;
        if let Some(rows) = visual.snapshot.shared_drawables() {
            c.add(rows.charge.bytes)?;
            c.node_count(rows.charge.nodes)?;
        }
        c.controller(visual.controller.as_deref())?;
        c.add(visual.versions.retained_bytes())?;
    }
    if let Some(versions) = &frame.render_versions {
        c.add(versions.retained_bytes())?;
    }
    if let Some(packet) = &frame.shared_snapshot {
        c.packet(packet)?;
    }
    c.optional(frame.audio.as_ref())?;
    c.controller(frame.controller.as_ref())?;
    c.add(
        frame.reliable.ui.len()
            * (size_of::<crate::ui::projection::Fields>() + 2 * size_of::<String>() + 64),
    )?;
    for ((document, node), fields) in &frame.reliable.ui {
        c.string(document)?;
        c.string(node)?;
        c.string(&fields.text)?;
    }
    c.add(
        frame.reliable.persistence_requests.capacity()
            * size_of::<ai_game_runtime::native_execution::PersistenceRequest>(),
    )?;
    for r in &frame.reliable.persistence_requests {
        c.string(&r.id)?;
        c.string(&r.system)?;
        c.string(&r.slot)?;
        if let Some(s) = &r.scene {
            c.string(s)?;
        }
        if let Some(o) = &r.outcome {
            c.outcome(o)?;
        }
    }
    c.add(
        frame.reliable.persistence_inputs.capacity()
            * size_of::<ai_game_runtime::native_execution::PersistenceInput>(),
    )?;
    for i in &frame.reliable.persistence_inputs {
        c.string(&i.id)?;
        c.outcome(&i.outcome)?;
    }
    if frame.has_display_job() {
        c.add(frame_limit().saturating_sub(c.bytes))?;
    }
    Ok(c.bytes)
}
pub fn receipt_bytes(r: &PersistenceReceipt, limit: usize) -> Result<usize, String> {
    let mut c = Charge::new(limit);
    c.add(size_of::<PersistenceReceipt>())?;
    c.identity(&r.identity)?;
    c.value(&r.receipt, 0)?;
    for v in [&r.snapshot, &r.input_actions, &r.ui, &r.audio] {
        c.optional(v.as_ref())?;
    }
    c.controller(r.controller.as_ref())?;
    Ok(c.bytes)
}
pub fn refresh_bytes(r: &ProjectionRefresh, limit: usize) -> Result<usize, String> {
    r.validate_snapshot()?;
    let mut c = Charge::new(limit);
    c.add(size_of::<ProjectionRefresh>())?;
    c.identity(&r.identity)?;
    c.value(&r.snapshot, 0)?;
    c.controller(r.controller.as_ref())?;
    if let Some(packet) = &r.pending_scene {
        c.packet(packet)?;
        c.add(frame_limit().saturating_sub(c.bytes))?;
    }
    Ok(c.bytes)
}
pub fn initial_shared_bytes(
    snapshot: &crate::snapshot::Snapshot,
    controller: Option<&ControllerFrame>,
) -> Result<usize, String> {
    let mut c = Charge::new(frame_limit());
    c.add(4 * size_of::<Value>())?;
    c.value(snapshot.header(), 0)?;
    c.value(&Value::Null, 0)?;
    c.controller(controller)?;
    if let Some(rows) = snapshot.shared_drawables() {
        c.add(rows.charge.bytes)?;
        c.node_count(rows.charge.nodes)?;
    }
    Ok(c.bytes)
}
pub fn initial_bytes(
    snapshot: &Value,
    audio: Option<&Value>,
    ui: &Value,
    controller: Option<&ControllerFrame>,
) -> Result<usize, String> {
    let mut c = Charge::new(frame_limit());
    c.add(4 * size_of::<Value>())?;
    c.value(snapshot, 0)?;
    c.optional(audio)?;
    c.value(ui, 0)?;
    c.controller(controller)?;
    Ok(c.bytes)
}
pub fn rejected(
    identity: &CommitIdentity,
    operation: &str,
    code: &str,
    ui: usize,
    audio: bool,
    receipt: Option<&Value>,
    requests: Vec<&str>,
) -> String {
    let receipt = receipt.map(|r| {
        let mut c = Charge::new(16 * 1024);
        if c.value(r, 0).is_ok() {
            return r.clone();
        }
        let mut summary = json!({"details":"rejected-by-output-budget"});
        for key in ["requestId", "status", "slot", "code"] {
            if let Some(s) = r[key].as_str() {
                summary[key] = json!(s.chars().take(256).collect::<String>());
            }
        }
        if let Some(t) = r["tick"].as_u64() {
            summary["tick"] = json!(t);
        }
        summary
    });
    json!({"version":"player-delivery-rejection/1","code":code,"operation":operation,
        "identity":identity,"simulationCommitted":operation=="tick","output":"rejected-before-transport",
        "audioPackets":usize::from(audio),"uiUpdates":ui,"persistenceReceipt":receipt,
        "persistenceRequestsRejected":requests,"recovery":"close-and-reopen"}).to_string()
}
pub fn rejection(error: &str) -> Option<Value> {
    let v: Value = serde_json::from_str(error).ok()?;
    (v["version"] == "player-delivery-rejection/1").then_some(v)
}
// Internally produced rejection receipts carry commit ownership. Truncating
// them as ordinary diagnostic text would misclassify applied input as cancelled.
pub fn bound_error(error: String) -> String {
    if error.len() <= 16 * 1024 || rejection(&error).is_some() {
        return error;
    }
    json!({"code":"NATIVE_WORKER_ERROR_DETAIL_LIMIT","originalBytes":error.len(),
        "detailPrefix":error.chars().take(4096).collect::<String>()})
    .to_string()
}
pub fn delivery_bytes(
    delivery: &Result<crate::frame::Delivery, String>,
    inputs: usize,
) -> Result<usize, String> {
    use crate::frame::Delivery;
    let bytes = match delivery {
        Ok(Delivery::Frame(f)) => frame_bytes(f, frame_limit())?,
        Ok(Delivery::Persistence(r)) => receipt_bytes(r, reservation())?,
        Ok(Delivery::ProjectionRefresh(r)) => refresh_bytes(r, frame_limit())?,
        Ok(Delivery::Cancelled {
            inputs,
            requests,
            save_outcomes,
            failure,
        }) => {
            let mut c = Charge::new(TERMINAL_BYTES);
            if let Some(error) = failure {
                c.string(error)?;
            }
            c.add(input_bytes(inputs)?)?;
            c.add(save_outcomes.capacity() * size_of::<Value>())?;
            for outcome in save_outcomes {
                c.value(outcome, 0)?;
            }
            c.add(requests.capacity() * size_of::<String>())?;
            for r in requests {
                c.string(r)?;
            }
            c.bytes
        }
        Err(e) => e.capacity() + size_of::<String>(),
    };
    bytes
        .checked_add(inputs)
        .filter(|n| *n <= reservation())
        .ok_or_else(|| ERROR.into())
}
pub fn rejected_frame(frame: &CommittedFrame, error: &str) -> String {
    let mut report: Value = serde_json::from_str(&rejected(
        &frame.identity,
        "tick",
        error,
        frame.reliable.ui.len(),
        frame.audio.is_some(),
        None,
        frame
            .reliable
            .persistence_requests
            .iter()
            .map(|r| r.id.as_str())
            .collect(),
    ))
    .expect("structured rejection");
    report["inputRejections"] = json!(frame.reliable.input_rejections);
    report.to_string()
}
pub fn rejected_delivery(
    delivery: &Result<crate::frame::Delivery, String>,
    error: &str,
) -> String {
    use crate::frame::Delivery;
    match delivery {
        Ok(Delivery::Frame(f)) => rejected_frame(f, error),
        Ok(Delivery::Persistence(r)) => rejected(
            &r.identity,
            "persistence",
            error,
            usize::from(r.ui.is_some()),
            r.audio.is_some(),
            Some(&r.receipt),
            vec![],
        ),
        Ok(Delivery::ProjectionRefresh(r)) => {
            rejected(&r.identity, "refresh", error, 0, false, None, vec![])
        }
        _ => {
            json!({"code":error,"recovery":"close-and-reopen","output":"rejected-before-transport"})
                .to_string()
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn player_delivery_error_bound_preserves_large_commit_receipt() {
        let error = json!({"version":"player-delivery-rejection/1","simulationCommitted":true,
            "identity":{"tick":1},"persistenceReceipt":{"detail":"x".repeat(16384)}})
        .to_string();
        assert!(error.len() > 16 * 1024);
        assert_eq!(bound_error(error.clone()), error);
        assert!(bound_error("x".repeat(32768)).len() < 8192);
    }
    #[test]
    fn player_delivery_charge_counts_reserved_value_capacity_and_exact_boundary() {
        let mut array = Vec::with_capacity(128);
        array.push(json!(1));
        let value = Value::Array(array);
        let mut charge = Charge::new(OUTPUT_BYTES);
        charge.value(&value, 0).unwrap();
        assert!(charge.bytes >= 128 * size_of::<Value>());
        let mut exact = Charge::new(charge.bytes);
        exact.value(&value, 0).unwrap();
        assert!(Charge::new(charge.bytes - 1).value(&value, 0).is_err());
        let oversized = json!("x".repeat(OUTPUT_BYTES + 1));
        assert!(Charge::new(OUTPUT_BYTES).value(&oversized, 0).is_err());
    }
    #[test]
    fn expanded_frame_capacity_is_scoped_and_preserves_backpressure() {
        assert_eq!(frame_limit(), OUTPUT_BYTES);
        let bytes = 16 * 1024 * 1024;
        let payload = Value::String("p".repeat(OUTPUT_BYTES));
        assert!(initial_bytes(&payload, None, &Value::Null, None).is_err());
        {
            let _capacity = enter_frame_limit(bytes);
            assert!(initial_bytes(&payload, None, &Value::Null, None).is_ok());
            assert!(std::thread::spawn(frame_limit).join().unwrap() == OUTPUT_BYTES);
            let queue = queue_limit_for(bytes);
            let fixed = TERMINAL_BYTES + 2 * INPUT_BYTES;
            assert!(3 * reservation() + fixed <= queue);
            assert!(4 * reservation() + fixed > queue);
            assert!(initial_bytes(&Value::String("x".repeat(bytes)), None, &Value::Null, None).is_err());
        }
        assert_eq!(frame_limit(), OUTPUT_BYTES);
    }
    #[test]
    fn player_delivery_reservation_prevents_overcommit_and_keeps_terminal_space() {
        let fixed = TERMINAL_BYTES + 2 * INPUT_BYTES;
        let fits = (QUEUE_BYTES - fixed) / RESERVATION;
        assert!(fits > 0 && fits < 7);
        assert!(fits * RESERVATION + fixed <= QUEUE_BYTES);
        assert!((fits + 1) * RESERVATION + fixed > QUEUE_BYTES);
        let mut nested = json!(0);
        for _ in 0..130 {
            nested = json!([nested]);
        }
        assert_eq!(
            Charge::new(OUTPUT_BYTES).value(&nested, 0).unwrap_err(),
            "NATIVE_DELIVERY_CHARGE_LIMIT"
        );
    }
}
