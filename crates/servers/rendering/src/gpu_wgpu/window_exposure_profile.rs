//! Opt-in, bounded exposure observations owned by the window diagnostic.
//! Only GPU copies are encoded during rendering. Mapping is after the loop.
use serde_json::{Value, json};
use std::time::Instant;

#[derive(Clone, Copy, Debug, Default)]
pub struct Inputs {
    pub parameters: [f32; 12],
    pub eye: [f32; 3],
    pub clock: Option<(Instant, bool, u64)>,
    pub anchor: Option<(Instant, u64)>,
    pub anchor_generation: u64,
    pub reanchor_reason: &'static str,
}

#[derive(Debug, Default)]
pub(super) struct Capture {
    pub buffer: Option<wgpu::Buffer>,
    pub pending: Option<Value>,
}
impl Capture {
    pub fn encode(
        &mut self,
        device: &wgpu::Device,
        encoder: &mut wgpu::CommandEncoder,
        frame: u32,
        limit: u32,
        origin: Instant,
        source: Option<(&wgpu::Buffer, &str, Inputs)>,
    ) {
        self.pending = None;
        if frame >= limit {
            return;
        }
        let Some((state, identity, input)) = source else {
            self.pending = Some(json!({"status":"NOT_ACTIVE"}));
            return;
        };
        let buffer = self.buffer.get_or_insert_with(|| {
            device.create_buffer(&wgpu::BufferDescriptor {
                label: Some("window-exposure-history-readback"),
                size: u64::from(limit) * 16,
                usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ,
                mapped_at_creation: false,
            })
        });
        encoder.copy_buffer_to_buffer(state, 0, buffer, u64::from(frame) * 16, 16);
        self.pending = Some(json!({
            "status":"PENDING_READBACK", "sourceIdentity":identity,
            "eye":input.eye, "parameters":input.parameters,
            "clock":input.clock.map(|(at,paused,epoch)| json!({
                "sampleMicros":at.saturating_duration_since(origin).as_micros(),
                "paused":paused,"epoch":epoch,
                "anchorMicros":input.anchor.map(|(at,_)|at.saturating_duration_since(origin).as_micros()),
                "anchorEpoch":input.anchor.map(|(_,epoch)|epoch),
                "anchorGeneration":input.anchor_generation,
                "reanchorReason":input.reanchor_reason
            })),
            "computeDuration":{"status":"NOT_CAPTURED"}
        }));
    }
    pub fn bytes(&self) -> u64 {
        self.buffer.as_ref().map_or(0, wgpu::Buffer::size)
    }
}

pub(super) fn decode(bytes: Option<&[u8]>, rows: &mut [Value]) -> Result<(), String> {
    if bytes.is_some_and(|v| v.len() != rows.len() * 16) {
        return Err("GPU_EXPOSURE_COVERAGE".into());
    }
    for (index, row) in rows.iter_mut().enumerate() {
        match row["exposure"]["status"].as_str() {
            Some("NOT_ACTIVE" | "NOT_CAPTURED") => continue,
            Some("PENDING_READBACK") => {}
            _ => return Err("GPU_EXPOSURE_STATUS".into()),
        }
        let bytes = bytes.ok_or("GPU_EXPOSURE_MISSING_BUFFER")?;
        let exposure = &mut row["exposure"];
        let p = exposure["parameters"]
            .as_array()
            .filter(|p| p.len() == 12)
            .ok_or("GPU_EXPOSURE_PARAMETERS")?;
        let values: Vec<f64> = p
            .iter()
            .map(|v| {
                v.as_f64()
                    .filter(|v| v.is_finite())
                    .ok_or("GPU_EXPOSURE_PARAMETERS")
            })
            .collect::<Result<_, _>>()?;
        if values[0] < -8.
            || values[1] > 8.
            || values[0] > values[1]
            || !(-8. ..=8.).contains(&values[2])
            || !(0.001..=1.).contains(&values[3])
            || !(0. ..=0.25).contains(&values[4])
            || !(f64::from(0.01f32)..=10.).contains(&values[5])
            || !(f64::from(0.01f32)..=10.).contains(&values[6])
            || values[7] != 0.
            || values[8] < 0.
            || values[9] > 1.
            || values[8] >= values[9]
            || ![0., 1.].contains(&values[10])
            || ![0., 1.].contains(&values[11])
            || exposure["sourceIdentity"]
                .as_str()
                .is_none_or(str::is_empty)
            || exposure["eye"].as_array().is_none_or(|v| {
                v.len() != 3 || v.iter().any(|v| v.as_f64().is_none_or(|n| !n.is_finite()))
            })
        {
            return Err("GPU_EXPOSURE_PARAMETERS".into());
        }
        if let Some(clock) = exposure.get("clock").filter(|v| !v.is_null()) {
            validate_clock(clock, &values)?;
        }
        let mut state = [0f32; 4];
        for (i, value) in state.iter_mut().enumerate() {
            let start = index * 16 + i * 4;
            *value = f32::from_le_bytes(bytes[start..start + 4].try_into().unwrap());
        }
        // Match the shader's f32 percentile endpoints. Nonzero total samples
        // can still retain no samples when very close endpoints round equal.
        let retained = state[3] * values[9] as f32 > state[3] * values[8] as f32;
        // EV may remain outside newly narrowed zone bounds while adapting.
        if state.iter().any(|v| !v.is_finite())
            || !(-8. ..=8.).contains(&state[0])
            || !(-8. ..=8.).contains(&state[1])
            || (retained && (state[1] < values[0] as f32 || state[1] > values[1] as f32))
            || state[2] != 1.
            || !(0. ..=9216.).contains(&state[3])
            || state[3].fract() != 0.
        {
            return Err("GPU_EXPOSURE_STATE".into());
        }
        exposure["status"] = json!("MEASURED");
        exposure["ev"] = json!(state[0]);
        exposure["targetEV"] = json!(state[1]);
        exposure["valid"] = json!(state[2]);
        exposure["samples"] = json!(state[3]);
    }
    Ok(())
}

fn validate_clock(clock: &Value, parameters: &[f64]) -> Result<(), String> {
    let invalid = || "GPU_EXPOSURE_CLOCK".to_owned();
    let object = clock.as_object().ok_or_else(invalid)?;
    let keys = [
        "sampleMicros",
        "paused",
        "epoch",
        "anchorMicros",
        "anchorEpoch",
        "anchorGeneration",
        "reanchorReason",
    ];
    if object.len() != keys.len() || keys.iter().any(|key| !object.contains_key(*key)) {
        return Err(invalid());
    }
    let sample = clock["sampleMicros"].as_u64().ok_or_else(invalid)?;
    let paused = clock["paused"].as_bool().ok_or_else(invalid)?;
    let epoch = clock["epoch"].as_u64().ok_or_else(invalid)?;
    let generation = clock["anchorGeneration"].as_u64().ok_or_else(invalid)?;
    let reason = clock["reanchorReason"].as_str().ok_or_else(invalid)?;
    if paused != (parameters[11] == 1.)
        || !matches!(
            reason,
            "INITIAL"
                | "PAUSE_POLICY_CHANGED"
                | "EPOCH_CHANGED"
                | "PAUSE_POLICY_AND_EPOCH_CHANGED"
                | "PIPELINE_RESET"
        )
        || (reason == "INITIAL") != (generation == 0)
    {
        return Err(invalid());
    }
    let anchor = match (&clock["anchorMicros"], &clock["anchorEpoch"]) {
        (Value::Null, Value::Null) => None,
        (at, old_epoch) => {
            let at = at.as_u64().ok_or_else(invalid)?;
            if old_epoch.as_u64() != Some(epoch) {
                return Err(invalid());
            }
            Some(at)
        }
    };
    let expected = if paused {
        0.
    } else {
        anchor.map_or(0., |at| {
            (sample.saturating_sub(at) as f64 / 1_000_000.).min(0.25)
        })
    };
    // Exported Instants use integral microseconds; the original uniform is f32.
    if (parameters[4] - expected).abs() > 0.000003 {
        return Err(invalid());
    }
    Ok(())
}
