//! Ordered preparation consumes owned, versioned scene changes.
use super::cache::{ObjectInput, ProjectionCache};
use crate::budget as budget;
use crate::projection::packet::Packet;
use ai_game_runtime::commit::CommitIdentity;
use serde_json::{Value, json};
use std::{collections::BTreeSet, mem::size_of};
const INVALID: &str = "NATIVE_DISPLAY_PREPARATION_IDENTITY";
pub struct Job {
    pub identity: CommitIdentity,
    pub serial: u64,
    pub seed: Option<Box<ProjectionCache>>,
    pub inputs: Vec<ObjectInput>,
    pub profile: bool,
    pub bytes: Result<usize, String>,
}
impl Job {
    pub fn measure(&mut self) -> Result<usize, String> {
        let mut bytes = size_of::<Self>()
            + self.identity.version.capacity()
            + self.identity.session.capacity()
            + self.identity.execution_revision.capacity()
            + self.inputs.capacity() * size_of::<ObjectInput>();
        if let Some(seed) = &mut self.seed {
            bytes += seed.admit_seed()?;
        }
        for input in &self.inputs {
            bytes += input.id.capacity();
            if let Some(m) = &input.metadata {
                bytes += budget::value_bytes(m, budget::OUTPUT_BYTES)?;
            }
            bytes += input.values.bytes()?;
            bytes += match &input.animation {
                Ok(Some(v)) => v.retained_bytes()?,
                Err(e) => e.capacity(),
                _ => 0,
            };
            if bytes > budget::frame_limit() {
                return Err("NATIVE_DELIVERY_MESSAGE_BYTES".into());
            }
        }
        if bytes > budget::frame_limit() {
            return Err("NATIVE_DELIVERY_MESSAGE_BYTES".into());
        }
        Ok(bytes)
    }
}
#[derive(Default)]
pub struct Owner {
    state: Option<Box<ProjectionCache>>,
    identity: Option<CommitIdentity>,
    serial: u64,
    failed: bool,
    last_refresh: Option<(u64, CommitIdentity)>,
}
impl Owner {
    /// Called in the same reliable queue after every earlier scene job. Idle
    /// Ticks need not produce jobs, so this fence permits an older ProjectionCache tick.
    pub fn complete_refresh(
        &mut self,
        refresh: &mut crate::frame::ProjectionRefresh,
        limit: usize,
    ) -> Result<usize, String> {
        if self.failed {
            return Err("NATIVE_DISPLAY_PREPARATION_REOPEN_REQUIRED".into());
        }
        let result = (|| {
            let identity = &refresh.identity;
            identity.validate().map_err(str::to_owned)?;
            refresh.validate_snapshot()?;
            let old = self.identity.as_ref().ok_or(INVALID)?;
            if old.session != identity.session
                || old.execution_revision != identity.execution_revision
                || old.generation != identity.generation
                || old.sequence > identity.sequence
                || old.tick > identity.tick
                || crate::identity::snapshot_identity(&refresh.snapshot)? != *identity
                || refresh.request == 0
                || refresh.request > ((1_u64 << 53) - 1)
                || self
                    .last_refresh
                    .as_ref()
                    .is_some_and(|(request, previous)| {
                        refresh.request <= *request
                            || previous.sequence > identity.sequence
                            || previous.tick > identity.tick
                    })
            {
                return Err("NATIVE_REFRESH_RESPONSE_IDENTITY".into());
            }
            let mut packet = refresh
                .pending_scene
                .take()
                .ok_or("NATIVE_REFRESH_SCENE_OWNER_REQUIRED")?;
            if packet.display.is_some()
                || packet.prepared.is_some()
                || !packet.parts.is_empty()
                || packet.order.is_some()
            {
                return Err("NATIVE_REFRESH_SCENE_OWNER_REQUIRED".into());
            }
            let scene = self.state.as_ref().ok_or(INVALID)?;
            scene.export_output(
                identity.tick,
                |id| {
                    scene
                        .orders
                        .get(id)
                        .copied()
                        .ok_or_else(|| "NATIVE_DISPLAY_PREPARATION_ORDER".into())
                },
                &mut refresh.snapshot,
                &mut packet,
            )?;
            refresh.snapshot = packet.expand(std::mem::take(&mut refresh.snapshot))?;
            let bytes = budget::refresh_bytes(refresh, limit)?;
            self.last_refresh = Some((refresh.request, identity.clone()));
            Ok(bytes)
        })();
        if result.is_err() {
            self.failed = true;
        }
        result
    }
    pub fn capture_detached_history(
        &self,
        origin: super::Version,
    ) -> Result<super::detached_history::History, String> {
        if self.failed {
            return Err("NATIVE_DISPLAY_PREPARATION_REOPEN_REQUIRED".into());
        }
        let identity = self
            .identity
            .as_ref()
            .ok_or("NATIVE_SAVE_VISUAL_OWNER_REQUIRED")?;
        if identity.session != origin.session
            || identity.execution_revision != origin.revision
            || identity.tick > origin.tick
        {
            return Err("NATIVE_DETACHED_HISTORY_IDENTITY".into());
        }
        // The caller's ordered fence additionally proves all work through T has
        // completed; a no-change Tick need not update this display identity.
        super::detached_history::History::capture(
            self.state
                .as_deref()
                .ok_or("NATIVE_SAVE_VISUAL_OWNER_REQUIRED")?,
            origin.tick,
        )
    }
    pub fn prepare(
        &mut self,
        job: Box<Job>,
        identity: &CommitIdentity,
        header: &mut Value,
        packet: &mut Packet,
    ) -> Result<usize, String> {
        if self.failed {
            return Err("NATIVE_DISPLAY_PREPARATION_REOPEN_REQUIRED".into());
        }
        let result = self.prepare_inner(*job, identity, header, packet);
        if result.is_err() {
            self.failed = true;
        }
        result
    }
    fn prepare_inner(
        &mut self,
        mut job: Job,
        identity: &CommitIdentity,
        header: &mut Value,
        packet: &mut Packet,
    ) -> Result<usize, String> {
        identity.validate().map_err(str::to_owned)?;
        if &job.identity != identity
            || crate::identity::snapshot_identity(header)? != *identity
        {
            return Err(INVALID.into());
        }
        job.bytes.as_ref().map_err(Clone::clone)?;
        if job.seed.is_some() {
            if job.serial != 1
                || self.identity.as_ref().is_some_and(|old| {
                    identity.generation <= old.generation
                        || identity.sequence <= old.sequence
                        || identity.session == old.session
                })
            {
                return Err(INVALID.into());
            }
            self.state = job.seed.take();
            self.serial = 0;
            self.last_refresh = None;
        } else {
            let old = self.identity.as_ref().ok_or(INVALID)?;
            if identity.generation != old.generation
                || identity.session != old.session
                || identity.execution_revision != old.execution_revision
                || identity.sequence <= old.sequence
                || identity.tick <= old.tick
            {
                return Err(INVALID.into());
            }
        }
        if job.serial != self.serial + 1 {
            return Err("NATIVE_DISPLAY_PREPARATION_SEQUENCE".into());
        }
        let started = job.profile.then(std::time::Instant::now);
        let mut timings = crate::observation::steps::StepTimings::observed(job.profile);
        let state = self.state.as_mut().ok_or(INVALID)?;
        state.tick = identity.tick;
        let count = job.inputs.len();
        let conversion_span = ai_game_rendering::render_timeline::scope("preparation.convert");
        let mut seen = BTreeSet::new();
        for input in job.inputs {
            if !seen.insert(input.id.clone()) {
                return Err("NATIVE_DISPLAY_PREPARATION_DUPLICATE".into());
            }
            state.apply(input, &mut timings)?;
        }
        let conversion = started.map(|v| v.elapsed());
        drop(conversion_span);
        let finish_span = ai_game_rendering::render_timeline::scope("preparation.scene-finish");
        state.finish()?;
        drop(finish_span);
        let parts_span = ai_game_rendering::render_timeline::scope("preparation.parts-export");
        state.export_output(
            identity.tick,
            |id| {
                state
                    .orders
                    .get(id)
                    .copied()
                    .ok_or_else(|| "NATIVE_DISPLAY_PREPARATION_ORDER".into())
            },
            header,
            packet,
        )?;
        drop(parts_span);
        if let Some(started) = started {
            eprintln!(
                "{}",
                json!({"version":"native-display-preparation-cost/1","tick":identity.tick,"session":identity.session,"revision":identity.execution_revision,"objects":count,"conversionMs":conversion.unwrap().as_secs_f64()*1000.,"totalMs":started.elapsed().as_secs_f64()*1000.,"details":timings.details(),"cacheBytes":state.bytes+state.mesh_lod.retained_bytes()+state.reuse_bytes})
            );
        }
        self.identity = Some(identity.clone());
        self.serial = job.serial;
        Ok(state.converted)
    }
}
