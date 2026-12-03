//! Explicit finite controller lifecycle observations; waits never enter ordinary display.
use crate::{
    controller_frame::ControllerFrame, native_controller_presentation::Presentation,
    service::RenderingServer,
};
use serde_json::{Value, json};
use std::{
    path::Path,
    time::{Duration, Instant},
};
fn invalid() -> String {
    "NATIVE_CONTROLLER_PLAYER_LIFECYCLE_INVALID".into()
}

pub fn draw(
    server: &mut RenderingServer,
    snapshot: &Value,
    asset_root: &Path,
    tick: u64,
    capture: Option<&Path>,
) -> Result<Value, String> {
    let cold = server
        .rendering
        .resources
        .controller
        .as_ref()
        .ok_or_else(invalid)?;
    let frame = server.rendering.frame.as_ref();
    let renderer = server.renderer.as_mut().ok_or_else(invalid)?;
    let items = if let Some(frame) = frame {
        crate::native_controller_presentation::items(
            snapshot,
            cold.version(&frame.catalog)?,
            frame,
        )?
    } else {
        crate::visual::snapshot::snapshot_render_items(snapshot)?
    };
    let scene = crate::visual::snapshot::snapshot_scene3d(
        snapshot,
        renderer.graphics.config.width,
        renderer.graphics.config.height,
    )?;
    renderer.clear_color = crate::visual::snapshot::snapshot_3d_clear(snapshot);
    renderer.scene_pipeline.required_mut()?.shadow.settings =
        crate::shadow::ShadowSettings::from_snapshot(snapshot)?;
    renderer.configure_scene_output(Some(snapshot))?;
    if let Some(frame) = frame {
        let version = cold.version(&frame.catalog)?;
        if server
            .rendering
            .presentation
            .as_ref()
            .is_none_or(|p| !p.matches_catalog(&frame.catalog))
        {
            renderer.scene.release_controller_outputs();
            server.rendering.presentation =
                Some(Presentation::new(renderer, version, 256 * 1024 * 1024)?);
        }
        let until = Instant::now() + Duration::from_secs(30);
        loop {
            let presentation = server.rendering.presentation.as_mut().unwrap();
            let drawable = presentation.prepare(
                renderer,
                version,
                frame,
                &items,
                &scene,
                server.rendering.draw_frame,
            )?;
            // A drawable front buffer may still precede the pending pose. Only
            // explicit settled captures wait; ordinary draws remain nonblocking.
            if drawable && (capture.is_none() || !presentation.pending()) {
                break;
            }
            if Instant::now() > until {
                return Err("NATIVE_CONTROLLER_PLAYER_LIFECYCLE_GPU_TIMEOUT".into());
            }
            std::thread::sleep(Duration::from_millis(2));
        }
    } else if let Some(p) = &mut server.rendering.presentation {
        p.detach(renderer);
    }
    let camera = crate::visual::snapshot::snapshot_camera(
        snapshot,
        renderer.graphics.config.width,
        renderer.graphics.config.height,
    );
    if !renderer.render(&items, camera, scene, asset_root, capture)? {
        return Err(invalid());
    }
    server.rendering.draw_frame += 1;
    Ok(
        json!({"tick":tick,"session":snapshot["sessionId"],"scene":snapshot["payload"]["activeSceneId"],"drawables":items.len(),
        "presentation":server.rendering.presentation.as_ref().map(|p|p.report()),"passes":renderer.controller_pass_work}),
    )
}

pub fn arm(server: &mut RenderingServer, snapshot: &Value) -> Result<Option<Instant>, String> {
    let cold = server
        .rendering
        .resources
        .controller
        .as_ref()
        .ok_or_else(invalid)?;
    let frame = server.rendering.frame.as_ref().ok_or_else(invalid)?;
    let renderer = server.renderer.as_mut().ok_or_else(invalid)?;
    let version = cold.version(&frame.catalog)?;
    let items = crate::native_controller_presentation::items(snapshot, version, frame)?;
    let scene = crate::visual::snapshot::snapshot_scene3d(
        snapshot,
        renderer.graphics.config.width,
        renderer.graphics.config.height,
    )?;
    let presentation = server.rendering.presentation.as_mut().ok_or_else(invalid)?;
    presentation.prepare_full_reference(
        renderer,
        version,
        frame,
        &items,
        &scene,
        server.rendering.draw_frame,
    )?;
    if presentation.pending() {
        return presentation.deadline().map(Some).ok_or_else(invalid);
    }

    Ok(None)
}

pub fn retired(server: &mut RenderingServer, deadline: Instant) -> Value {
    let presentation = server.rendering.presentation.as_mut().unwrap();
    let pending = presentation.pending();
    let has_deadline = presentation.deadline().is_some();
    let publications = presentation.work().publications;
    let expiry = presentation.expire_pending(deadline);
    json!({"pending":pending,"hasDeadline":has_deadline,"expiry":expiry,"publications":publications,
        "outputs":server.renderer.as_ref().unwrap().scene.controller_output_keys.len(),"status":if !pending&&!has_deadline&&expiry.is_ok(){"PASS"}else{"FAIL"}})
}

pub fn late_publication(
    server: &mut RenderingServer,
    old_frame: crate::native_controller_palette::Frame,
    observe_gpu: impl FnOnce() -> Result<Value, String>,
    observe_source: impl FnOnce() -> Value,
) -> Result<Vec<Value>, String> {
    let renderer = server.renderer.as_mut().unwrap();
    let frame = server.rendering.frame.as_ref().unwrap();
    let p = server.rendering.presentation.as_mut().unwrap();
    let before = p.report();
    // This diagnostic explicitly waits for a real completion, independently of
    // display pacing. Ordinary publish_ready contains only PollType::Poll.
    renderer
        .graphics
        .device
        .poll(wgpu::PollType::wait_indefinitely())
        .map_err(|e| e.to_string())?;
    let scope = crate::controller_gpu_diagnostics::source_scope(&frame.identity, &frame.catalog);
    renderer.controller_gpu_observation.poll(Some(&scope));
    let gpu = observe_gpu()?;
    if gpu["passes"].as_array().is_none_or(|p| p.len() != 2) {
        return Err(invalid());
    }
    if !p.publish_ready(renderer, frame)? || p.pending() {
        return Err("NATIVE_LATE_PUBLICATION_NOT_PUBLISHED".into());
    }
    let after = p.report();
    if after["materialInstalls"] != before["materialInstalls"]
        || after["bindingReuses"].as_u64() <= before["bindingReuses"].as_u64()
    {
        return Err("NATIVE_LATE_PUBLICATION_REBUILT_COLD_MATERIAL".into());
    }
    if after["work"]["publications"].as_u64()
        != before["work"]["publications"].as_u64().map(|n| n + 1)
        || after["latePublications"] != 1
        || after["outputs"] != 128
        || after["cull"] != before["cull"]
    {
        return Err(invalid());
    }
    for key in [
        "partDeformations",
        "paletteUpdates",
        "weightUpdates",
        "nativePacks",
    ] {
        if before["work"][key] != after["work"][key] {
            return Err("NATIVE_LATE_PUBLICATION_REPEATED_PREPARATION".into());
        }
    }
    let mut cases = vec![
        json!({"id":"completed-candidate-publishes-without-resubmission-or-culling","status":"PASS","before":before,"after":after,"gpuCompute":gpu}),
    ];
    if p.publish_ready(renderer, frame)? || p.report() != after {
        return Err("NATIVE_LATE_PUBLICATION_NOT_IDEMPOTENT".into());
    }
    cases.push(json!({"id":"already-published-poll-is-idempotent","status":"PASS"}));
    let stale = ControllerFrame {
        identity: frame.identity.clone(),
        frame: old_frame,
        catalog: frame.catalog.clone(),
        runtime_work: frame.runtime_work.clone(),
    };
    if p.publish_ready(renderer, &stale).err().as_deref()
        != Some("NATIVE_CONTROLLER_PLAYER_PRESENTATION_INVALID")
    {
        return Err("NATIVE_LATE_PUBLICATION_STALE_TICK_ACCEPTED".into());
    }
    cases.push(json!({"id":"stale-prepared-tick-rejected-before-poll","status":"PASS"}));
    let mut snapshot = observe_source();
    snapshot["sessionId"] = json!("session:other-late-publication");
    snapshot["payload"]["controller"]["observation"]["session"] = snapshot["sessionId"].clone();
    let other = ControllerFrame {
        identity: crate::native_controller_residency::Identity::from_snapshot(
            &snapshot,
            frame.identity.revision(),
            &frame.frame,
        )?,
        frame: frame.frame.clone(),
        catalog: frame.catalog.clone(),
        runtime_work: frame.runtime_work.clone(),
    };
    if p.publish_ready(renderer, &other).err().as_deref()
        != Some("NATIVE_CONTROLLER_PLAYER_PRESENTATION_INVALID")
        || p.report() != after
    {
        return Err("NATIVE_LATE_PUBLICATION_WRONG_WORLD_ACCEPTED".into());
    }
    cases.push(json!({"id":"other-session-rejected-without-mutation","status":"PASS"}));

    Ok(cases)
}

pub fn collect_ready(server: &mut RenderingServer) -> Result<Value, String> {
    let renderer = server.renderer.as_mut().unwrap();
    let frame = server.rendering.frame.as_ref().unwrap();
    let p = server.rendering.presentation.as_mut().unwrap();
    let before = p.report();
    renderer
        .graphics
        .device
        .poll(wgpu::PollType::wait_indefinitely())
        .map_err(|e| e.to_string())?;
    if !p.collect_ready(renderer, frame)? || p.pending() {
        return Err("NATIVE_COMPLETION_DRAIN_MISSED_READY".into());
    }
    let after = p.report();
    if after["completionPublications"] != 1
        || after["cull"] != before["cull"]
        || after["work"]["publications"].as_u64()
            != before["work"]["publications"].as_u64().map(|n| n + 1)
    {
        return Err(invalid());
    }
    for key in [
        "partDeformations",
        "paletteUpdates",
        "weightUpdates",
        "nativePacks",
    ] {
        if before["work"][key] != after["work"][key] {
            return Err("NATIVE_COMPLETION_DRAIN_RESUBMITTED".into());
        }
    }
    if p.collect_ready(renderer, frame)? || p.report() != after {
        return Err("NATIVE_COMPLETION_DRAIN_NOT_IDEMPOTENT".into());
    }
    return Ok(
        json!({"id":"post-submit-collection-keeps-single-submission-and-is-idempotent","status":"PASS","before":before,"after":after}),
    );
}

pub fn detach_ready(server: &mut RenderingServer, deadline: Instant) -> Result<Value, String> {
    let renderer = server.renderer.as_mut().unwrap();
    let frame = server.rendering.frame.as_ref().unwrap();
    let p = server.rendering.presentation.as_mut().unwrap();
    let publications = p.work().publications;
    p.detach(renderer);
    renderer
        .graphics
        .device
        .poll(wgpu::PollType::wait_indefinitely())
        .map_err(|e| e.to_string())?;
    if p.publish_ready(renderer, frame).err().as_deref()
        != Some("NATIVE_CONTROLLER_PLAYER_PRESENTATION_INVALID")
        || p.expire_pending(deadline).is_err()
        || p.work().publications != publications
        || p.has_outputs()
        || !renderer.scene.controller_output_keys.is_empty()
    {
        return Err("NATIVE_LATE_PUBLICATION_RETIRED_CANDIDATE_ACCEPTED".into());
    }
    return Ok(json!({"id":"detach-revokes-demand-and-late-map-publication","status":"PASS"}));
}

pub fn expire_ready(server: &mut RenderingServer, deadline: Instant) -> Result<Value, String> {
    let renderer = server.renderer.as_mut().unwrap();
    let frame = server.rendering.frame.as_ref().unwrap();
    let p = server.rendering.presentation.as_mut().unwrap();
    let publications = p.work().publications;
    if p.expire_pending(deadline).err().as_deref()
        != Some("NATIVE_CONTROLLER_PLAYER_RESIDENCY_TIMEOUT")
        || p.publish_ready(renderer, frame).err().as_deref()
            != Some("NATIVE_CONTROLLER_PLAYER_RESIDENCY_FAILED")
        || p.work().publications != publications
    {
        return Err("NATIVE_LATE_PUBLICATION_EXPIRED_CANDIDATE_ACCEPTED".into());
    }
    return Ok(json!({"id":"expired-candidate-keeps-failed-session","status":"PASS"}));
}
