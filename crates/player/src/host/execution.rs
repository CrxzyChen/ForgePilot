//! Thread-owned QuickJS world. The window polls committed receipts and never
//! shares VM handles or executes a guest callback.
use crate::ExecutionOwner;
use ai_game_presentation::frame::{CommittedFrame, ControllerFrame, PersistenceReceipt, ProjectionRefresh};
use ai_game_application::output::{Publisher};
use ai_game_runtime::commit::{CommitIdentity, CommitKind};
use ai_game_runtime::native_execution::ExecutionCancellation;
use serde_json::{Value, json};
use std::{
    path::PathBuf,
    sync::{
        Arc, Mutex,
        atomic::{AtomicBool, Ordering},
        mpsc::{self, Receiver, SyncSender, TryRecvError},
    },
    thread::{self, JoinHandle},
};

pub struct SaveConfiguration {
    pub root: PathBuf,
    pub game_id: String,
}
enum Command {
    Schedule {
        control: crate::dispatch_host::Control,
        options: ai_game_application::persistence::jobs::Options,
        wait: ai_game_platform_wait::Receiver<()>,
    },
    PrepareSdk {
        session: String,
        id: String,
    },
    PrepareHost {
        id: String,
        slot: String,
        load: bool,
    },
    FinishSave(ai_game_application::persistence::jobs::Completion),
    FinishReplacement(ai_game_application::persistence::candidate::Completion),
    ProjectionRefresh(u64),
    Tick(Vec<Value>, bool),
    SdkPersistence {
        session: String,
        id: String,
    },
    Save {
        id: String,
        slot: String,
        load: bool,
    },
}
#[derive(Clone, Copy, PartialEq)]
enum Pending {
    ProjectionRefresh,
    Tick,
    Save,
}
enum Reply {
    PreparedSave(ai_game_application::persistence::jobs::Work),
    ProjectionRefresh(ProjectionRefresh),
    Tick(CommittedFrame),
    Save(PersistenceReceipt),
}
pub(crate) enum PersistenceProgress {
    Prepared(ai_game_application::persistence::jobs::Work),
    Complete(PersistenceReceipt),
}
pub(crate) struct Cancellation {
    requested: AtomicBool,
    current: Mutex<ExecutionCancellation>,
}
impl Cancellation {
    fn is_cancelled(&self) -> bool {
        self.requested.load(Ordering::SeqCst)
            || self
                .current
                .lock()
                .expect("cancellation lock")
                .is_cancelled()
    }
    pub(crate) fn cancel(&self) {
        self.requested.store(true, Ordering::SeqCst);
        self.current.lock().expect("cancellation lock").cancel();
    }
    fn replace(&self, next: ExecutionCancellation) {
        let mut current = self.current.lock().expect("cancellation lock");
        if self.requested.load(Ordering::SeqCst) {
            next.cancel();
        }
        *current = next;
    }
}

fn controller_frame(
    cold: Option<&crate::native_controller_resources::Batch>,
    snapshot: &Value,
    player: &ExecutionOwner,
    verify: bool,
    verified: &mut u64,
) -> Result<Option<ControllerFrame>, String> {
    let Some(cold) = cold else { return Ok(None) };
    if snapshot.pointer("/payload/controller").is_none() {
        return Ok(None);
    }
    let revision = player.committed_revision();
    let poses = player
        .visual
        .controller_poses()?
        .ok_or("NATIVE_CONTROLLER_PLAYER_TYPED_POSES_REQUIRED")?;
    let Some((version, frame)) = cold.owned_typed_frame(snapshot, revision, poses)? else {
        return Ok(None);
    };
    if verify {
        // This explicit diagnostic requests the complete observer; normal display
        // never serializes that unused candidate or admits its private header as it.
        let full = player.visual.snapshot(player.source());
        let (old_version, old) = cold
            .owned_frame(&full, revision)?
            .ok_or("NATIVE_CONTROLLER_PLAYER_TYPED_ORACLE_MISSING")?;
        if serde_json::to_vec(&version.palette.observation(&frame)).map_err(|e| e.to_string())?
            != serde_json::to_vec(&old_version.palette.observation(&old))
                .map_err(|e| e.to_string())?
        {
            return Err("NATIVE_CONTROLLER_PLAYER_TYPED_ORACLE_MISMATCH".into());
        }
        *verified += 1;
    }
    let identity =
        crate::native_controller_residency::Identity::from_snapshot(snapshot, revision, &frame)?;
    Ok(Some(ControllerFrame {
        identity,
        frame,
        catalog: snapshot["payload"]["controller"]["catalog"].clone(),
        runtime_work: crate::worker_cost_profile::presentation_work(
            player.runtime(),
            &player.visual,
        ),
    }))
}
struct ChargedReply {
    reply: Reply,
    bytes: usize,
}
/// Created only after worker output admission. No mutable frame access before delivery.
pub(crate) struct MeasuredFrame {
    frame: CommittedFrame,
    bytes: usize,
}
impl MeasuredFrame {
    pub(crate) fn frame(&self) -> &CommittedFrame {
        &self.frame
    }
    pub(crate) fn into_delivery(
        self,
        inputs: usize,
    ) -> Result<(ai_game_presentation::frame::Delivery, usize), String> {
        let bytes = self
            .bytes
            .checked_add(inputs)
            .filter(|n| *n <= crate::delivery_budget::reservation())
            .ok_or("NATIVE_DELIVERY_MESSAGE_BYTES")?;
        Ok((
            ai_game_presentation::frame::Delivery::Frame(self.frame),
            bytes,
        ))
    }
}
#[cfg(test)]
#[test]
fn player_delivery_owned_charge_matches_original_for_real_worker_frames() {
    let (program, scene) = crate::application_execution_tests::tests::fixture();
    let mut worker = SimulationRunner::open(program, scene).unwrap();
    worker.take_initial();
    worker.take_initial_audio();
    worker.take_initial_ui();
    worker.take_initial_controller();
    for tick in 1..=32 {
        let inputs = vec![json!({"action":"input:move","value":if tick%2==0{1.}else{0.}})];
        worker.submit(&inputs).unwrap();
        let end = std::time::Instant::now() + std::time::Duration::from_secs(5);
        let measured = loop {
            if let Some(frame) = worker.poll_measured_tick().unwrap() {
                break frame;
            }
            assert!(std::time::Instant::now() < end, "worker receipt deadline");
            std::thread::sleep(std::time::Duration::from_millis(1));
        };
        assert_eq!(measured.frame().identity.tick, tick);
        assert_eq!(
            measured.bytes,
            crate::delivery_budget::frame_bytes(
                measured.frame(),
                crate::delivery_budget::OUTPUT_BYTES
            )
            .unwrap()
        );
        let input_bytes = crate::delivery_budget::input_bytes(&inputs).unwrap();
        let (delivery, bytes) = measured.into_delivery(input_bytes).unwrap();
        assert_eq!(
            bytes,
            crate::delivery_budget::delivery_bytes(&Ok(delivery), input_bytes).unwrap()
        );
    }
    worker.close().unwrap();
}
#[cfg(test)]
#[test]
fn player_delivery_shared_charge_covers_expansion_and_preserves_frozen_header() {
    let (program, scene) = crate::application_execution_tests::tests::fixture();
    let mut worker = SimulationRunner::open(program, scene).unwrap();
    worker.take_initial();
    worker.take_initial_audio();
    worker.take_initial_ui();
    worker.take_initial_controller();
    for tick in 1..=32 {
        worker
            .submit(&[json!({"action":"input:move","value":1.})])
            .unwrap();
        let end = std::time::Instant::now() + std::time::Duration::from_secs(5);
        let measured = loop {
            if let Some(frame) = worker.poll_measured_tick().unwrap() {
                break frame;
            }
            assert!(std::time::Instant::now() < end);
            std::thread::sleep(std::time::Duration::from_millis(1));
        };
        assert!(measured.frame.shared_snapshot.is_some());
        let identity = measured.frame.identity.clone();
        let (delivery, bytes) = measured.into_delivery(0).unwrap();
        let ai_game_presentation::frame::Delivery::Frame(mut frame) = delivery else {
            panic!("frame")
        };
        frame.materialize().unwrap();
        assert!(frame.shared_snapshot.is_none());
        assert_eq!(
            crate::commit_identity::snapshot_identity(frame.snapshot.as_ref().unwrap())
                .unwrap(),
            identity
        );
        assert_eq!(identity.tick, tick);
        assert!(
            crate::delivery_budget::frame_bytes(
                &frame,
                crate::delivery_budget::OUTPUT_BYTES
            )
            .unwrap()
                <= bytes
        );
        assert!(
            !frame.snapshot.as_ref().unwrap()["payload"]["drawables"]
                .as_array()
                .unwrap()
                .is_empty()
        );
    }
    worker.close().unwrap();
}
struct WorkerOutput {
    sender: Option<SyncSender<Result<ChargedReply, String>>>,
    wake: Arc<Mutex<Option<Box<dyn Fn() + Send>>>>,
}
#[cfg(test)]
#[test]
fn player_delivery_order_capacity_is_charged_and_malformed_capture_rejected() {
    let (program, scene) = crate::application_execution_tests::tests::fixture();
    let mut worker = SimulationRunner::open(program, scene).unwrap();
    worker
        .submit(&[json!({"action":"input:move","value":1.})])
        .unwrap();
    let deadline = std::time::Instant::now() + std::time::Duration::from_secs(5);
    let mut frame = loop {
        if let Some(frame) = worker.poll_measured_tick().unwrap() {
            break frame.frame;
        }
        assert!(std::time::Instant::now() < deadline);
        std::thread::sleep(std::time::Duration::from_millis(1));
    };
    let limit = crate::delivery_budget::OUTPUT_BYTES;
    let before = crate::delivery_budget::frame_bytes(&frame, limit).unwrap();
    let order = frame
        .shared_snapshot
        .as_mut()
        .unwrap()
        .order
        .as_mut()
        .unwrap();
    let old_capacity = order.capacity();
    order.reserve_exact(1024);
    let added = (order.capacity() - old_capacity) * std::mem::size_of::<f64>();
    assert_eq!(
        crate::delivery_budget::frame_bytes(&frame, limit).unwrap(),
        before + added
    );
    assert!(crate::delivery_budget::frame_bytes(&frame, before + added - 1).is_err());
    frame
        .shared_snapshot
        .as_mut()
        .unwrap()
        .order
        .as_mut()
        .unwrap()
        .clear();
    assert_eq!(
        crate::delivery_budget::frame_bytes(&frame, limit).unwrap_err(),
        "NATIVE_COMMIT_PROJECTION_ORDER"
    );
    worker.close().unwrap();
}
impl WorkerOutput {
    fn send(&self, result: Result<ChargedReply, String>) -> bool {
        if self.sender.as_ref().unwrap().send(result).is_err() {
            return false;
        }
        if let Some(wake) = &*self.wake.lock().expect("worker wake") {
            wake();
        }
        true
    }
}
impl Drop for WorkerOutput {
    fn drop(&mut self) {
        // Disconnect before waking: otherwise the owner could see Empty and
        // go back to sleep just before the sender disappears during unwinding.
        self.sender.take();
        if let Some(wake) = &*self.wake.lock().expect("worker wake") {
            wake();
        }
    }
}
#[path = "simulation_owner.rs"]
mod owner;
pub(crate) use owner::LocalWorker;

pub struct SimulationRunner {
    owns_cancellation: bool,
    #[cfg(test)]
    output_limit: Arc<std::sync::atomic::AtomicUsize>,
    dispatch: Option<crate::dispatch_host::SimulationDispatch>,
    dispatch_terminal: Option<Value>,
    wake: Arc<Mutex<Option<Box<dyn Fn() + Send>>>>,
    commands: Option<SyncSender<Command>>,
    receipts: Option<Receiver<Result<ChargedReply, String>>>,
    thread: Option<JoinHandle<()>>,
    cancellation: Arc<Cancellation>,
    initial: Option<Value>,
    initial_identity: CommitIdentity,
    initial_game_pause: Option<ai_game_runtime::native_execution::game_pause::Clock>,
    initial_audio: Option<Value>,
    initial_ui: Option<Value>,
    initial_controller: Option<ControllerFrame>,
    pending: Option<Pending>,
}
impl SimulationRunner {
    #[cfg(test)]
    pub(crate) fn limit_output_for_test(&self, bytes: usize) {
        assert!(!self.in_flight() && self.dispatch.is_none());
        assert!(bytes > 0 && bytes <= crate::delivery_budget::OUTPUT_BYTES);
        self.output_limit.store(bytes, Ordering::SeqCst);
    }
    #[cfg(test)]
    pub fn open(program: Value, scene: Value) -> Result<Self, String> {
        Self::open_with_wake(program, scene, None)
    }
    #[cfg(test)]
    pub fn open_with_wake(
        program: Value,
        scene: Value,
        wake: Option<Box<dyn Fn() + Send>>,
    ) -> Result<Self, String> {
        Self::open_with_probe(program, scene, wake, None)
    }
    #[cfg(test)]
    pub fn open_with_probe(
        program: Value,
        scene: Value,
        wake: Option<Box<dyn Fn() + Send>>,
        before_tick: Option<Box<dyn FnMut(u64, &ExecutionCancellation) + Send>>,
    ) -> Result<Self, String> {
        Self::open_with_persistence(program, scene, wake, before_tick, None)
    }
    pub fn open_with_persistence(
        program: Value,
        scene: Value,
        wake: Option<Box<dyn Fn() + Send>>,
        before_tick: Option<Box<dyn FnMut(u64, &ExecutionCancellation) + Send>>,
        persistence: Option<SaveConfiguration>,
    ) -> Result<Self, String> {
        Self::open_with_controller(program, scene, wake, before_tick, persistence, None)
    }
    pub(crate) fn open_with_controller(
        program: Value,
        scene: Value,
        wake: Option<Box<dyn Fn() + Send>>,
        before_tick: Option<Box<dyn FnMut(u64, &ExecutionCancellation) + Send>>,
        persistence: Option<SaveConfiguration>,
        cold: Option<Arc<crate::native_controller_resources::Batch>>,
    ) -> Result<Self, String> {
        Self::open_with_controller_detail(
            program,
            scene,
            wake,
            before_tick,
            persistence,
            cold,
            false,
            false,
        )
    }
    pub(crate) fn open_with_controller_observation(
        program: Value,
        scene: Value,
        wake: Option<Box<dyn Fn() + Send>>,
        before_tick: Option<Box<dyn FnMut(u64, &ExecutionCancellation) + Send>>,
        persistence: Option<SaveConfiguration>,
        cold: Option<Arc<crate::native_controller_resources::Batch>>,
    ) -> Result<Self, String> {
        Self::open_with_controller_detail(
            program,
            scene,
            wake,
            before_tick,
            persistence,
            cold,
            true,
            false,
        )
    }
    pub(crate) fn open_with_controller_detail(
        program: Value,
        scene: Value,
        wake: Option<Box<dyn Fn() + Send>>,
        before_tick: Option<Box<dyn FnMut(u64, &ExecutionCancellation) + Send>>,
        persistence: Option<SaveConfiguration>,
        cold: Option<Arc<crate::native_controller_resources::Batch>>,
        full_observation: bool,
        upload_observation: bool,
    ) -> Result<Self, String> {
        Self::open_with_mesh_upload_detail(
            program,
            scene,
            wake,
            before_tick,
            persistence,
            cold,
            full_observation,
            upload_observation,
            false,
        )
    }

    pub(crate) fn open_with_mesh_upload_detail(
        program: Value,
        scene: Value,
        wake: Option<Box<dyn Fn() + Send>>,
        before_tick: Option<Box<dyn FnMut(u64, &ExecutionCancellation) + Send>>,
        persistence: Option<SaveConfiguration>,
        cold: Option<Arc<crate::native_controller_resources::Batch>>,
        full_observation: bool,
        upload_observation: bool,
        mesh_upload_observation: bool,
    ) -> Result<Self, String> {
        Self::open_with_commit_ledger(
            program,
            scene,
            wake,
            before_tick,
            persistence,
            cold,
            full_observation,
            upload_observation,
            mesh_upload_observation,
            None,
        )
    }

    pub(crate) fn open_with_commit_ledger(
        program: Value,
        scene: Value,
        wake: Option<Box<dyn Fn() + Send>>,
        mut before_tick: Option<Box<dyn FnMut(u64, &ExecutionCancellation) + Send>>,
        persistence: Option<SaveConfiguration>,
        cold: Option<Arc<crate::native_controller_resources::Batch>>,
        full_observation: bool,
        upload_observation: bool,
        mesh_upload_observation: bool,
        commit_ledger: Option<crate::commit_ledger::Shared>,
    ) -> Result<Self, String> {
        let (commands, requests) = mpsc::sync_channel::<Command>(1);
        let capabilities = crate::capability_host::installed()?;
        #[cfg(test)]
        let output_limit = Arc::new(std::sync::atomic::AtomicUsize::new(
            crate::delivery_budget::frame_limit(),
        ));
        #[cfg(test)]
        let worker_output_limit = output_limit.clone();
        let (results, receipts) = mpsc::sync_channel(1);
        let (ready, opened) = mpsc::sync_channel(1);
        let frame_limit = crate::delivery_budget::frame_limit();
        let decode_context = crate::resource_decode_live::capture();
        let shared_wake = Arc::new(Mutex::new(wake));
        let worker_wake = shared_wake.clone();
        let thread = thread::Builder::new()
            .name("simulation".into())
            .spawn(move || {
                let _display_scope = crate::delivery_budget::enter_frame_limit(frame_limit);
                let _decode_scope = crate::resource_decode_live::enter(decode_context);
                let output = WorkerOutput {
                    sender: Some(results),
                    wake: worker_wake,
                };
                let mut player = match ExecutionOwner::open_with_capabilities(&program, &scene, capabilities.clone()) {
                    Ok(player) => player,
                    Err(error) => {
                        let _ = ready.send(Err(error));
                        return;
                    }
                };
                if let Err(error)=crate::network_host::attach(&mut player) {let _=ready.send(Err(error));return;}
                if let Some(admission) = player.capability_admission() {
                    eprintln!("{}", serde_json::json!({"version":"engine-capability-session/1",
                        "profile":capabilities.profile(),"admission":admission}));
                }
                let cancellation = Arc::new(Cancellation { requested: AtomicBool::new(false), current: Mutex::new(player.cancellation_handle()) });
                drop(program);
                drop(scene);
                let mut cost_profile=match crate::worker_cost_profile::Optional::from_environment(){
                    Ok(profile)=>profile,Err(error)=>{let _=ready.send(Err(error));return;}
                };
                if let Some(ledger)=&commit_ledger { ledger.bind(player.session_identity(),player.committed_revision(),player.tick()); }
                let verify_typed=match std::env::var("AI_GAME_PLAYER_VERIFY_TYPED_FRAME").ok().as_deref(){None=>false,Some("1")=>true,_=>{let _=ready.send(Err("NATIVE_CONTROLLER_PLAYER_TYPED_ORACLE_SELECTION_INVALID".into()));return;}};
                let mut verified_typed=0;
                let snapshot=|player:&ExecutionOwner|if mesh_upload_observation{player.visual.upload_snapshot(player.source(), full_observation, true, player.source_address_bounded(65536))}else if upload_observation{player.visual.upload_snapshot(player.source(), full_observation, false, player.source_address_bounded(65536))}else if full_observation{player.visual.snapshot(player.source())}else{player.visual.display_snapshot(player.source())};
                let mut publisher=match Publisher::new(player.session_identity(),player.committed_revision(),player.tick()) { Ok(p)=>p, Err(error)=>{let _=ready.send(Err(error));return;} };
                let mut initial=snapshot(&player);
                if let Some(clock) = player.game_clock() { initial["gamePause"] = json!(clock); }
                ai_game_presentation::frame::stamp(&mut initial,publisher.identity());
                let controller=match controller_frame(cold.as_deref(),&initial,&player,verify_typed,&mut verified_typed){
                    Ok(controller)=>controller,Err(error)=>{let _=ready.send(Err(error));return;}
                };
                let initial_audio=player.audio.reset(player.runtime().id(), player.runtime().revision(), player.runtime().tick());let initial_ui=player.ui.presentation(&player.input_declarations());
                if let Err(error)=crate::delivery_budget::initial_bytes(&initial,initial_audio.as_ref(),&initial_ui,controller.as_ref()) {
                    let _=ready.send(Err(error));return;
                }
                if ready
                    .send(Ok((cancellation.clone(), initial, initial_audio, initial_ui,controller)))
                    .is_err()
                {
                    return;
                }
                let inline_pose_diagnostic=std::env::var_os("AI_GAME_PLAYER_POSE_INLINE_DIAGNOSTIC").is_some();
                let mut failed_tick = false;
                let mut execute = |command: Command| -> Result<ChargedReply, String> {
                    if cancellation.is_cancelled() {
                        return Err("SDK_EXECUTION_CANCELLED".into());
                    }
                    #[cfg(test)]
                    let output_limit=worker_output_limit.load(Ordering::SeqCst);
                    #[cfg(not(test))]
                    let output_limit=frame_limit;
                    publisher.ensure_open()?;
                    if let Command::ProjectionRefresh(request)=&command {
                        let result=(||{
                            let identity=publisher.identity().clone();
                            if failed_tick || player.tick()!=identity.tick || player.session_identity()!=identity.session || player.committed_revision()!=identity.execution_revision {
                                return Err("NATIVE_PROJECTION_REFRESH_FAILED".to_owned());
                            }
                            { let ports = player.output_ports(); ports.visual.complete_controller_observation(ports.source, |requests| ports.runtime.capture_animation_poses(requests).map_err(ai_game_application::execution_error::diagnostic)) }?;
                            let (mut full, pending_scene)=match player.visual.refresh_snapshot(player.source(),full_observation)? {
                                Some((header, packet))=>(header,Some(packet)),
                                None=>(snapshot(&player),None),
                            };
                            ai_game_presentation::frame::stamp(&mut full,&identity);
                            let controller=controller_frame(cold.as_deref(),&full,&player,verify_typed,&mut verified_typed)?;
                            let refresh=ProjectionRefresh {request:*request,identity:identity.clone(),snapshot:full,controller,pending_scene};
                            let bytes=publisher.admit_refresh(&refresh,output_limit)?;
                            Ok(ChargedReply{reply:Reply::ProjectionRefresh(refresh),bytes})
                        })();
                        return result;
                    }
                    let before_operation_tick = player.tick();
                    let is_tick = matches!(&command, Command::Tick(..));
                    let result = match command {
                        Command::Schedule{..}=>unreachable!("schedule owns the outer loop"),
                        Command::ProjectionRefresh(_)=>unreachable!("refresh handled without Tick"),
                        Command::Tick(..) if failed_tick => Err(json!({"code":"SDK_SESSION_FAILED","detail":"load a valid checkpoint before resuming"}).to_string()),
                        Command::Tick(inputs,prepare_display) => {
                            if let Some(before_tick) = &mut before_tick {
                                before_tick(player.tick(), &player.cancellation_handle());
                            }
                            let revision = player.visual.revision();
                            cost_profile.begin(player.session_identity(),player.committed_revision(),player.tick());
                            crate::render_timeline::point("simulation.step-start", before_operation_tick + 1);
                            let started=commit_ledger.as_ref().map(|_|std::time::Instant::now());
                            let deferred=!inline_pose_diagnostic&&!full_observation&&cold.is_some()&&!upload_observation&&!mesh_upload_observation&&!verify_typed;
                            let prepare_display=prepare_display&&!inline_pose_diagnostic&&!full_observation&&!upload_observation&&!mesh_upload_observation&&!verify_typed;
                            let stepped=cost_profile.measure_step(|timings|if prepare_display {player.step_prepared(&inputs,timings,deferred)}else if deferred {player.step_deferred(&inputs,timings)}else{player.step_profiled(&inputs,timings)});
                            crate::render_timeline::point(if stepped.is_ok(){"simulation.step-end"}else{"simulation.step-failed"}, before_operation_tick + 1);
                            if let (Some(ledger),Some(started))=(&commit_ledger,started) {
                                let elapsed=started.elapsed();
                                if player.tick() == before_operation_tick + 1 { ledger.commit(player.session_identity(),player.committed_revision(),player.tick(),elapsed); }
                                else { ledger.fail("STEP_FAILED"); }
                            }
                            stepped.and_then(|()| {
                                let identity=publisher.advance(player.session_identity(),player.committed_revision(),player.tick(),CommitKind::Tick)?;
                                let requests = player.pending_persistence_requests();
                                let persistence_inputs = player.take_persistence_trace();
                                let mut shared_snapshot=None;
                                let projection=(player.visual.revision()!=revision).then(||cost_profile.measure(crate::worker_cost_profile::Stage::Snapshot,||{
                                    if upload_observation||mesh_upload_observation||(full_observation&&verify_typed){snapshot(&player)}else{
                                        let (header,packet)={ let ports = player.output_ports(); ports.visual.shared_display_snapshot(ports.source, full_observation) };shared_snapshot=packet;header
                                    }
                                }));
                                let preparation=player.visual.take_pose_preparation()?.map(|(input,projection,bytes)|crate::projection::pose::Preparation{
                                    identity:identity.clone(),profile:cost_profile.enabled(),input,projection,bytes,cold:cold.as_ref().expect("selected cold resources").clone(),full_observation,runtime_work:crate::worker_cost_profile::presentation_work(player.runtime(), &player.visual)});
                                Ok(Reply::Tick(CommittedFrame {
                                    identity,
                                    reliable: ai_game_presentation::frame::ReliableOutput {
                                        game_pause: player.game_clock(),
                                        input_rejections: player.take_input_rejections(),
                                        ui: player.ui.take(),
                                        persistence_requests: requests,
                                        persistence_inputs,
                                    },
                                    visual: None,
                                    preparation,
                                    shared_snapshot,
                                    render_versions: None,
                                    render_base: None,
                                    controller: None,
                                    audio: { let ports = player.output_ports(); ports.audio.take(ports.runtime.id(), ports.runtime.revision(), ports.runtime.tick()) },
                                    snapshot: projection,
                                }))
                            })
                        }
                        Command::FinishSave(completion) => player.accept_async_save(completion,failed_tick).and_then(|receipt| {
                            let identity=publisher.advance(player.session_identity(),player.committed_revision(),player.tick(),CommitKind::Control)?;
                            Ok(Reply::Save(PersistenceReceipt{identity,controller:None,game_pause:None,receipt,ui:None,audio:None,
                                tick:player.tick(),snapshot:None,input_actions:None}))}),
                        command @ (Command::SdkPersistence { .. } | Command::Save { .. } | Command::PrepareSdk{..} | Command::PrepareHost{..} | Command::FinishReplacement(_)) => {
                            use ai_game_application::operations::{execute, Request};
                            let outcome=if let Command::FinishReplacement(completion)=command {
                                player.accept_replacement(completion,failed_tick)?
                            }else{
                                let operation = match &command {
                                    Command::SdkPersistence { session, id } | Command::PrepareSdk{session,id} => Request::Sdk { session, id },
                                    Command::Save { id, slot, load } | Command::PrepareHost{id,slot,load} => Request::Host { id, slot, load: *load },
                                    _ => unreachable!("control operation"),
                                };
                                let storage=persistence.as_ref().map(|p|(p.root.as_path(),p.game_id.as_str()));
                                if matches!(&command,Command::PrepareSdk{..}|Command::PrepareHost{..}) {
                                    match ai_game_application::operations::prepare(&mut player,storage,operation,failed_tick) {
                                        ai_game_application::operations::Preparation::Complete(outcome)=>outcome,
                                        ai_game_application::operations::Preparation::Captured(job)=>{
                                            return Ok(ChargedReply{reply:Reply::PreparedSave(job),bytes:0});
                                        }
                                    }
                                }else{execute(&mut player,storage,operation,failed_tick)}
                            };
                            if outcome.replaced { cancellation.replace(player.cancellation_handle()); }
                            if outcome.recovered { failed_tick = false; }
                            let restored = outcome.replaced;
                            let kind=if restored {CommitKind::Replacement}else{CommitKind::Control};
                            let identity=publisher.advance(player.session_identity(),player.committed_revision(),player.tick(),kind)?;
                            Ok(Reply::Save(PersistenceReceipt { identity,controller:None,game_pause:restored.then(||player.game_clock()).flatten(),
                                receipt:outcome.receipt, ui:restored.then(||player.ui.presentation(&player.input_declarations())),
                                audio:if restored {player.audio.reset(player.runtime().id(), player.runtime().revision(), player.runtime().tick())} else {None}, tick:player.tick(),
                                snapshot:restored.then(||snapshot(&player)), input_actions:restored.then(||player.input_declarations()) }))
                        }
                    };
                    let mut result=result.and_then(|mut reply|{
                        let admitted = (|| {
                        match &mut reply {
                            Reply::Tick(frame)=>publisher.bind_tick(frame)?,
                            Reply::Save(receipt)=>publisher.bind_receipt(receipt)?,
                            _=>unreachable!("noncommitting operation handled separately"),
                        }
                        let deferred=matches!(&reply,Reply::Tick(f) if f.preparation.is_some());
                        let (snapshot,target)=match &mut reply{Reply::Tick(frame)=>(&frame.snapshot,&mut frame.controller),Reply::Save(receipt)=>(&receipt.snapshot,&mut receipt.controller),Reply::PreparedSave(_)=>unreachable!("separate save preparation"),Reply::ProjectionRefresh(_)=>unreachable!("separate projection query")};
                        if let Some(snapshot)=snapshot.as_ref().filter(|_|!deferred){match cost_profile.measure(crate::worker_cost_profile::Stage::Controller,||controller_frame(cold.as_deref(),snapshot,&player,verify_typed,&mut verified_typed)){
                            Ok(frame)=>*target=frame,Err(error)=>{failed_tick=true;return Err(error)}
                        }}
                        let bytes=cost_profile.measure(crate::worker_cost_profile::Stage::OutputAdmission,||match &reply{
                            Reply::Tick(frame)=>publisher.admit_tick(frame,output_limit),
                            Reply::Save(receipt)=>publisher.admit_receipt(receipt,output_limit),
                            _=>unreachable!("noncommitting operation handled separately"),
                        })?;
                        Ok::<_,String>(bytes)
                        })();
                        match admitted {
                            Ok(bytes)=>Ok(ChargedReply{reply,bytes}),
                            Err(error)=>Err(match &reply {
                                Reply::Tick(frame)=>publisher.reject_frame(frame,&error),
                                Reply::Save(receipt)=>publisher.reject_receipt(receipt,&error),
                                _=>error,
                            }),
                        }
                    });
                    if is_tick && result.is_err() {
                        failed_tick = true;
                        if player.tick() == before_operation_tick + 1 {
                            let error=result.as_ref().err().expect("failed Tick");
                            if crate::delivery_budget::rejection(error).is_none() {
                                let rejections=player.take_input_rejections();
                                result=Err(publisher.reject_unpublished_tick(
                                    player.session_identity(),player.committed_revision(),player.tick(),error,
                                    rejections,player.pending_persistence_requests(),
                                )?);
                            }
                        }
                    }
                    if let Some(ledger)=&commit_ledger {
                        ledger.check_identity(player.session_identity(),player.committed_revision(),player.tick());
                        if result.is_err() { ledger.fail("WORKER_REPLY_FAILED"); }
                    }
                    if is_tick {cost_profile.finish(player.session_identity(),player.committed_revision(),player.tick(),result.is_ok());}
                    result.map_err(crate::delivery_budget::bound_error)
                };
                while let Ok(command) = requests.recv() {
                    if let Command::Schedule{control,options,wait}=command {
                        crate::dispatch_host::run(LocalWorker::new(&mut execute,cancellation.clone()),control,options,wait);
                        break;
                    }
                    if !output.send(execute(command)) || cancellation.is_cancelled() {break;}
                }
                drop(execute);
                if player.selected_network() {
                    let retired=player.close_network();
                    eprintln!("{}",json!({"version":"network-retirement/1","retired":retired.is_ok(),"work":player.network_observation()}));
                    assert!(retired.is_ok(),"NETWORK_RETIRE_FAILED");
                }
                if verify_typed {eprintln!("{}",json!({"version":"native-controller-typed-oracle/1","verifiedCandidates":verified_typed,"scope":"Explicit independent Value-to-typed palette byte comparison only; default off, not performance qualification."}));}
            })
            .map_err(|e| e.to_string())?;
        match opened.recv() {
            Ok(Ok((cancellation, initial, initial_audio, initial_ui, initial_controller))) => {
                Ok(Self {
                    #[cfg(test)]
                    output_limit,
                    owns_cancellation: true,
                    dispatch: None,
                    dispatch_terminal: None,
                    wake: shared_wake,
                    commands: Some(commands),
                    receipts: Some(receipts),
                    thread: Some(thread),
                    cancellation,
                    initial_game_pause: initial.get("gamePause").map(|v|serde_json::from_value(v.clone()).expect("committed game clock")),
                    initial_identity: serde_json::from_value(initial["commitIdentity"].clone())
                        .expect("stamped initial identity"),
                    initial: Some(initial),
                    initial_audio,
                    initial_ui: Some(initial_ui),
                    initial_controller,
                    pending: None,
                })
            }
            outcome => {
                drop(commands);
                drop(receipts);
                let _ = thread.join();
                Err(match outcome {
                    Ok(Err(error)) => error,
                    _ => "NATIVE_WORKER_OPEN_FAILED".into(),
                })
            }
        }
    }
    #[allow(dead_code)] // Separate from render data; default window consumer is pending.
    pub fn take_initial_audio(&mut self) -> Option<Value> {
        self.initial_audio.take()
    }
    pub fn take_initial_ui(&mut self) -> Option<Value> {
        self.initial_ui.take()
    }
    pub fn take_initial(&mut self) -> Option<Value> {
        self.initial.take()
    }
    pub(crate) fn initial_game_pause(&self) -> Option<ai_game_runtime::native_execution::game_pause::Clock> { self.initial_game_pause }
    pub(crate) fn initial_identity(&self) -> &CommitIdentity {
        &self.initial_identity
    }
    /// Cancellation remains independently accessible while the owner executes.
    pub(crate) fn cancellation(&self) -> Arc<Cancellation> {
        self.cancellation.clone()
    }
    pub(crate) fn start_schedule(
        &mut self,
        control: crate::dispatch_host::Control,
        options: ai_game_application::persistence::jobs::Options,
        wait: ai_game_platform_wait::Receiver<()>,
    ) -> Result<JoinHandle<()>, String> {
        if self.in_flight() {
            return Err("NATIVE_WORKER_BUSY".into());
        }
        let notify = self.wake.lock().expect("worker wake").take();
        control.install_notify(notify);
        self.commands
            .as_ref()
            .ok_or("NATIVE_WORKER_CLOSED")?
            .try_send(Command::Schedule {
                control,
                options,
                wait,
            })
            .map_err(|_| "NATIVE_WORKER_UNAVAILABLE")?;
        // Ownership of shutdown passes to SimulationDispatch. The world stays
        // on the original thread; the one-time activation is the last command.
        self.owns_cancellation = false;
        self.commands.take();
        self.receipts.take();
        self.thread
            .take()
            .ok_or_else(|| "NATIVE_WORKER_CLOSED".into())
    }
    pub(crate) fn take_initial_controller(&mut self) -> Option<ControllerFrame> {
        self.initial_controller.take()
    }
    pub(crate) fn activate_dispatch(
        &mut self,
        tick: u64,
        audit: ai_game_interaction::audit::NativeInputAudit,
    ) -> Result<crate::dispatch_host::Control, String> {
        if self.dispatch.is_some() || self.in_flight() {
            return Err("NATIVE_WORKER_BUSY".into());
        }
        let owned = Self {
            #[cfg(test)]
            output_limit: self.output_limit.clone(),
            owns_cancellation: true,
            dispatch: None,
            dispatch_terminal: None,
            wake: self.wake.clone(),
            initial_identity: self.initial_identity.clone(),
            initial_game_pause: self.initial_game_pause,
            commands: self.commands.take(),
            receipts: self.receipts.take(),
            thread: self.thread.take(),
            cancellation: self.cancellation.clone(),
            initial: self.initial.take(),
            initial_audio: self.initial_audio.take(),
            initial_ui: self.initial_ui.take(),
            initial_controller: self.initial_controller.take(),
            pending: self.pending.take(),
        };
        let dispatch =
            crate::dispatch_host::SimulationDispatch::start(owned, tick, audit)?;
        let control = dispatch.control();
        self.dispatch = Some(dispatch);
        Ok(control)
    }
    pub(crate) fn scheduled_control(&self) -> Option<crate::dispatch_host::Control> {
        self.dispatch.as_ref().map(|d| d.control())
    }
    pub(crate) fn scheduled(&self) -> bool {
        self.dispatch.is_some()
    }
    pub(crate) fn take_committed_inputs(&mut self) -> Vec<Value> {
        self.dispatch
            .as_mut()
            .map_or_else(Vec::new, |d| d.take_inputs())
    }
    pub(crate) fn dispatch_terminal(&self) -> Option<&Value> {
        self.dispatch_terminal.as_ref()
    }
    pub fn in_flight(&self) -> bool {
        if let Some(d) = &self.dispatch {
            return d.control().busy();
        }
        self.pending.is_some()
    }
    pub fn tick_in_flight(&self) -> bool {
        if let Some(d) = &self.dispatch {
            return d.control().tick_in_flight();
        }
        self.pending == Some(Pending::Tick)
    }
    pub fn submit(&mut self, inputs: &[Value]) -> Result<(), String> {
        if self.scheduled() {
            return Err("NATIVE_HOST_OWNS_TICK".into());
        }
        if self.cancellation.is_cancelled() || self.commands.is_none() {
            return Err("NATIVE_WORKER_CLOSED".into());
        }
        if self.pending.is_some() {
            return Err("NATIVE_WORKER_BUSY".into());
        }
        if inputs.len() > 256 {
            return Err("NATIVE_INPUT_QUEUE_LIMIT".into());
        }
        crate::delivery_budget::input_bytes(inputs)?;
        if inputs
            .iter()
            .any(|v| v["action"].as_str().is_some_and(|s| s.len() > 256))
        {
            return Err("NATIVE_INPUT_ACTION_BYTES".into());
        }
        self.commands
            .as_ref()
            .unwrap()
            .try_send(Command::Tick(inputs.to_vec(), false))
            .map_err(|_| "NATIVE_WORKER_UNAVAILABLE")?;
        self.pending = Some(Pending::Tick);
        Ok(())
    }
    pub(crate) fn submit_projection_refresh(&mut self, request: u64) -> Result<(), String> {
        if let Some(d) = &self.dispatch {
            return d.control().request_projection_refresh(request);
        }
        if request == 0 || request > ((1_u64 << 53) - 1) {
            return Err("NATIVE_REFRESH_REQUEST_INVALID".into());
        }
        if self.cancellation.is_cancelled() || self.commands.is_none() {
            return Err("NATIVE_WORKER_CLOSED".into());
        }
        if self.pending.is_some() {
            return Err("NATIVE_WORKER_BUSY".into());
        }
        self.commands
            .as_ref()
            .unwrap()
            .try_send(Command::ProjectionRefresh(request))
            .map_err(|_| "NATIVE_WORKER_UNAVAILABLE")?;
        self.pending = Some(Pending::ProjectionRefresh);
        Ok(())
    }
    pub(crate) fn poll_projection_refresh(&mut self) -> Result<Option<ProjectionRefresh>, String> {
        if let Some(d) = &mut self.dispatch {
            return if d.next_kind() == Some("refresh") {
                match d.poll().unwrap()? {
                    ai_game_presentation::frame::Delivery::ProjectionRefresh(r) => Ok(Some(r)),
                    _ => unreachable!("selected refresh"),
                }
            } else {
                Ok(None)
            };
        }
        if self.pending != Some(Pending::ProjectionRefresh) {
            return Ok(None);
        }
        self.poll_reply()?
            .map(|r| match r.reply {
                Reply::ProjectionRefresh(r) => Ok(r),
                _ => Err("NATIVE_WORKER_RECEIPT_KIND".into()),
            })
            .transpose()
    }
    pub fn poll(&mut self) -> Result<Option<CommittedFrame>, String> {
        if let Some(d) = &mut self.dispatch {
            use ai_game_presentation::frame::Delivery;
            return match d.next_kind() {
                Some("frame" | "error" | "cancel") => match d.poll().unwrap()? {
                    Delivery::Frame(frame) => Ok(Some(frame)),
                    Delivery::Cancelled {
                        inputs,
                        requests,
                        save_outcomes,
                        failure,
                    } => {
                        let mut terminal = json!({"status":"cancelled","inputs":inputs,"requests":requests,"saveOutcomes":save_outcomes});
                        if let Some(error) = &failure {
                            terminal["failure"] = json!(error);
                        }
                        self.dispatch_terminal = Some(terminal);
                        if let Some(error) = failure {
                            Err(error)
                        } else {
                            Ok(None)
                        }
                    }
                    _ => unreachable!("selected delivery"),
                },
                _ => Ok(None),
            };
        }
        self.poll_measured_tick()?
            .map(|r| {
                let mut frame = r.frame;
                if let Err(error) = frame.materialize() {
                    self.cancellation.cancel();
                    return Err(error);
                }
                Ok(frame)
            })
            .transpose()
    }
    pub(crate) fn poll_measured_tick(&mut self) -> Result<Option<MeasuredFrame>, String> {
        if self.dispatch.is_some() {
            return Err("NATIVE_HOST_OWNS_TICK".into());
        }
        if self.pending != Some(Pending::Tick) {
            return Ok(None);
        }
        self.poll_reply()?
            .map(|r| match r.reply {
                Reply::Tick(frame) => Ok(MeasuredFrame {
                    frame,
                    bytes: r.bytes,
                }),
                _ => Err("NATIVE_WORKER_RECEIPT_KIND".into()),
            })
            .transpose()
    }
    pub(crate) fn prepare_persistence(
        &mut self,
        id: &str,
        slot: Option<&str>,
        session: Option<&str>,
        load: bool,
    ) -> Result<(), String> {
        if self.cancellation.is_cancelled() {
            return Err("NATIVE_WORKER_CLOSED".into());
        }
        if !ai_game_storage::container::valid_request_identity(id, slot.unwrap_or("slot"))
            || session.is_some_and(|s| {
                !s.starts_with("session:")
                    || !ai_game_storage::container::valid_request_identity(s, "slot")
            })
        {
            return Err("SAVE_REQUEST_INVALID".into());
        }
        if self.pending.is_some() {
            return Err("NATIVE_WORKER_BUSY".into());
        }
        let command = match (slot, session) {
            (Some(slot), None) => Command::PrepareHost {
                id: id.into(),
                slot: slot.into(),
                load,
            },
            (None, Some(session)) => Command::PrepareSdk {
                id: id.into(),
                session: session.into(),
            },
            _ => return Err("SAVE_REQUEST_INVALID".into()),
        };
        self.commands
            .as_ref()
            .ok_or("NATIVE_WORKER_CLOSED")?
            .try_send(command)
            .map_err(|_| "NATIVE_WORKER_UNAVAILABLE")?;
        self.pending = Some(Pending::Save);
        Ok(())
    }
    pub(crate) fn finish_save(
        &mut self,
        completion: ai_game_application::persistence::jobs::Completion,
    ) -> Result<(), String> {
        if self.pending.is_some() {
            return Err("NATIVE_WORKER_BUSY".into());
        }
        self.commands
            .as_ref()
            .ok_or("NATIVE_WORKER_CLOSED")?
            .try_send(Command::FinishSave(completion))
            .map_err(|_| "NATIVE_WORKER_UNAVAILABLE")?;
        self.pending = Some(Pending::Save);
        Ok(())
    }
    pub(crate) fn poll_persistence_progress(
        &mut self,
    ) -> Result<Option<PersistenceProgress>, String> {
        if self.pending != Some(Pending::Save) {
            return Ok(None);
        }
        self.poll_reply()?
            .map(|r| match r.reply {
                Reply::PreparedSave(job) => Ok(PersistenceProgress::Prepared(job)),
                Reply::Save(receipt) => Ok(PersistenceProgress::Complete(receipt)),
                _ => Err("NATIVE_WORKER_RECEIPT_KIND".into()),
            })
            .transpose()
    }
    /// Host controls only. Paths/game identity are fixed when the worker opens.
    #[allow(dead_code)] // Window/game SDK controls will call this entrypoint.
    pub fn submit_persistence(&mut self, id: &str, slot: &str, load: bool) -> Result<(), String> {
        if let Some(d) = &self.dispatch {
            return d.control().save(id, slot, load);
        }
        if self.cancellation.is_cancelled() || self.commands.is_none() {
            return Err("NATIVE_WORKER_CLOSED".into());
        }
        if self.pending.is_some() {
            return Err("NATIVE_WORKER_BUSY".into());
        }
        if !ai_game_storage::container::valid_request_identity(id, slot) {
            return Err("SAVE_REQUEST_INVALID".into());
        }
        self.commands
            .as_ref()
            .unwrap()
            .try_send(Command::Save {
                id: id.into(),
                slot: slot.into(),
                load,
            })
            .map_err(|_| "NATIVE_WORKER_UNAVAILABLE")?;
        self.pending = Some(Pending::Save);
        Ok(())
    }
    /// Dispatch only a request already committed by the selected game session.
    #[allow(dead_code)] // Window consumer is not installed yet.
    pub fn submit_sdk_persistence(&mut self, session: &str, id: &str) -> Result<(), String> {
        if self.cancellation.is_cancelled() || self.commands.is_none() {
            return Err("NATIVE_WORKER_CLOSED".into());
        }
        if self.pending.is_some() {
            return Err("NATIVE_WORKER_BUSY".into());
        }
        if !ai_game_storage::container::valid_request_identity(session, "slot")
            || !session.starts_with("session:")
            || !ai_game_storage::container::valid_request_identity(id, "slot")
        {
            return Err("SAVE_REQUEST_INVALID".into());
        }
        self.commands
            .as_ref()
            .unwrap()
            .try_send(Command::SdkPersistence {
                session: session.into(),
                id: id.into(),
            })
            .map_err(|_| "NATIVE_WORKER_UNAVAILABLE")?;
        self.pending = Some(Pending::Save);
        Ok(())
    }
    #[allow(dead_code)] // Separate from Tick receipts; reading a save cannot advance the clock.
    pub fn poll_persistence(&mut self) -> Result<Option<PersistenceReceipt>, String> {
        if let Some(d) = &mut self.dispatch {
            return if d.next_kind() == Some("save") {
                match d.poll().unwrap()? {
                    ai_game_presentation::frame::Delivery::Persistence(r) => Ok(Some(r)),
                    _ => unreachable!("selected delivery"),
                }
            } else {
                Ok(None)
            };
        }
        if self.pending != Some(Pending::Save) {
            return Ok(None);
        }
        self.poll_reply()?
            .map(|reply| match reply.reply {
                Reply::Save(receipt) => Ok(receipt),
                _ => Err("NATIVE_WORKER_RECEIPT_KIND".into()),
            })
            .transpose()
    }
    fn poll_reply(&mut self) -> Result<Option<ChargedReply>, String> {
        match self
            .receipts
            .as_ref()
            .ok_or("NATIVE_WORKER_CLOSED")?
            .try_recv()
        {
            Ok(result) => {
                self.pending = None;
                result.map(Some)
            }
            Err(TryRecvError::Empty) => Ok(None),
            Err(TryRecvError::Disconnected) => {
                self.pending = None;
                Err("NATIVE_WORKER_EXIT".into())
            }
        }
    }
    /// Signals cancellation without waiting for guest execution or thread exit.
    /// Dropping the sender also wakes a worker waiting for its next input frame.
    pub fn request_cancel(&mut self) {
        if let Some(d) = &self.dispatch {
            d.control().cancel();
        }
        self.cancellation.cancel();
        self.commands.take();
    }
    pub fn is_finished(&self) -> bool {
        if let Some(d) = &self.dispatch {
            return d.is_finished();
        }
        self.thread
            .as_ref()
            .is_none_or(|thread| thread.is_finished())
    }
    pub fn close(&mut self) -> Result<(), String> {
        if let Some(d) = &mut self.dispatch {
            return d.close();
        }
        self.request_cancel();
        self.receipts.take();
        self.initial = None;
        self.initial_controller = None;
        self.pending = None;
        self.thread.take().map_or(Ok(()), |thread| {
            thread.join().map_err(|_| "NATIVE_WORKER_PANIC".into())
        })
    }
}
impl Drop for SimulationRunner {
    fn drop(&mut self) {
        if self.owns_cancellation {
            let _ = self.close();
        }
    }
}

#[cfg(test)]
#[path = "../native_player_worker_save_test.rs"]
mod save_tests;
