//! Shared host control service. Runs only on the simulation owner, between Ticks.
//! No window, device, delivery queue or scheduler is owned here.
use crate::execution::ExecutionOwner;
use serde_json::{Value, json};
use std::path::PathBuf;

#[derive(Clone, Copy)]
pub enum Request<'a> {
    Sdk {
        session: &'a str,
        id: &'a str,
    },
    Host {
        id: &'a str,
        slot: &'a str,
        load: bool,
    },
}
pub enum Preparation<R = PathBuf> {
    Complete(Outcome),
    Captured(crate::persistence::jobs::Work<R>),
}

pub fn prepare<C: ai_game_storage::Context>(
    player: &mut ExecutionOwner<C>,
    storage: Option<(&ai_game_storage::Root<C>, &str)>,
    request: Request<'_>,
    failed_tick: bool,
) -> Preparation<C::OwnedRoot> {
    if player.selected_network(){return Preparation::Complete(network_denied(request));}
    use crate::persistence::jobs::{Completion, Job, Origin};
    use ai_game_runtime::native_execution::{
        PersistenceInput, PersistenceOperation, PersistenceOutcome,
    };
    let replacement = match request {
        Request::Host {
            id,
            slot,
            load: true,
        } => Some((id, slot.to_owned(), false, None)),
        Request::Sdk { session, id } if !failed_tick && session == player.session_identity() => {
            player
                .pending_persistence_requests()
                .into_iter()
                .find(|r| r.id == id && r.operation != PersistenceOperation::Save)
                .map(|r| (id, r.slot, true, r.scene))
        }
        _ => None,
    };
    if let Some((id, slot, sdk, scene)) = replacement {
        let origin = Origin {
            session: player.session_identity().into(),
            revision: player.committed_revision().into(),
            id: id.into(),
            slot,
            tick: player.tick(),
            sdk,
        };
        return Preparation::Captured(crate::persistence::jobs::Work::Replacement(
            player.capture_replacement(
                origin,
                storage.map(|(root, _)| root),
                storage.map_or("", |(_, game)| game),
                scene,
            ),
        ));
    }
    let Some((root, game)) = storage else {
        return Preparation::Complete(execute(player, storage, request, failed_tick));
    };
    let (id, slot, sdk) = match request {
        Request::Host {
            id,
            slot,
            load: false,
        } => (id, slot.to_owned(), false),
        Request::Sdk { session, id } if !failed_tick && session == player.session_identity() => {
            let Some(pending) = player
                .pending_persistence_requests()
                .into_iter()
                .find(|r| r.id == id && r.operation == PersistenceOperation::Save)
            else {
                return Preparation::Complete(execute(player, storage, request, failed_tick));
            };
            (id, pending.slot, true)
        }
        _ => return Preparation::Complete(execute(player, storage, request, failed_tick)),
    };
    let origin = Origin {
        session: player.session_identity().into(),
        revision: player.committed_revision().into(),
        id: id.into(),
        slot,
        tick: player.tick(),
        sdk,
    };
    let mut profile = crate::observation::save::Scope::start_role(id, origin.tick, "capture");
    match player.capture_save(sdk.then(|| PersistenceInput {
        id: id.into(),
        outcome: PersistenceOutcome::Saved { tick: origin.tick },
    })) {
        Ok(saved) => {
            profile.captured();
            Preparation::Captured(crate::persistence::jobs::Work::Save(Job {
                origin,
                saved,
                root: root.to_owned(),
                game: game.into(),
            }))
        }
        Err(error) => {
            let receipt = origin.result(Err(error));
            let receipt = player
                .accept_async_save(Completion { origin, receipt }, failed_tick)
                .unwrap_or_else(|error| json!({"requestId":id,"status":"failed","code":error}));
            Preparation::Complete(Outcome {
                receipt,
                replaced: false,
                recovered: false,
            })
        }
    }
}

pub struct Outcome {
    pub receipt: Value,
    pub replaced: bool,
    /// Only an explicit successful host restore can recover a failed Tick.
    pub recovered: bool,
}
fn network_denied(request:Request<'_>)->Outcome {
    let id=match request{Request::Sdk{id,..}|Request::Host{id,..}=>id};
    Outcome{receipt:json!({"requestId":id,"status":"failed","code":"NETWORK_ONLINE_PERSISTENCE"}),replaced:false,recovered:false}
}

pub fn execute<C: ai_game_storage::Context>(
    player: &mut ExecutionOwner<C>,
    storage: Option<(&ai_game_storage::Root<C>, &str)>,
    request: Request<'_>,
    failed_tick: bool,
) -> Outcome {
    if player.selected_network(){return network_denied(request);}
    match request {
        Request::Sdk { session, id } if failed_tick => Outcome {
            receipt: json!({"requestId":id,"originSession":session,"status":"failed","code":"SDK_SESSION_FAILED"}),
            replaced: false,
            recovered: false,
        },
        Request::Sdk { session, id } => {
            // These are shared immutable Rc sources, not cloned scene documents.
            let (program, scene) = player.active_source();
            let old_session = player.session_identity().to_owned();
            let receipt = player.dispatch_persistence(
                storage.map(|(root, _)| root), storage.map_or("", |(_, game)| game),
                session, id, &program, &scene,
            ).unwrap_or_else(|error| json!({"requestId":id,"originSession":session,"status":"failed","code":error}));
            Outcome {
                receipt,
                replaced: player.session_identity() != old_session,
                recovered: false,
            }
        }
        Request::Host { id, slot, load } => {
            let result = storage
                .ok_or_else(|| "NATIVE_SAVE_NOT_CONFIGURED".to_owned())
                .and_then(|(root, game)| {
                    if load {
                        let (program, scene) = player.active_source();
                        player.load_persistent(root, game, slot, id, &program, &scene)
                    } else {
                        player.save_persistent(root, game, slot, id)
                    }
                });
            let receipt = result.unwrap_or_else(|error| {
                let detail: Value = serde_json::from_str(&error).unwrap_or_else(|_| json!({"code":error}));
                json!({"requestId":id,"slot":slot,"status":"failed","code":detail["code"].as_str().unwrap_or("NATIVE_SAVE_FAILED"),"message":error})
            });
            let replaced = load && receipt["status"] == "loaded";
            Outcome {
                receipt,
                replaced,
                recovered: replaced,
            }
        }
    }
}
