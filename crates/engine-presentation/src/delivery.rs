//! Complete immutable visual state has a separate latest-value cursor. Reliable
//! events keep their contiguous cursor and never pass through this mailbox.
use crate::identity as commit;
use crate::projection::packet::Versions;
use crate::frame::CommittedFrame;
use crate::frame::ControllerFrame;
use crate::snapshot::Snapshot;
use ai_game_runtime::commit::{CommitIdentity, CommitKind};
use std::sync::{Arc, Mutex};
use std::time::Instant;

pub struct Visual {
    pub identity: CommitIdentity,
    pub snapshot: Snapshot,
    pub controller: Option<Arc<ControllerFrame>>,
    pub versions: Arc<Versions>,
    pub ready: Instant,
    pub applied_inputs: u64,
    required_ui_sequence: u64,
    reserved_bytes: usize,
}


pub struct State {
    #[cfg(not(feature = "inspection"))]
    cursor: CommitIdentity,
    #[cfg(feature = "inspection")]
    pub cursor: CommitIdentity,
    // close fences display, but a committed producer may still need its base.
    // Only final producer retirement releases that base; None is terminal.
    #[cfg(not(feature = "inspection"))]
    latest: Option<Arc<Visual>>,
    #[cfg(feature = "inspection")]
    pub latest: Option<Arc<Visual>>,
    #[cfg(not(feature = "inspection"))]
    dirty: bool,
    #[cfg(feature = "inspection")]
    pub dirty: bool,
    #[cfg(not(feature = "inspection"))]
    held: bool,
    #[cfg(feature = "inspection")]
    pub held: bool,
    #[cfg(not(feature = "inspection"))]
    closed: bool,
    #[cfg(feature = "inspection")]
    pub closed: bool,
    #[cfg(not(feature = "inspection"))]
    published: u64,
    #[cfg(feature = "inspection")]
    pub published: u64,
    #[cfg(not(feature = "inspection"))]
    consumed: u64,
    #[cfg(feature = "inspection")]
    pub consumed: u64,
    #[cfg(not(feature = "inspection"))]
    coalesced: u64,
    #[cfg(feature = "inspection")]
    pub coalesced: u64,
    #[cfg(not(feature = "inspection"))]
    presentation_paused: bool,
    #[cfg(feature = "inspection")]
    pub presentation_paused: bool,
    #[cfg(not(feature = "inspection"))]
    presentation_epoch: u64,
    #[cfg(feature = "inspection")]
    pub presentation_epoch: u64,
}
#[derive(Clone)]
pub struct Channel {
    #[cfg(not(feature = "inspection"))]
    state: Arc<Mutex<State>>,
    #[cfg(feature = "inspection")]
    pub state: Arc<Mutex<State>>,
    wake: Arc<dyn Fn() + Send + Sync>,
}
impl Channel {
    pub fn new(
        snapshot: Snapshot,
        controller: Option<Arc<ControllerFrame>>,
        versions: Arc<Versions>,
        wake: Arc<dyn Fn() + Send + Sync>,
    ) -> Result<Self, String> {
        let identity = commit::snapshot_identity(snapshot.header())?;
        let reserved_bytes =
            crate::budget::initial_shared_bytes(&snapshot, controller.as_deref())?
                + versions.retained_bytes();
        let latest = Arc::new(Visual {
            required_ui_sequence: identity.sequence,
            identity: identity.clone(),
            snapshot,
            controller,
            versions,
            ready: Instant::now(),
            applied_inputs: 0,
            reserved_bytes,
        });
        Ok(Self {
            state: Arc::new(Mutex::new(State {
                cursor: identity,
                latest: Some(latest),
                dirty: false,
                held: false,
                closed: false,
                published: 0,
                consumed: 0,
                coalesced: 0,
                presentation_paused: true,
                presentation_epoch: 0,
            })),
            wake,
        })
    }
    /// Cold fan-out of the admitted initial output. No publication/consumption cursor changes.
    pub fn initial_capture(&self) -> Result<Arc<Visual>, String> {
        let state=self.state.lock().map_err(|_| "VISUAL_CHANNEL_POISONED")?;
        if state.published!=0 || state.held || state.closed
            || state.latest.as_ref().is_some_and(|latest|latest.identity!=state.cursor) { return Err("VISUAL_INITIAL_FRONTIER".into()); }
        state.latest.clone().ok_or_else(|| "VISUAL_CHANNEL_RETIRED".into())
    }
    #[cfg(any(test, feature = "inspection"))]
    pub fn publish(&self, frame: &mut CommittedFrame, applied_inputs: u64) -> Result<usize, String> {
        let bytes = crate::budget::frame_bytes(
            frame,
            crate::budget::frame_limit(),
        )?;
        self.publish_reserved(frame, applied_inputs, bytes)
    }
    pub fn publish_reserved(
        &self,
        frame: &mut CommittedFrame,
        applied_inputs: u64,
        source_bytes: usize,
    ) -> Result<usize, String> {
        let (cursor, previous) = {
            let s = self.state.lock().map_err(|_| "VISUAL_CHANNEL_POISONED")?;
            (
                s.cursor.clone(),
                s.latest.clone().ok_or("VISUAL_CHANNEL_RETIRED")?,
            )
        };
        commit::validate_header(
            &cursor,
            &frame.identity,
            frame.identity.tick,
            CommitKind::Tick,
            frame.audio.as_ref(),
        )?;

        commit::validate_projection(
            &frame.identity,
            frame.render_base.as_ref(),
            frame.snapshot.as_ref(),
            Some(previous.snapshot.header()),
        )?;
        let inherited = if frame.snapshot.is_none() {
            previous.reserved_bytes
        } else {
            0
        };
        let charge = source_bytes
            .checked_add(inherited)
            .and_then(|n| {
                n.checked_add(
                    4096 + 2
                        * (frame.identity.session.len() + frame.identity.execution_revision.len()),
                )
            })
            .filter(|n| *n <= crate::budget::reservation())
            .ok_or("VISUAL_DELIVERY_RESERVATION")?;
        let reserved_bytes = if inherited == 0 {
            source_bytes
        } else {
            inherited
        };
        let (snapshot, controller, versions) = if let Some(snapshot) = frame.snapshot.take() {
            if let Some(controller) = &frame.controller {
                let expected = ai_game_rendering::data::controller::Identity::from_snapshot(
                    &snapshot,
                    &frame.identity.execution_revision,
                    &controller.frame,
                )?;
                if expected != controller.identity {
                    return Err("VISUAL_CONTROLLER_IDENTITY".into());
                }
            }
            let rows = frame
                .shared_snapshot
                .take()
                .map(|p| p.prepared.ok_or("NATIVE_DISPLAY_NOT_PREPARED"))
                .transpose()?;
            (
                Snapshot::with_drawables(snapshot, rows),
                frame.controller.take().map(Arc::new),
                Arc::new(frame.render_versions.take().unwrap_or_default()),
            )
        } else {
            // Existing no-change header stamping moves off the window owner.
            // The controller palette and private resource versions remain shared.
            let mut snapshot = previous.snapshot.clone();
            snapshot.stamp(&frame.identity);
            (
                snapshot,
                previous.controller.clone(),
                previous.versions.clone(),
            )
        };
        let required_ui_sequence = if frame.reliable.ui.is_empty() {
            previous.required_ui_sequence
        } else {
            frame.identity.sequence
        };
        let visual = Arc::new(Visual {
            required_ui_sequence,
            identity: frame.identity.clone(),
            snapshot,
            controller,
            versions,
            ready: Instant::now(),
            applied_inputs,
            reserved_bytes,
        });
        let mut s = self.state.lock().map_err(|_| "VISUAL_CHANNEL_POISONED")?;
        if s.latest.is_none() {
            return Err("VISUAL_CHANNEL_RETIRED".into());
        }
        if s.cursor != cursor {
            return Err("VISUAL_PUBLICATION_FRONTIER_CHANGED".into());
        }
        frame.visual = Some(visual.clone());
        s.cursor = frame.identity.clone();
        let retired = s.latest.replace(visual);
        if !s.closed {
            s.coalesced += u64::from(s.dirty);
            s.dirty = true;
            s.published += 1;
        }
        drop(s);
        drop(retired);
        (self.wake)();
        Ok(charge)
    }
    pub fn control(
        &self,
        identity: &CommitIdentity,
        replacement: bool,
    ) -> Result<(), String> {
        let mut s = self.state.lock().map_err(|_| "VISUAL_CHANNEL_POISONED")?;
        if s.latest.is_none() {
            return Err("VISUAL_CHANNEL_RETIRED".into());
        }
        identity
            .validate_after(
                &s.cursor,
                if replacement {
                    CommitKind::Replacement
                } else {
                    CommitKind::Control
                },
            )
            .map_err(str::to_owned)?;
        s.cursor = identity.clone();
        if replacement {
            s.held = true;
            s.dirty = false;
        }
        drop(s);
        (self.wake)();
        Ok(())
    }
    pub fn hold(&self) {
        let mut s = self.state.lock().unwrap();
        s.held = true;
        drop(s);
        (self.wake)();
    }
    pub fn install(
        &self,
        snapshot: Snapshot,
        controller: Option<Arc<ControllerFrame>>,
        versions: Arc<Versions>,
    ) -> Result<(), String> {
        let identity = commit::snapshot_identity(snapshot.header())?;
        let reserved_bytes =
            crate::budget::initial_shared_bytes(&snapshot, controller.as_deref())?
                + versions.retained_bytes();
        let mut s = self.state.lock().map_err(|_| "VISUAL_CHANNEL_POISONED")?;
        if s.closed {
            return Err("VISUAL_CHANNEL_CLOSED".into());
        }
        if identity != s.cursor {
            return Err("VISUAL_INSTALL_FRONTIER".into());
        }
        let applied_inputs = s
            .latest
            .as_ref()
            .ok_or("VISUAL_CHANNEL_RETIRED")?
            .applied_inputs;
        s.latest = Some(Arc::new(Visual {
            required_ui_sequence: identity.sequence,
            identity,
            snapshot,
            controller,
            versions,
            ready: Instant::now(),
            applied_inputs,
            reserved_bytes,
        }));
        s.dirty = true;
        s.held = false;
        drop(s);
        (self.wake)();
        Ok(())
    }
    #[cfg(any(test, feature = "inspection"))]
    pub fn available(&self) -> (bool, bool) {
        let s = self.state.lock().unwrap();
        (s.dirty, !s.held && !s.closed)
    }
    /// Bounded presentation policy, separate from authoritative fixed-Tick time.
    pub fn set_presentation_paused(&self, paused: bool) {
        let mut s = self.state.lock().unwrap();
        if s.presentation_paused == paused {
            return;
        }
        s.presentation_paused = paused;
        s.presentation_epoch = s.presentation_epoch.wrapping_add(1);
        drop(s);
        (self.wake)();
    }
    pub fn presentation_clock(&self) -> (bool, u64) {
        let s = self.state.lock().unwrap();
        (
            s.presentation_paused || s.held || s.closed,
            s.presentation_epoch,
        )
    }
    pub fn available_for(&self, context: Option<&CommitIdentity>) -> (bool, bool) {
        let s = self.state.lock().unwrap();
        (s.dirty, Self::compatible(&s, context))
    }
    fn compatible(s: &State, context: Option<&CommitIdentity>) -> bool {
        !s.held
            && !s.closed
            && s.latest.as_ref().is_some_and(|latest| {
                context.is_some_and(|c| {
                    c.session == latest.identity.session
                        && c.execution_revision == latest.identity.execution_revision
                        && c.generation == latest.identity.generation
                        && c.tick <= latest.identity.tick
                        && c.sequence >= latest.required_ui_sequence
                })
            })
    }
    /// Recheck under the consumption lock: a producer may replace the latest
    /// visual after the scheduler's availability check. Only actual UI changes
    /// require a matching prepared context; other ticks keep the direct lane.
    pub fn take_for(
        &self,
        context: Option<&CommitIdentity>,
    ) -> Result<Option<Arc<Visual>>, ()> {
        let mut s = self.state.lock().unwrap();
        if !Self::compatible(&s, context) {
            return Err(());
        }
        if !s.dirty {
            return Ok(None);
        }
        s.dirty = false;
        s.consumed += 1;
        Ok(s.latest.clone())
    }
    #[cfg(any(test, feature = "inspection"))]
    pub fn take(&self) -> Option<Arc<Visual>> {
        let mut s = self.state.lock().unwrap();
        if !s.dirty || s.held || s.closed {
            return None;
        }
        s.dirty = false;
        s.consumed += 1;
        s.latest.clone()
    }
    pub fn close(&self) {
        let mut s = self.state.lock().unwrap();
        s.closed = true;
        s.dirty = false;
        drop(s);
        (self.wake)();
    }
    /// Called only after the producer and preparation workers have joined.
    /// Diagnostic channel handles retain identities/counters, never scene data.
    pub fn retire(&self) {
        let latest = {
            let mut s = self.state.lock().unwrap_or_else(|e| e.into_inner());
            s.closed = true;
            s.dirty = false;
            s.latest.take()
        };
        drop(latest);
        (self.wake)();
    }
    pub fn report(&self) -> serde_json::Value {
        let s = self.state.lock().unwrap();
        serde_json::json!({"version":"native-visual-delivery/1","published":s.published,"consumed":s.consumed,"coalesced":s.coalesced,"held":s.held,"closed":s.closed,"pending":s.dirty})
    }
}
