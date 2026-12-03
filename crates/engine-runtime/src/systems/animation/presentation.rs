//! Trusted host sampling of committed scalar state; no authoritative mutation.
use super::*;
use ai_game_core::execution::{AnimationLocalPose, AnimationPoseRequest, AnimationPoseSelection, AnimationPoseSnapshot};

pub(crate) fn committed_value<'a, V: ComponentValidator>(
    world: &'a ResidentComponents<V>,
    key: &ComponentKey,
    kind: &str,
) -> Result<&'a Value, ExecutionError> {
    let component = world
        .inspect_committed_component(key)
        .map_err(execution)?
        .filter(|c| c.enabled && c.component_type == Some(kind))
        .ok_or_else(|| {
            failure(
                "SDK_ANIMATION_POSE_INVALID",
                "Missing/disabled/foreign committed component",
            )
        })?;
    Ok(component.value)
}

impl<V: ComponentValidator + 'static> NativeExecution<V> {
    /// Resolve a bounded semantic actor selection against committed world caches.
    /// No predicted matrices, world traversal or additional gameplay execution.
    pub fn committed_animation_pose_requests(
        &self,
        selections: &[AnimationPoseSelection],
    ) -> Result<Vec<AnimationPoseRequest>, ExecutionError> {
        if self.failed { return Err(failure("SDK_SESSION_FAILED", "Failed execution cannot present new poses")); }
        if self.cancellation.is_cancelled() { return Err(failure("SDK_EXECUTION_CANCELLED", "execution cancelled before pose presentation")); }
        if selections.is_empty() || selections.len() > 32 { return Err(failure("SDK_ANIMATION_POSE_INVALID", "Actor selection budget")); }
        let driver = self.systems.animation.as_ref().ok_or_else(|| failure("SDK_ANIMATION_POSE_UNAVAILABLE", "No animation source"))?.borrow();
        let roots = driver.roots.as_ref().ok_or_else(|| failure("SDK_ANIMATION_POSE_UNAVAILABLE", "No admitted controller pose source"))?;
        let controllers = driver.controllers.as_ref().ok_or_else(|| failure("SDK_ANIMATION_POSE_UNAVAILABLE", "No admitted controller state"))?;
        let mut ids = BTreeSet::new();
        let mut objects = Vec::with_capacity(selections.len());
        for selection in selections {
            if !ids.insert(&selection.instance) || selection.source_hash != roots.program.source_hash() || !controllers.bindings.contains_key(&selection.instance) {
                return Err(failure("SDK_ANIMATION_POSE_INVALID", "Duplicate/unknown actor or stale pose source"));
            }
            let binding = driver.bindings.get(&selection.instance).ok_or_else(|| failure("SDK_ANIMATION_POSE_INVALID", "Missing installed actor clock binding"))?;
            objects.push(binding.key.object.clone());
        }
        let world = self.world.borrow();
        let observed = world.observe_objects(&objects).map_err(execution)?;
        selections.iter().zip(observed.objects).map(|(selection, object)| {
            let m = object.presentation.and_then(|p| p.matrix3d).ok_or_else(|| failure("SDK_ANIMATION_POSE_INVALID", "Committed actor world unavailable"))?;
            Ok(AnimationPoseRequest {
                instance: selection.instance.clone(), source_hash: selection.source_hash.clone(),
                actor_world: [m[0],m[1],m[2],0.,m[3],m[4],m[5],0.,m[6],m[7],m[8],0.,m[9],m[10],m[11],1.],
            })
        }).collect()
    }

    /// Sample one detached pose per semantic actor from the cold admitted source.
    /// # Errors
    /// Rejects failed/unavailable sessions, stale resources and invalid batches.
    pub fn capture_animation_poses(
        &self,
        requests: &[AnimationPoseRequest],
    ) -> Result<CapturedAnimationPoses, ExecutionError> {
        if self.failed {
            return Err(failure(
                "SDK_SESSION_FAILED",
                "Failed execution cannot present new poses",
            ));
        }
        if self.cancellation.is_cancelled() {
            return Err(failure(
                "SDK_EXECUTION_CANCELLED",
                "execution cancelled before pose presentation",
            ));
        }
        let driver = self.systems
            .animation
            .as_ref()
            .ok_or_else(|| failure("SDK_ANIMATION_POSE_UNAVAILABLE", "No animation source"))?
            .borrow();
        let roots = driver.roots.as_ref().ok_or_else(|| {
            failure(
                "SDK_ANIMATION_POSE_UNAVAILABLE",
                "No admitted controller pose source",
            )
        })?;
        let controllers = driver.controllers.as_ref().ok_or_else(|| {
            failure(
                "SDK_ANIMATION_POSE_UNAVAILABLE",
                "No admitted controller state",
            )
        })?;
        if requests.len() > 32 {
            return Err(failure("SDK_ANIMATION_POSE_INVALID", "Actor batch budget"));
        }
        let world = self.world.borrow();
        let mut ids = BTreeSet::new();
        let gameplay_tick=self.state.borrow().gameplay_tick(world.tick());
        let mut output = Vec::with_capacity(requests.len());
        for request in requests {
            if !ids.insert(&request.instance) || request.source_hash != roots.program.source_hash()
            {
                return Err(failure(
                    "SDK_ANIMATION_POSE_INVALID",
                    "Duplicate actor or stale pose source",
                ));
            }
            let binding = controllers
                .bindings
                .get(&request.instance)
                .ok_or_else(|| failure("SDK_ANIMATION_POSE_INVALID", "Unknown controller actor"))?;
            let value = committed_value(&world, &binding.key, "animation:controller")?;
            let frame = controllers.root_frame_value(value)?;
            if frame.time.tick != gameplay_tick || frame.time.instance_id != request.instance {
                return Err(failure(
                    "SDK_ANIMATION_POSE_INVALID",
                    "Controller actor/committedTick mismatch",
                ));
            }
            let layer = driver
                .actions
                .as_ref()
                .map(|actions| {
                    actions.committed_layer(&request.instance, &world, frame.time.position_tick,gameplay_tick)
                })
                .transpose()?
                .flatten();
            let deformation = driver.deformations.as_ref().map(|d|d.committed(&request.instance, &world)).transpose()?;
            output.push(CapturedActor { instance:request.instance.clone(), source_hash:request.source_hash.clone(),
                actor_world:request.actor_world, streams:frame.streams, effective_delta:frame.effective_delta, layer, deformation });
        }
        Ok(CapturedAnimationPoses { revision:self.revision().into(), tick:world.tick(), actors:output,
            program:roots.program.clone(), constraints:driver.deformations.as_ref().map(|d|d.constraints.clone()) })
    }
    pub fn prepare_animation_poses(&self, requests:&[AnimationPoseRequest])->Result<Vec<AnimationPoseSnapshot>,ExecutionError>{
        self.capture_animation_poses(requests)?.sample()
    }
}

use ai_game_animation::{controller_pose::{PoseProgram,LayerTime}, controller_constraints::{ConstraintProgram,IkTarget}, motion_controller::PoseStreams};
use ai_game_core::execution::AnimationDeformation;
use std::sync::Arc;
/// Opaque committed input. No world, VM or driver reference survives capture.
pub struct CapturedAnimationPoses {
    revision:String, tick:u64, actors:Vec<CapturedActor>,
    program:Arc<PoseProgram>, constraints:Option<Arc<ConstraintProgram>>,
}
struct CapturedActor {
    instance:String, source_hash:String, actor_world:[f64;16], streams:PoseStreams,
    effective_delta:f64, layer:Option<LayerTime>, deformation:Option<(IkTarget,AnimationDeformation)>,
}
#[derive(Clone,Copy)]
pub enum PosePreparationPhase { Sampling, Packing }
impl CapturedAnimationPoses {
    pub fn version(&self)->&'static str { "native-captured-animation-input/1" }
    pub fn revision(&self)->&str { &self.revision }
    pub fn tick(&self)->u64 { self.tick }
    pub fn len(&self)->usize { self.actors.len() }
    /// Owned input only; pinned admitted resources retain their existing cold budgets.
    pub fn retained_bytes(&self)->usize {
        std::mem::size_of::<Self>()+self.revision.capacity()+self.actors.capacity()*std::mem::size_of::<CapturedActor>()+
        self.actors.iter().map(|a|a.instance.capacity()+a.source_hash.capacity()+a.streams.target_clip.capacity()+
            a.streams.origin.as_ref().map_or(0,|v|v.0.capacity())+
            a.deformation.as_ref().map_or(0,|(_,d)|d.constraint_hash.capacity()+d.morph_hash.capacity()+d.morph_base_hash.capacity()+
                d.morph_weights.keys().map(|k|k.capacity()+std::mem::size_of::<String>()+8+128).sum::<usize>())).sum::<usize>()
    }
    pub fn sample(&self)->Result<Vec<AnimationPoseSnapshot>,ExecutionError>{ self.sample_profiled(|_|{}) }
    /// Caller-owned optional diagnostic checkpoints, never an authoritative clock.
    pub fn sample_profiled(&self, mut checkpoint:impl FnMut(PosePreparationPhase))->Result<Vec<AnimationPoseSnapshot>,ExecutionError>{
        let mut output=Vec::with_capacity(self.actors.len());
        for request in &self.actors {
            let deformation=request.deformation.as_ref().map(|(_,d)|d.clone());
            let pose=if let Some((target,_))=&request.deformation {
                self.program.sample_constrained(&request.streams,request.effective_delta,request.layer,&request.actor_world,
                    self.constraints.as_deref().ok_or_else(||failure("SDK_ANIMATION_POSE_INVALID","Missing captured constraints"))?,*target)
            }else{self.program.sample(&request.streams,request.effective_delta,request.layer,&request.actor_world)};
            let pose = pose.map_err(|e| failure("SDK_ANIMATION_POSE_INVALID", e))?;
            checkpoint(PosePreparationPhase::Sampling);
            output.push(AnimationPoseSnapshot {
                version: if deformation.is_some() {
                    "native-animation-pose-snapshot/2"
                } else {
                    "native-animation-pose-snapshot/1"
                }
                .into(),
                instance: request.instance.clone(),
                source_hash: request.source_hash.clone(),
                committed_tick: self.tick,
                poses: pose
                    .poses
                    .into_iter()
                    .map(|(id, p)| {
                        (
                            id,
                            AnimationLocalPose {
                                translation: p.translation,
                                rotation: p.rotation,
                                scale: p.scale,
                            },
                        )
                    })
                    .collect(),
                bone_worlds: pose
                    .bone_worlds
                    .into_iter()
                    .map(|(id, m)| (id, m.to_cols_array()))
                    .collect(),
                node_worlds: pose
                    .node_worlds
                    .into_iter()
                    .map(|(id, m)| (id, m.to_cols_array()))
                    .collect(),
                socket_id: pose.socket_id,
                socket_world: pose.socket_world,
                deformation,
            });
            checkpoint(PosePreparationPhase::Packing);
        }
        Ok(output)
    }
}
