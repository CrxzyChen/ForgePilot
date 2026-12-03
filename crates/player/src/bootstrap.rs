//! One ordinary application assembly and lifecycle for standalone Player and Studio control.
use crate::GameHost;
use crate::audio;
use crate::commit_ledger;
use crate::commit_profile;
use crate::complete_frame_profile;
use crate::diagnostics;
use crate::entry::argument_value;
use crate::frame_profile_retirement;
use crate::game_host_profile;
use crate::native_audio_cursor_trace;
use crate::native_audio_stdio;
use crate::native_audio_validation;
use crate::native_game_host;
use crate::native_host_observation;
use crate::execution_host;
use crate::ui_context;
use crate::package;
use crate::package::PlayerPackage;
use crate::player_control_stdio;
use crate::renderer_diagnostics;
use crate::resource_decode_stdio;
use crate::scheduling_probe;
use crate::window_input_probe;
use serde_json::{Value, json};
use std::ffi::OsString;
use std::{
    sync::Arc,
    time::{Duration, Instant},
};
use winit::event_loop::{ControlFlow, EventLoop};

pub(crate) fn native_program(package: &PlayerPackage) -> Result<&Value, String> {
    let native = package
        .runtime
        .native
        .as_ref()
        .ok_or("GAME_SDK_REQUIRED: historical player packages are unsupported")?;
    crate::entry::target_admission::admit(native,ai_game_platform_drivers::mobile::supported())?;
    Ok(native)
}
pub(crate) struct Options {
    pub(crate) window_hold: bool,
    pub(crate) native_probe_close: bool,
    pub(crate) native_probe_cancel: bool,
    pub(crate) native_input_action: Option<String>,
    pub(crate) audio_cursor_requested: bool,
    pub(crate) ordinary_window_trace: bool,
    pub(crate) audio_cursor_trace: native_audio_cursor_trace::Observation,
}
pub(crate) fn assemble(
    app: &mut GameHost,
    event_loop: &EventLoop<scheduling_probe::ProbeEvent>,
    arguments: &[OsString],
    options: Options,
) -> Result<(), String> {
    let Options {
        window_hold,
        native_probe_close,
        native_probe_cancel,
        native_input_action,
        audio_cursor_requested,
        ordinary_window_trace,
        audio_cursor_trace,
    } = options;
    let program = native_program(&app.package)?;
    let proxy = event_loop.create_proxy();
    let wake_proxy = proxy.clone();
    let probe = if window_hold {
        Some(
            Box::new(app.window_input_probe.as_ref().unwrap().clone().hold())
                as Box<
                    dyn FnMut(u64, &ai_game_runtime::native_execution::ExecutionCancellation)
                        + Send,
                >,
        )
    } else {
        arguments
            .iter()
            .any(|argument| argument == "--smoke-scheduling-probe")
            .then(|| {
                Box::new(scheduling_probe::SchedulingProbe::native_hold(
                    proxy,
                    native_probe_close,
                    native_probe_cancel,
                    native_input_action,
                ))
                    as Box<
                        dyn FnMut(u64, &ai_game_runtime::native_execution::ExecutionCancellation)
                            + Send,
                    >
            })
    };
    let persistence = app
        .save_root
        .clone()
        .map(|root| execution_host::SaveConfiguration {
            root,
            game_id: app.package.project.id.clone(),
        });
    let mut worker = execution_host::SimulationRunner::open_with_commit_ledger(
        program.clone(),
        app.package.scene.clone(),
        Some(Box::new(move || {
            let _ = wake_proxy.send_event(scheduling_probe::ProbeEvent::NativeReady(
                crate::render_timeline::Wake::capture(),
            ));
        })),
        probe,
        persistence,
        app.render_output
            .as_mut()
            .expect("render output owned before startup or after retirement")
            .server
            .controller(),
        app.native_debug_controls,
        player_control_stdio::uploads_selected(arguments),
        player_control_stdio::mesh_uploads_selected(arguments),
        app.commit_ledger.clone(),
    )?;
    app.view.replace_snapshot(worker.take_initial().map(Into::into));
    app.render_input.controller = worker.take_initial_controller().map(std::sync::Arc::new);
    app.render_output
        .as_mut()
        .unwrap()
        .server
        .install_frame(app.render_input.controller.clone());
    app.view.ui = ui_context::UiContext::open::<crate::ui_files::UiFiles>(
        &worker
            .take_initial_ui()
            .ok_or("NATIVE_UI_INITIAL_MISSING")?,
        &app.asset_root,
        crate::ui_configuration::observe_from_environment()?,
    )?;
    let audio_proxy = event_loop.create_proxy();
    let initial_audio = worker.take_initial_audio();
    native_audio_cursor_trace::allowed(
        audio_cursor_requested,
        ordinary_window_trace,
        initial_audio
            .as_ref()
            .is_some_and(|packet| packet["version"] == "native-audio-presentation/2"),
    )?;
    app.audio.device = if ai_game_platform_drivers::mobile::supported() && initial_audio.is_none() {None} else {Some(audio::service::AudioService::new_selected(
        app.asset_root.clone(),
        app.package
            .audio_buses
            .iter()
            .map(|b| {
                (
                    b.id.clone(),
                    if b.muted { 0. } else { b.volume.clamp(0., 1.) },
                )
            })
            .collect(),
        std::sync::Arc::new(move || {
            let _ = audio_proxy.send_event(scheduling_probe::ProbeEvent::NativeReady(
                crate::render_timeline::Wake::capture(),
            ));
        }),
        initial_audio.as_ref(),
        audio_cursor_trace.clone(),
    )?)};
    if let Some(audio) = initial_audio {
        let resources = app.view.snapshot
            .as_ref()
            .map(ai_game_presentation::snapshot::Snapshot::header)
            .and_then(|s| s["payload"]["resources"].as_array())
            .cloned()
            .unwrap_or_default();
        app.accept_native_audio(audio, Some(resources));
    }
    app.native_worker = Some(worker);
    app.application.schedule
        .restored(Instant::now(), &mut app.last_tick);
    Ok(())
}
pub(crate) fn run(
    arguments: Vec<std::ffi::OsString>,
    diagnostics: Option<resource_decode_stdio::Reader>,
    control: Option<player_control_stdio::Completion>,
) -> Result<(), String> {
    let window_count=crate::window_router::count(&arguments)?;
    let quality = ai_game_rendering::quality::Tier::from_args(&arguments)?;
    let native_game_owner = native_game_host::selected(&arguments)?;
    let host_observation =
        native_host_observation::selected(&arguments, native_game_owner.as_deref())?;
    if diagnostics::commands::selected(&arguments) {
        return diagnostics::commands::run(&arguments, quality);
    }
    let path = package::package_path(argument_value(&arguments, "--package").as_deref())?;
    let package = package::load_package(&path)?;
    let _presentation_scope = package.runtime.enter_presentation_budget();
    native_program(&package)?;
    let rendering_features=package.runtime.native.as_ref().map(ai_game_application::source::rendering_features::admit).transpose()?.flatten();
    if let Some(program) = package.runtime.native.as_ref().filter(|n| {
        matches!(
            n["version"].as_str(),
            Some("native-player/15" | "native-player/16")
        )
    }) {
        // Cold source closure verification precedes the native window/device.
        // No inactive-scene guest code executes during this resource check.
        native_audio_validation::validate(program, path.parent().ok_or("NATIVE_AUDIO_ROOT")?)?;
    }
    let event_loop = crate::entry::event_loop()?;
    event_loop.set_control_flow(ControlFlow::Poll);
    let asset_root = path
        .parent()
        .ok_or_else(|| "player package has no asset root".to_owned())?
        .to_path_buf();
    let mut event_profile = game_host_profile::Profile::selected()?;
    let mut app = GameHost::new(package, asset_root);
    #[cfg(target_os = "android")]
    app.native_display_schedule.set_pacing(crate::native_display_schedule::Pacing::environment()?);
    app.audio_input.authorize(audio::input_session::selected(&arguments)?);
    app.media.configure(&arguments)?;
    app.render_output.as_mut().expect("output before startup").server.select_features(rendering_features)?;
    app.render_output
        .as_mut()
        .expect("output before startup")
        .server
        .settings
        .resource_budget = app
        .package
        .runtime
        .resource_budget
        .clone()
        .unwrap_or_default();
    app.render_output
        .as_mut()
        .expect("output before startup")
        .server
        .settings
        .quality = quality;
    app.render_proxy = Some(event_loop.create_proxy());
    if let Some(owner) = native_game_owner {
        if app.package.runtime.native.is_none() {
            return Err("NATIVE_GAME_HOST_NATIVE_REQUIRED".into());
        }
        if let Some(root) = native_game_host::save_root(&arguments)? {
            app.save_root = Some(root);
        }
        let mut endpoint=native_game_host::Endpoint::new(owner,quality);
        #[cfg(any(target_os="android",target_os="ios"))]
        endpoint.bind_private()?;
        endpoint.bind_windows(event_loop.create_proxy());app.native_game_host=Some(endpoint);
        app.native_game_host_proxy = Some(event_loop.create_proxy());
    }
    if arguments
        .iter()
        .any(|a| a == "--controller-full-deformation-reference")
    {
        if !app.package.runtime.native.as_ref().is_some_and(|n| {
            matches!(
                n["version"].as_str(),
                Some(
                    "native-player/13"
                        | "native-player/14"
                        | "native-player/15"
                        | "native-player/16"
                )
            )
        }) || !argument_value(&arguments, "--smoke")
            .and_then(|v| v.to_str().and_then(|s| s.parse::<u32>().ok()))
            .is_some_and(|v| (1..=16).contains(&v))
            || !argument_value(&arguments, "--smoke-tick")
                .and_then(|v| v.to_str().and_then(|s| s.parse::<u32>().ok()))
                .is_some_and(|v| (1..=600).contains(&v))
        {
            return Err("NATIVE_CONTROLLER_PLAYER_CULL_REFERENCE_BOUNDED_WINDOW_REQUIRED".into());
        }
        app.render_output
            .as_mut()
            .expect("render output owned before startup or after retirement")
            .server
            .set_full_reference(true);
    }
    if app.package.runtime.native.as_ref().is_some_and(|n| {
        matches!(
            n["version"].as_str(),
            Some("native-player/13" | "native-player/14" | "native-player/15" | "native-player/16")
        )
    }) {
        app.render_output
            .as_mut()
            .expect("render output owned before startup or after retirement")
            .server
            .install_controller(
                ai_game_application::source::verify_controller_resources(
                    &app.asset_root,
                    app.package
                        .runtime
                        .native
                        .as_ref()
                        .ok_or("NATIVE_CONTROLLER_PLAYER_SELECTION_REQUIRED")?,
                    || {
                        ai_game_application::source::scenes::admit(
                            app.package
                                .runtime
                                .native
                                .as_ref()
                                .ok_or("NATIVE_CONTROLLER_PLAYER_SELECTION_REQUIRED")?,
                            &app.package.scene,
                        )
                        .map(|(active, _)| active)
                    },
                    app.package.runtime.resource_limits(),
                )?
                .map(Arc::new),
            );
    }
    let native_input_action = if let Some(index) = arguments
        .iter()
        .position(|argument| argument == "--smoke-scheduling-inputs")
    {
        let action = arguments
            .get(index + 1)
            .and_then(|value| value.to_str())
            .ok_or("--smoke-scheduling-inputs requires an action")?;
        if !arguments
            .iter()
            .any(|argument| argument == "--smoke-scheduling-probe")
            || arguments.iter().any(|argument| {
                argument == "--smoke-scheduling-close" || argument == "--smoke-scheduling-cancel"
            })
            || !app
                .package
                .runtime
                .native
                .as_ref()
                .is_some_and(|program| program["program"]["input_actions"][action] == "number")
        {
            return Err("--smoke-scheduling-inputs requires a declared native numeric action and probe without close/cancel".into());
        }
        Some(action.to_owned())
    } else {
        None
    };
    app.native_probe_inputs = native_input_action.is_some();
    let native_probe_close = arguments
        .iter()
        .any(|argument| argument == "--smoke-scheduling-close");
    let native_probe_cancel = arguments
        .iter()
        .any(|argument| argument == "--smoke-scheduling-cancel");
    if native_probe_cancel
        && (native_probe_close
            || app.package.runtime.native.is_none()
            || !arguments
                .iter()
                .any(|argument| argument == "--smoke-scheduling-probe"))
    {
        return Err(
            "--smoke-scheduling-cancel requires native --smoke-scheduling-probe without close"
                .to_owned(),
        );
    }
    if native_probe_close
        && (app.package.runtime.native.is_none()
            || !arguments
                .iter()
                .any(|argument| argument == "--smoke-scheduling-probe"))
    {
        return Err("--smoke-scheduling-close requires native --smoke-scheduling-probe".to_owned());
    }
    app.native_debug_controls = arguments
        .iter()
        .any(|argument| argument == "--native-debug-controls");
    let window_probe = arguments
        .iter()
        .any(|argument| argument == "--native-window-input-probe");
    let ordinary_window_trace = arguments
        .iter()
        .any(|argument| argument == "--native-window-input-trace");
    app.commit_profile_limit =
        commit_profile::selected(&arguments, app.package.runtime.native.is_some())?;
    if app.commit_profile_limit.is_some() {
        app.commit_ledger = Some(commit_ledger::Shared::new());
    }
    let audio_cursor_requested = arguments
        .iter()
        .any(|argument| argument == "--native-audio-cursor-trace");
    native_audio_cursor_trace::allowed(audio_cursor_requested, ordinary_window_trace, true)?;
    let audio_cursor_trace = audio_cursor_requested.then(native_audio_cursor_trace::Recorder::new);
    let window_hold = arguments
        .iter()
        .any(|argument| argument == "--native-window-input-hold");
    if ordinary_window_trace {
        window_input_probe::ordinary_trace_allowed(
            app.package.runtime.native.is_some(),
            arguments.iter().any(|a| a == "--smoke-scheduling-probe"),
            window_probe || app.native_debug_controls,
            window_hold,
        )?;
    }
    if window_hold && !window_probe {
        return Err("--native-window-input-hold requires --native-window-input-probe".into());
    }
    if window_probe || ordinary_window_trace {
        if (window_probe && !app.native_debug_controls)
            || app.package.runtime.native.is_none()
            || arguments
                .iter()
                .any(|argument| argument == "--smoke-scheduling-probe")
        {
            return Err("--native-window-input-probe requires native debug controls without synthetic scheduling probe".into());
        }
        let probe = window_input_probe::WindowInputProbe::new();
        probe.emit("configured", 0, json!({"paused":window_probe,"hold":window_hold,
            "inputClock":"window-reception-not-injection","presentationClock":"submission-not-visibility"}));
        if window_probe {
            app.application.schedule.pause(Instant::now());
        }
        app.window_input_probe = Some(probe);
    }
    if app.native_debug_controls
        || arguments
            .iter()
            .any(|argument| argument == "--smoke-scheduling-probe")
    {
        app.interaction.audit.enable_capture();
    }
    if app.native_debug_controls && app.package.runtime.native.is_none() {
        return Err("--native-debug-controls requires native runtime".to_owned());
    }
    if let Some(index) = arguments.iter().position(|argument| argument == "--smoke") {
        app.smoke_frames = Some(
            arguments
                .get(index + 1)
                .and_then(|value| value.to_str()?.parse::<u32>().ok())
                .filter(|value| (1..=120).contains(value))
                .ok_or_else(|| "--smoke requires a frame count from 1 to 120".to_owned())?,
        );
    }
    if let Some(index) = arguments
        .iter()
        .position(|argument| argument == "--profile-frames")
    {
        if !ordinary_window_trace || app.smoke_frames.is_some() {
            return Err("--profile-frames requires ordinary native window trace and cannot combine with --smoke".into());
        }
        app.smoke_frames = Some(complete_frame_profile::selected_limit(
            arguments.get(index + 1).map(|value| value.as_os_str()),
        )?);
        app.gpu_profile_limit = app.smoke_frames;
        app.commit_ledger = Some(commit_ledger::Shared::new());
        app.render_output
            .as_mut()
            .expect("render output owned before startup or after retirement")
            .complete_frame_profile = Some(complete_frame_profile::Profile::new(
            app.smoke_frames.unwrap(),
        ));
    }
    if let Some(configuration) = host_observation {
        let frames = configuration.frames;
        app.native_host_observation =
            Some(native_host_observation::Observation::open(configuration)?);
        app.interaction.audit.enable_capture();
        // Observation bounds retained samples, not the running session. Enabling
        // smoke_frames here would park rendering at the final capture boundary
        // and later time out while authoritative simulation continues.
        app.gpu_profile_limit = Some(frames);
        app.commit_ledger = Some(commit_ledger::Shared::new());
        app.render_output
            .as_mut()
            .expect("render output owned before startup or after retirement")
            .complete_frame_profile = Some(complete_frame_profile::Profile::new(frames));
    }
    assemble(
        &mut app,
        &event_loop,
        &arguments,
        Options {
            window_hold,
            native_probe_close,
            native_probe_cancel,
            native_input_action,
            audio_cursor_requested,
            ordinary_window_trace,
            audio_cursor_trace: audio_cursor_trace.clone(),
        },
    )?;

    app.smoke_capture = argument_value(&arguments, "--smoke-capture");
    if let Some(index) = arguments
        .iter()
        .position(|argument| argument == "--smoke-tick")
    {
        if app.smoke_frames.is_none() {
            return Err("--smoke-tick requires bounded --smoke".to_owned());
        }
        app.smoke_tick = Some(
            arguments
                .get(index + 1)
                .and_then(|value| value.to_str()?.parse::<u64>().ok())
                .filter(|value| (1..=3600).contains(value))
                .ok_or_else(|| "--smoke-tick requires a tick from 1 to 3600".to_owned())?,
        );
    }
    if app.smoke_capture.is_some() && app.smoke_frames.is_none() {
        return Err("--smoke-capture requires bounded --smoke".to_owned());
    }
    if arguments
        .iter()
        .any(|argument| argument == "--smoke-scheduling-probe")
    {
        if app.smoke_frames.is_none() || app.smoke_tick.is_some() {
            return Err(
                "--smoke-scheduling-probe requires live bounded --smoke without --smoke-tick"
                    .to_owned(),
            );
        }
        app.scheduling_probe.proxy = Some(event_loop.create_proxy());
    }
    // Process control is opt-in, uses the same audio2 port, and cannot join or
    // perform pipe/device I/O on window dispatch. EOF detaches without closing audio.
    let _audio_control = if arguments.iter().any(|a| a == "--audio-device-stdio") {
        let control = app
            .audio
            .device
            .as_ref()
            .ok_or("NATIVE_AUDIO_DEVICE_UNAVAILABLE")?
            .device_control()?;
        Some(native_audio_stdio::start(control)?)
    } else {
        None
    };
    app.render_output
        .as_mut()
        .expect("render output owned before startup or after retirement")
        .server
        .settings
        .live_gpu_diagnostics = player_control_stdio::gpu_selected(&arguments);
    app.render_output
        .as_mut()
        .expect("render output owned before startup or after retirement")
        .server
        .settings
        .gpu_shadow_diagnostics = player_control_stdio::gpu_shadow_selected(&arguments);
    app.render_output
        .as_mut()
        .expect("render output owned before startup or after retirement")
        .server
        .settings
        .renderer_target_diagnostics = player_control_stdio::renderer_targets_selected(&arguments);
    app.render_output
        .as_mut()
        .expect("render output owned before startup or after retirement")
        .server
        .settings
        .renderer_sprite_diagnostics = player_control_stdio::renderer_sprites_selected(&arguments);
    app.render_output
        .as_mut()
        .expect("render output owned before startup or after retirement")
        .server
        .settings
        .animation_upload_diagnostics =
        player_control_stdio::animation_uploads_selected(&arguments);
    app.render_output
        .as_mut()
        .expect("render output owned before startup or after retirement")
        .server
        .settings
        .controller_material_diagnostics =
        player_control_stdio::controller_materials_selected(&arguments);
    let _diagnostic_control = if let Some(control) = control.clone() {
        let audio = app
            .audio
            .device
            .as_ref()
            .filter(|audio| audio.retains_device_owner())
            .map(|audio| audio.device_control())
            .transpose()?;
        let proxy = event_loop.create_proxy();
        let observer_proxy = event_loop.create_proxy();
        let observer_port = renderer_diagnostics::Port::default();
        let control = control.with_renderer(move || {
            observer_port.request(|request| {
                observer_proxy
                    .send_event(scheduling_probe::ProbeEvent::RendererResources(request))
                    .map_err(|_| ())
            })
        });
        let upload_proxy = event_loop.create_proxy();
        let upload_port = renderer_diagnostics::Port::default();
        let control = control.with_uploads(move || {
            upload_port.request(|request| {
                upload_proxy
                    .send_event(scheduling_probe::ProbeEvent::RendererUploads(request))
                    .map_err(|_| ())
            })
        });
        let static_proxy = event_loop.create_proxy();
        let static_port = renderer_diagnostics::Port::default();
        let control = control.with_static_uploads(move || {
            static_port.request(|request| {
                static_proxy
                    .send_event(scheduling_probe::ProbeEvent::StaticUploads(request))
                    .map_err(|_| ())
            })
        });
        let frame_proxy = event_loop.create_proxy();
        let frame_port = renderer_diagnostics::Port::default();
        let control = control.with_frame_uploads(move || {
            frame_port.request(|request| {
                frame_proxy
                    .send_event(scheduling_probe::ProbeEvent::FrameUploads(request))
                    .map_err(|_| ())
            })
        });
        let controller_upload_proxy = event_loop.create_proxy();
        let controller_upload_port = renderer_diagnostics::Port::default();
        let control = control.with_controller_uploads(move || {
            controller_upload_port.request(|request| {
                controller_upload_proxy
                    .send_event(scheduling_probe::ProbeEvent::ControllerUploads(request))
                    .map_err(|_| ())
            })
        });
        let mesh_proxy = event_loop.create_proxy();
        let mesh_port = renderer_diagnostics::Port::default();
        let control = control.with_mesh_uploads(move || {
            mesh_port.request(|request| {
                mesh_proxy
                    .send_event(scheduling_probe::ProbeEvent::MeshUploads(request))
                    .map_err(|_| ())
            })
        });
        let gpu_proxy = event_loop.create_proxy();
        let gpu_port = renderer_diagnostics::Port::default();
        let control = control.with_gpu(move || {
            gpu_port.request(|request| {
                gpu_proxy
                    .send_event(scheduling_probe::ProbeEvent::RendererGpu(request))
                    .map_err(|_| ())
            })
        });
        let controller_proxy = event_loop.create_proxy();
        let controller_port = renderer_diagnostics::Port::default();
        let control = control.with_controller(move || {
            controller_port.request(|request| {
                controller_proxy
                    .send_event(scheduling_probe::ProbeEvent::ControllerGpu(request))
                    .map_err(|_| ())
            })
        });
        Some(player_control_stdio::start(
            diagnostics.unwrap(),
            audio,
            control,
            move || {
                proxy
                    .send_event(scheduling_probe::ProbeEvent::NativeClose {
                        sent: Instant::now(),
                    })
                    .map_err(|_| ())
            },
        )?)
    } else {
        diagnostics.map(resource_decode_stdio::start).transpose()?
    };
    let replay_text = std::env::var_os("AIGAME_NATIVE_INPUT_REPLAY");
    let replay_text = replay_text
        .as_ref()
        .map(|v| v.to_str().ok_or("NATIVE_INPUT_REPLAY_CONFIGURATION"))
        .transpose()?;
    app.native_input_replay = crate::native_input_replay::Replay::selected(
        replay_text,
        &app.package
            .runtime
            .native
            .as_ref()
            .ok_or("NATIVE_PROGRAM_REQUIRED")?["program"]["input_actions"],
        app.native_host_observation.is_some()
            && !ordinary_window_trace
            && !app.native_debug_controls
            && !app.native_probe_inputs
            && app.scheduling_probe.proxy.is_none(),
    )?;
    event_profile.start_probe(event_loop.create_proxy())?;
    let window_result = {
        let mut windows=crate::window_router::Router::new(&mut app,&event_loop,window_count)?;
        let result=event_loop.run_app(&mut windows).map_err(|error|error.to_string());
        let retired=windows.retire();result.and(retired)
    };
    let _event_report = match event_profile.finish(app.tick) {
        Ok(report) => {
            if let Some(error) = report.as_ref().and_then(game_host_profile::Report::error) {
                app.fatal_error.get_or_insert(error.into());
            }
            report
        }
        Err(error) => {
            app.fatal_error.get_or_insert(error);
            None
        }
    };
    if let Err(error) = window_result {
        let _=app.close_native_window();
        if let Some(trace) = &audio_cursor_trace {
            println!("{}", trace.report(false, Some(&error)));
        }
        return Err(error);
    }
    let frame_profile_retirement = if frame_profile_retirement::selected(
        app.gpu_profile_limit.is_some(),
        app.native_worker.is_some(),
        app.smoke_frames
            .is_some_and(|limit| app.frames_presented >= limit),
        app.fatal_error.is_some()
            || app.application.is_closed()
            || app.application.close_requested_at().is_some()
            || app.application.cancel_requested_at().is_some(),
    ) {
        // The measured presentation window has ended. Quiesce its owner before
        // normal cancellation so an already admitted Tick can commit honestly.
        let started = Instant::now();
        let before_tick = app.tick;
        app.application.schedule.pause(started);
        let result =
            frame_profile_retirement::drain(started + frame_profile_retirement::LIMIT, || {
                app.poll_render_owner()?;
                app.poll_native_commits()?;
                if let Some(error) = app.application.replacement.failure().or(app.audio.failure.as_deref()) {
                    return Err(error.to_owned());
                }
                Ok(app
                    .native_worker
                    .as_ref()
                    .is_some_and(|worker| worker.in_flight()))
            });
        let report = json!({"status":if result.is_ok(){"DRAINED"}else{"FAILED"},
            "beforeTick":before_tick,"afterTick":app.tick,"elapsedMs":started.elapsed().as_secs_f64()*1000.,
            "failure":result.as_ref().err(),"scope":"After final presentation; outside CPU/GPU frame samples. Existing admitted deliveries only, no extra presentation."});
        if let Err(error) = result {
            app.fatal_error.get_or_insert(error);
        }
        Some(report)
    } else {
        None
    };
    let final_dispatch = app.application.schedule.control();
    let retired = (|| {
        let audio = app
            .audio
            .device
            .as_mut()
            .map_or(Ok(()), |audio| audio.join_after_window());
        let owners = app.close_native_window();
        audio.and(owners)
    })();
    if let Some(trace) = &audio_cursor_trace {
        let failure = retired
            .as_ref()
            .err()
            .map(String::as_str)
            .or(app.fatal_error.as_deref())
            .or(app.audio.failure.as_deref());
        println!(
            "{}",
            trace.report(retired.is_ok() && app.audio.device.is_none(), failure)
        );
    }
    retired?;
    let commit_ledger_report = app.commit_ledger.as_ref().map(|ledger| ledger.report());
    let commit_ledger_worker_closed = app.application.is_closed() && app.native_worker.is_none();
    // Observe only after event dispatch has ended, while the renderer still
    // owns its queries. Failure is data, never an early return before teardown.
    let gpu_frame_timings = app.gpu_profile_limit.map(|_| {
        let deadline = (Instant::now() + Duration::from_millis(500)).min(
            app.application.close_requested_at()
                .map(|at| at + Duration::from_millis(1500))
                .unwrap_or_else(|| Instant::now() + Duration::from_millis(500)),
        );
        let report = app
            .render_output
            .as_ref()
            .expect("render output owned before startup or after retirement")
            .server
            .finish_gpu_profile(deadline);
        report
    });
    if app.window_input_probe.is_some() {
        app.report_native_debug("window-closed");
    }
    if let Some(probe) = &app.window_input_probe {
        let mut details = json!({"failure":app.fatal_error,"cancel":app.application.cancel_receipt,
            "close":app.application.close_receipt,"nativeUiRetirement":app.native_ui_retirement,"completeFrameTimings":app.render_output.as_mut().expect("render output owned before startup or after retirement").complete_frame_profile.as_ref().map(|profile|profile.report())});
        details["displaySchedule"] = app.native_display_schedule.report();
        details["renderService"] = json!(app.render_service_report);
        if let Some(features)=app.render_output.as_ref().and_then(|o|o.server.feature_selection()) {details["renderingFeatures"]=features;}
        details["hostDispatchFinal"] = final_dispatch
            .as_ref()
            .map_or(Value::Null, |control| control.report());
        details["nativeMeshParseReuse"] = app
            .render_output
            .as_mut()
            .expect("render output owned before startup or after retirement")
            .server
            .mesh_report();
        details["frameProfileRetirement"] = json!(frame_profile_retirement);
        if let Some(report) = &gpu_frame_timings {
            details["gpuFrameTimings"] = report.clone();
        }
        if let Some(report) = &commit_ledger_report {
            details["commitLedger"] = report.clone();
            details["commitLedgerWorkerClosed"] = json!(commit_ledger_worker_closed);
        }
        probe.emit("window-loop-ended", app.tick, details);
    }
    if let Some(host) = app.native_game_host.take() {
        let mut observation_report=app.native_host_observation.as_ref().map(|observer|json!({
            "kind":"ai-game-player/native-host-observation","observation":observer.report(),
            "displaySchedule":app.native_display_schedule.report(),"renderService":app.render_service_report,
            "hostDispatchFinal":final_dispatch.as_ref().map(|control|control.report()),
            "projectId":app.package.project.id,"ticksExecuted":app.tick,"framesPresented":app.frames_presented,
            "geometry":app.window.as_ref().map(|w|json!({"width":w.inner_size().width,"height":w.inner_size().height,"dpi":w.scale_factor()})),
            "adapter":app.render_output.as_mut().expect("render output owned before startup or after retirement").server.adapter_observation(),
            "surface":app.render_output.as_ref().and_then(|output|output.server.surface_observation()),
            "completeFrameTimings":app.render_output.as_mut().expect("render output owned before startup or after retirement").complete_frame_profile.as_ref().map(|p|p.report()),
            "gpuFrameTimings":gpu_frame_timings,"commitLedger":commit_ledger_report,
            "commitLedgerWorkerClosed":commit_ledger_worker_closed,"controllerWindowConstruction":app.render_output.as_mut().expect("render output owned before startup or after retirement").server.controller_report(),
            "nativeMeshParseReuse":app.render_output.as_mut().expect("render output owned before startup or after retirement").server.mesh_report(),"nativeUiRetirement":app.native_ui_retirement,
            "inputAudit":app.interaction.audit.report(),
            "inputReplay":app.native_input_replay.as_ref().map(|r|r.report()),
            "failure":app.fatal_error,"frameProfileRetirement":frame_profile_retirement,"qualification":"NOT_RUN"}));
        if let (Some(report),Some(features))=(&mut observation_report,app.render_output.as_ref().and_then(|o|o.server.feature_selection())) {report["renderingFeatures"]=features;}
        app.render_output
            .as_mut()
            .expect("render output owned before startup or after retirement")
            .server
            .drop_renderer();
        app.window.take();
        if !commit_ledger_worker_closed || app.audio.device.is_some() || app.view.ui.is_some() {
            return Err("NATIVE_GAME_HOST_RETIREMENT_INCOMPLETE".into());
        }
        if let (Some(observer), Some(report)) = (
            app.native_host_observation.take(),
            observation_report.as_mut(),
        ) {
            report["retirement"] = json!({"workerReleased":commit_ledger_worker_closed,"audioReleased":app.audio.device.is_none(),"rendererReleased":app.render_output.as_mut().expect("render output owned before startup or after retirement").server.renderer_released(),"windowReleased":app.window.is_none()});
            if let Err(error) = observer.finish(report) {
                app.fatal_error.get_or_insert(error);
            }
        }
        host.finish(app.tick, app.fatal_error.as_deref(), app.audio_input.terminal(),app.media.terminal())?;
        return app.fatal_error.map_or(Ok(()), Err);
    }
    if let Some(error) = app.fatal_error {
        return Err(error);
    }
    if let Some(target) = app.commit_profile_limit {
        commit_profile::complete(
            commit_ledger_report.as_ref(),
            target,
            commit_ledger_worker_closed,
            app.commit_profile_completed,
        )?;
        let geometry=app.window.as_ref().map(|w|json!({"width":w.inner_size().width,"height":w.inner_size().height,"dpi":w.scale_factor()}));
        let adapter = app
            .render_output
            .as_mut()
            .expect("render output owned before startup or after retirement")
            .server
            .adapter_observation();
        let ui = app
            .view.ui
            .as_ref()
            .map(ui_context::UiContext::report)
            .or_else(|| {
                app.native_ui_retirement
                    .as_ref()
                    .map(|r| r["before"].clone())
            });
        app.render_output
            .as_mut()
            .expect("render output owned before startup or after retirement")
            .server
            .drop_renderer();
        app.window.take();
        println!(
            "{}",
            json!({"ok":true,"kind":"ai-game-player/commit-profile","targetTick":target,
            "projectId":app.package.project.id,"ticksExecuted":app.tick,"framesPresented":app.frames_presented,
            "commitLedger":commit_ledger_report,"commitLedgerWorkerClosed":commit_ledger_worker_closed,
            "nativeUi":ui,"nativeUiRetirement":app.native_ui_retirement,"geometry":geometry,"adapter":adapter,
            "completeFrameTimings":null,"gpuFrameTimings":{"status":"NOT_REQUESTED","samples":[]},
            "retirement":{"workerReleased":commit_ledger_worker_closed,"audioReleased":app.audio.device.is_none(),
                "rendererReleased":app.render_output.as_mut().expect("render output owned before startup or after retirement").server.renderer_released(),"windowReleased":app.window.is_none()},
            "qualification":"NOT_RUN"})
        );
        return Ok(());
    }
    if native_probe_cancel {
        println!(
            "{}",
            json!({"ok":true,"kind":"ai-game-player/native-cancel-probe",
            "cancel":app.application.cancel_receipt,"inputAudit":app.interaction.audit.report(),"schedulingProbe":app.scheduling_probe.report()})
        );
        return Ok(());
    }
    if let Some(mut receipt) = app.application.close_receipt.take() {
        // Include owned presentation/window/audio teardown, not only worker join.
        app.render_output
            .as_mut()
            .expect("render output owned before startup or after retirement")
            .server
            .drop_renderer();
        app.window.take();
        receipt["completedMs"] = json!(
            app.application.close_requested_at()
                .unwrap()
                .elapsed()
                .as_secs_f64()
                * 1000.
        );
        if let Some(probe) = &app.window_input_probe {
            probe.emit("owned-close-completed", app.tick, json!({"close":receipt}));
        }
        if let Some(control) = &control {
            control.witness(
                app.tick,
                app.application.is_closed() && app.native_worker.is_none() && receipt["ok"] == true,
                app.audio.device.is_none(),
                app.render_output
                    .as_mut()
                    .expect("render output owned before startup or after retirement")
                    .server
                    .renderer_released(),
                app.window.is_none(),
            );
        } else {
            println!(
                "{}",
                json!({"ok":true,"kind":"ai-game-player/native-close-probe","close":receipt,"schedulingProbe":app.scheduling_probe.report(),
                "controllerWindowConstruction":app.render_output.as_mut().expect("render output owned before startup or after retirement").server.controller_report()})
            );
        }
        return Ok(());
    }
    if let Some(required) = app.smoke_frames {
        if app.frames_presented < required {
            return Err("window closed before completing smoke frames".to_owned());
        }
        let gpu_frame_timings =
            gpu_frame_timings.unwrap_or_else(|| json!({"status":"NOT_AVAILABLE","samples":[]}));
        let mut smoke = json!({
            "ok":true, "kind":"ai-game-player/window-smoke",
            "projectId":app.package.project.id, "framesPresented":app.frames_presented,
        "ticksExecuted":app.tick, "renderer":"wgpu-surface",
        "capturedGpuFrame":app.smoke_capture.is_some(),
            "frameTimings":app.render_output.as_mut().expect("render output owned before startup or after retirement").smoke_frame_timings,
            "gpuFrameTimings":gpu_frame_timings,
            "deviceRecoveryAttempts":app.render_output.as_mut().expect("render output owned before startup or after retirement").server.recovery_attempts(),
            "staticMeshResources":app.render_output.as_mut().expect("render output owned before startup or after retirement").server.residency_observation(),
            "stepTimings":app.smoke_step_timings,
            "stepTimingsTruncated":app.smoke_step_timings_truncated,
            "schedulingProbe":app.scheduling_probe.report(),
            "nativeInputAudit":app.interaction.audit.report(),
            "nativeUi":app.view.ui.as_ref().map(ui_context::UiContext::report)
                .or_else(|| app.native_ui_retirement.as_ref().map(|r|r["before"].clone())),
            "nativeUiRetirement":app.native_ui_retirement,
            "nativeProbeRender":if app.native_probe_inputs {app.view.snapshot.as_ref()} else {None},
            "nativeInputRejections":app.interaction.rejections,
            "nativeLastInputReceipt":app.interaction.last_receipt,
            "pendingFocusReleases":app.interaction.pending_releases().len(),
            "nativeControlReceipt":app.application.control_receipt,
            "nativeCancelReceipt":app.application.cancel_receipt,
            "nativePersistence":if app.native_debug_controls {Some(&app.application.persistence.receipts)} else {None},
            "nativeDebugRender":if app.native_debug_controls {app.view.snapshot.as_ref()} else {None},
            "stepTimingScope":if app.package.runtime.native.is_some() { "Native worker timings not yet collected; an empty stepTimings array is not zero execution cost." } else { "Synchronous Player step in about_to_wait, including request preparation and save handling; not input-to-visible latency." },
            "timingScope":"Successful redraw handler wall time including resource preparation, acquire/present and optional capture; not GPU-only or simulation time.",
            "drawableCount":app.view.snapshot.as_ref().map_or(0, |s|crate::projection_packet::DrawSource::draws(s).len())
        });
        smoke["controllerWindowConstruction"] = app
            .render_output
            .as_mut()
            .expect("render output owned before startup or after retirement")
            .server
            .take_controller_report()
            .unwrap_or(Value::Null);
        smoke["nativeMeshParseReuse"] = app
            .render_output
            .as_mut()
            .expect("render output owned before startup or after retirement")
            .server
            .mesh_report();
        smoke["frameProfileRetirement"] = json!(frame_profile_retirement);
        smoke["completeFrameTimings"] = json!(
            app.render_output
                .as_mut()
                .expect("render output owned before startup or after retirement")
                .complete_frame_profile
                .as_ref()
                .map(|profile| profile.report())
        );
        if let Some(report) = &commit_ledger_report {
            smoke["commitLedger"] = report.clone();
            smoke["commitLedgerWorkerClosed"] = json!(commit_ledger_worker_closed);
        }
        println!("{smoke}");
    }
    Ok(())
}
