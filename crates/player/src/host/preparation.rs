//! One bounded preparation owner. Slots and byte reservations remain in the
//! reliable queue, including while their detached values are outside its lock.
use super::*;

pub(super) struct PresentationPreparer;
impl PresentationPreparer {
    pub(super) fn start(control: Control) -> Result<JoinHandle<()>, String> {
        let frame_limit = budget::frame_limit();
        std::thread::Builder::new()
            .name("presentation-prepare".into())
            .spawn(move || {
                let _scope = budget::enter_frame_limit(frame_limit);
                run(control)
            })
            .map_err(|e| e.to_string())
    }
}
fn run(control: Control) {
    let _timeline = crate::render_timeline::Owner::new("preparation");
    let mut display_owner = crate::projection::prepare::Owner::default();
    loop {
        enum Work {
            Frame(u64, Result<Delivery, String>, bool, u64, usize),
            History(HistoryCapture, bool),
        }
        let work = {
            let mut s = control.0.state.lock().expect("presentation queue");
            loop {
                let failed = s.delivery_failed;
                let frontier = s.history_request.as_ref().map(|r| r.frontier);
                if let Some(slot) = s.deliveries.iter_mut().find(|slot| {
                    !slot.ready
                        && slot.value.is_some()
                        && frontier.is_none_or(|key| slot.key <= key)
                }) {
                    break Work::Frame(
                        slot.key,
                        slot.value.take().expect("unprepared slot"),
                        failed,
                        slot.applied_inputs,
                        slot.source_bytes,
                    );
                }
                if let Some(request) = s.history_request.take() {
                    break Work::History(request, failed || s.cancelled || s.ended);
                }
                if s.ended {
                    return;
                }
                s = control.0.wake.wait(s).expect("presentation wake");
            }
        };
        let (key, value, failed, applied_inputs, source_bytes) = match work {
            Work::Frame(key, value, failed, inputs, bytes) => (key, value, failed, inputs, bytes),
            Work::History(request, failed) => {
                let result = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
                    if failed {
                        return Err("NATIVE_SAVE_CANCELLED".into());
                    }
                    display_owner.capture_detached_history(crate::projection::Version { session: &request.origin.session, revision: &request.origin.revision, tick: request.origin.tick })
                }))
                .unwrap_or_else(|_| Err("NATIVE_SAVE_VISUAL_CAPTURE_PANIC".into()));
                let mut s = control
                    .0
                    .state
                    .lock()
                    .expect("presentation capture completion");
                // A cancelled or timed-out save cannot publish into a later one.
                if s.history_pending == Some(request.serial) {
                    s.history_result = Some((request.serial, result));
                    control.changed(&mut s);
                }
                continue;
            }
        };
        let observed_tick = match &value {
            Ok(Delivery::Frame(frame)) => Some(frame.identity.tick),
            _ => None,
        };
        if let Some(tick) = observed_tick {
            crate::render_timeline::tick(tick);
            crate::render_timeline::point("preparation.start", tick);
        }
        let started = Instant::now();
        let mut prepared_charge = None;
        let display_counts = match &value {
            Ok(Delivery::Frame(f)) => f
                .shared_snapshot
                .as_ref()
                .and_then(|p| p.display.as_ref())
                .map(|j| (j.inputs.len() as u64, u64::from(j.seed.is_some()))),
            _ => None,
        };
        // A simulation error is already a reliable result. In particular,
        // cancellation must not become a new presentation-corruption failure.
        let has_delivery = value.is_ok();
        let mut cancelled_refresh = false;
        let mut result = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            #[cfg(test)]
            if let Some(probe) = &mut *control.0.preparation_probe.lock().unwrap() {
                probe();
            }
            let mut delivery = value?;
            if failed
                && matches!(
                    &delivery,
                    Delivery::Frame(_) | Delivery::ProjectionRefresh(_)
                )
            {
                return Err("NATIVE_DELIVERY_REOPEN_REQUIRED".to_owned());
            }
            if let Delivery::ProjectionRefresh(refresh) = &mut delivery {
                let blocked = {
                    let state = control.0.state.lock().expect("refresh admission");
                    if state.delivery_failed || state.failed {
                        Some(("NATIVE_DELIVERY_REOPEN_REQUIRED", false))
                    } else if state.cancelled || state.ended {
                        Some(("SDK_EXECUTION_CANCELLED", true))
                    } else {
                        None
                    }
                };
                let completed = if let Some((code, cancelled)) = blocked {
                    cancelled_refresh = cancelled;
                    Err(code.to_owned())
                } else if refresh.pending_scene.is_some() {
                    display_owner.complete_refresh(refresh, budget::frame_limit())
                } else {
                    budget::refresh_bytes(refresh, budget::frame_limit())
                };
                match completed {
                    Ok(bytes) => prepared_charge = Some(bytes),
                    Err(error) => {
                        return Err(budget::rejected(
                            &refresh.identity,
                            "refresh",
                            &error,
                            0,
                            false,
                            None,
                            vec![],
                        ));
                    }
                }
            }
            let visual = control.visual();
            let mut actual_source_bytes = source_bytes;
            if let Delivery::Frame(frame) = &mut delivery {
                let completed_bytes = frame.materialize_in(Some(&mut display_owner))?;
                if visual.is_none() {
                    frame.materialize()?;
                }
                if let Some(bytes) = completed_bytes {
                    let bytes = if visual.is_none() {
                        budget::frame_bytes(frame, budget::frame_limit())?
                    } else {
                        bytes
                    };
                    // Materialization already admitted this exact completed frame.
                    // Nothing mutates it before publish_reserved consumes the charge.
                    actual_source_bytes = source_bytes
                        .checked_sub(budget::frame_limit())
                        .ok_or("NATIVE_DISPLAY_PREPARATION_RESERVATION")?
                        .checked_add(bytes)
                        .ok_or("NATIVE_DISPLAY_PREPARATION_RESERVATION")?;
                }
            }
            let _phase = crate::render_timeline::scope("preparation.publish");
            if let Some(visual) = visual {
                match &mut delivery {
                    Delivery::Frame(frame) => {
                        prepared_charge = Some(visual.publish_reserved(
                            frame,
                            applied_inputs,
                            actual_source_bytes,
                        )?);
                    }
                    Delivery::Persistence(receipt) => {
                        visual.control(&receipt.identity, receipt.snapshot.is_some())?
                    }
                    Delivery::ProjectionRefresh(_) => visual.hold(),
                    Delivery::Cancelled { .. } => visual.close(),
                }
            }
            Ok(delivery)
        }))
        .unwrap_or_else(|_| Err("NATIVE_PREPARATION_PANIC".into()));
        let elapsed = started.elapsed();
        if let Some(tick) = observed_tick {
            crate::render_timeline::point("preparation.end", tick);
        }
        let failure;
        {
            let mut s = control.0.state.lock().expect("presentation queue");
            if let Ok(Delivery::ProjectionRefresh(refresh)) = &result {
                let error = if s.delivery_failed || s.failed {
                    Some("NATIVE_DELIVERY_REOPEN_REQUIRED")
                } else if s.cancelled || s.ended {
                    cancelled_refresh = true;
                    Some("SDK_EXECUTION_CANCELLED")
                } else if s
                    .refresh
                    .as_ref()
                    .is_none_or(|r| r.request != refresh.request)
                {
                    Some("NATIVE_REFRESH_RESPONSE_IDENTITY")
                } else {
                    None
                };
                if let Some(error) = error {
                    result = Err(budget::rejected(
                        &refresh.identity,
                        "refresh",
                        error,
                        0,
                        false,
                        None,
                        vec![],
                    ));
                } else {
                    s.refresh.as_mut().unwrap().stage = RefreshStage::Ready;
                }
            }
            // Cancelling a query has no committed output to corrupt. Earlier
            // admitted reliable frames must still drain before terminal cancel.
            let admitted = result.is_ok();
            failure = has_delivery && result.is_err() && !cancelled_refresh;
            let slot = s
                .deliveries
                .iter_mut()
                .find(|slot| slot.key == key)
                .expect("charged preparation slot");
            assert!(!slot.ready && slot.value.is_none());
            slot.value = Some(result);
            slot.ready = true;
            if admitted
                && !failure
                && let Some(charge) = prepared_charge
            {
                let index = s
                    .deliveries
                    .iter()
                    .position(|slot| slot.key == key)
                    .expect("charged visual slot");
                let previous = s.delivery_charges[index].1;
                assert!(charge <= previous, "visual reservation shrinks only");
                s.delivery_charges[index].1 = charge;
                s.delivery_bytes -= previous - charge;
            }
            s.preparation_count += 1;
            s.preparation_elapsed += elapsed;
            s.preparation_max = s.preparation_max.max(elapsed);
            if !failure && let Some((objects, seeds)) = display_counts {
                s.display_batches += 1;
                s.display_objects += objects;
                s.display_seeds += seeds;
            }
            if failure {
                s.delivery_failed = true;
                s.failed = true;
                s.cancelled = true;
                s.core.fail();
            }
            control.changed(&mut s);
        }
        if let Some(tick) = observed_tick {
            crate::render_timeline::point("preparation.ready", tick);
        }
        if failure {
            if let Some(visual) = control.visual() {
                visual.close();
            }
            control.0.cancellation.cancel();
        }
        control.notify_window();
        if let Some(tick) = observed_tick {
            crate::render_timeline::point("preparation.notified", tick);
        }
    }
}
