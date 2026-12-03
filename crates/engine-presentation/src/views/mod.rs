//! A View owns local display/UI state while sharing immutable committed output.
//! It never owns, clones or advances a WorldRuntime. Host alone admits replacement commits.
pub mod text_entry;
#[cfg(test)] mod window_tests;
use crate::snapshot::Snapshot;
use crate::ui::context::UiContext;
use crate::ui::context::PaintFrame;
use crate::delivery::Visual;
use ai_game_runtime::commit::CommitIdentity;
use std::{sync::{Arc,atomic::{AtomicU64,Ordering}},time::Instant};
#[derive(Clone,Copy,Debug,PartialEq,Eq)]
pub struct ViewId(u64);
static NEXT_VIEW: AtomicU64 = AtomicU64::new(1);
pub struct View {
    id: ViewId,
    pub text_entry: Option<text_entry::TextEntry>,
    /// Host installs an admitted UI definition only at its ordered lifecycle boundary.
    pub ui: Option<UiContext>,
    /// Detached content; clones retain the existing header/drawable leases.
    pub snapshot: Option<Snapshot>,
    viewport: [u32;2],
    scale: f64,
    visible_commit: Option<CommitIdentity>,
    captured: Option<Arc<Visual>>,
}
impl Default for View {
    fn default() -> Self {
        Self { id: ViewId(NEXT_VIEW.fetch_add(1,Ordering::Relaxed)), text_entry:None, ui: None, snapshot: None,
            viewport: [1280,720], scale: 1., visible_commit: None, captured: None }
    }
}
impl View {
    pub fn id(&self) -> ViewId { self.id }
    pub fn viewport(&self) -> ([u32;2],f64) { (self.viewport,self.scale) }
    pub fn resize(&mut self, physical: [u32;2], scale: f64) -> Result<(),String> {
        if physical.contains(&0) { return Ok(()); }
        if !scale.is_finite() || scale <= 0. || !(scale as f32).is_finite() || scale as f32 <= 0. { return Err("NATIVE_UI_SCALE".into()); }
        if let Some(ui)=&mut self.ui { ui.resize(physical,scale)?; }
        if physical[0]!=0 && physical[1]!=0 { self.viewport=physical; self.scale=scale; }
        Ok(())
    }
    /// Each consumer retains the same capture. Preparing another View is never another Tick.
    pub fn accept_visual(&mut self, visual: Arc<Visual>) -> Result<(),String> {
        visual.identity.validate().map_err(str::to_owned)?;
        if crate::identity::snapshot_identity(visual.snapshot.header())? != visual.identity {
            return Err("NATIVE_COMMIT_PROJECTION_IDENTITY".into());
        }
        if let Some(previous)=&self.captured {
            if visual.identity.session!=previous.identity.session
                || visual.identity.execution_revision!=previous.identity.execution_revision
                || visual.identity.generation!=previous.identity.generation
                || visual.identity.sequence<previous.identity.sequence {
                return Err("NATIVE_COMMIT_PROJECTION_IDENTITY".into());
            }
        }
        self.install_admitted_visual(visual); Ok(())
    }
    /// Host calls this after its existing contiguous commit admission. Reuses the
    /// shared capture without parsing/validating the same JSON a second time.
    pub fn install_admitted_visual(&mut self, visual: Arc<Visual>) {
        self.snapshot=Some(visual.snapshot.clone()); self.captured=Some(visual);
    }
    /// A replacement/repair boundary releases the previous capture and displayed
    /// commit bookkeeping. Interaction still owns its actual displayed hit version.
    pub fn replace_snapshot(&mut self, snapshot: Option<Snapshot>) {
        self.snapshot=snapshot; self.captured=None; self.visible_commit=None;
    }
    pub fn captured(&self) -> Option<&Arc<Visual>> { self.captured.as_ref() }
    pub fn result_age(&self, now: Instant) -> Option<std::time::Duration> {
        self.captured.as_ref().map(|v|now.saturating_duration_since(v.ready))
    }
    pub fn prepare_ui(&mut self) -> Result<Option<PaintFrame>,String> {
        self.ui.as_mut().map(UiContext::paint_frame).transpose()
    }
    /// Called only after Rendering/Platform reports an actual presentation. The
    /// Interaction owner validates View ownership and version before changing hit authority.
    pub fn presented(&mut self, hit: &ai_game_interaction::ui::View,
        commit: Option<&CommitIdentity>) -> Result<bool,String> {
        let Some(ui)=&mut self.ui else { return Ok(false); };
        let changed=ui.presented(hit)?;
        if let Some(commit)=commit { self.visible_commit=Some(commit.clone()); }
        Ok(changed)
    }
    pub fn visible_commit(&self) -> Option<&CommitIdentity> { self.visible_commit.as_ref() }
}
