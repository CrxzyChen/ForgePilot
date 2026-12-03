//! Exercises the installed window owner and renderer with a neutral admitted
//! bundle. It does not bypass or register project10/Player15 admission.
use crate::Renderer;
use crate::ui_context::UiContext;
use ai_game_presentation::ui::projection::Fields;
use ai_game_ui::interaction::{Input, Key};
use serde::Deserialize;
use serde_json::{Value, json};
use std::{collections::BTreeMap, path::Path};
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Request {
    bundle: Value,
    actions: ai_game_runtime::native_input_schema::InputDeclarations,
    registry: Value,
    resources: Vec<Value>,
}
fn render(
    ui: &mut UiContext,
    renderer: &mut Renderer,
    root: &Path,
    capture: Option<&Path>,
) -> Result<(), String> {
    let mut items = vec![];
    ui.append(&mut items)?;
    let snapshot = json!({"payload":{}});
    let camera = crate::projection::snapshot::snapshot_camera(
        &snapshot,
        renderer.dimensions()[0],
        renderer.dimensions()[1],
    );
    let scene = crate::projection::snapshot::snapshot_scene3d(
        &snapshot,
        renderer.dimensions()[0],
        renderer.dimensions()[1],
    )?;
    if !renderer.render(&items, camera, scene, root, capture)? {
        return Err("NATIVE_UI_WINDOW_PENDING".into());
    }
    Ok(())
}
pub fn inspect(bytes: &[u8], root: &Path, output: &Path) -> Result<Value, String> {
    let request: Request = serde_json::from_slice(bytes).map_err(|_| "NATIVE_UI_WINDOW_REQUEST")?;
    let admitted = crate::ui_bundle_v3::admit(
        &request.bundle,
        &request.actions,
        &request.registry,
        &request.resources,
    )?;
    let mut state = Vec::new();
    for source in &admitted.bundle().documents {
        let document = ai_game_ui::document_v2::Document::parse(
            source.text.as_bytes(),
            ai_game_text::select_metrics,
        )
        .map_err(|_| "NATIVE_UI_WINDOW_SOURCE")?;
        let nodes: BTreeMap<_, _> = document.source_nodes().map(|n| (n.id, n.text)).collect();
        for binding in &source.state_bindings {
            state.push(json!([[source.id,binding.node],{"text":nodes[binding.node.as_str()],"visible":true,"enabled":true}]));
        }
    }
    let initial = json!({"ui":request.bundle,"program":{"input_actions":request.actions,"registry":request.registry},"resources":request.resources,"state":state});
    std::fs::create_dir_all(output).map_err(|e| e.to_string())?;
    let mut modes = Vec::new();
    let mut plain = Vec::new();
    let mut observed = Vec::new();
    for observe in [false, true] {
        for dpi in [1., 1.5, 2.] {
            let (width, height) = ((1280. * dpi) as u32, (720. * dpi) as u32);
            let mut ui =
                UiContext::open::<crate::ui_files::UiFiles>(&initial, root, observe)?.ok_or("NATIVE_UI_WINDOW_MISSING")?;
            ui.resize([width, height], dpi)?;
            let mut renderer = pollster::block_on(Renderer::offscreen(width, height))?;
            let prefix = format!("{}-{dpi}", if observe { "observed" } else { "plain" });
            let cold = output.join(format!("{prefix}-open.png"));
            render(&mut ui, &mut renderer, root, Some(&cold))?;
            let before = ui.report();
            let initial_uploads = renderer.ui_texture_work().uploads;
            let warm = output.join(format!("{prefix}-warm.png"));
            for i in 0..120 {
                render(
                    &mut ui,
                    &mut renderer,
                    root,
                    (i == 119).then_some(warm.as_path()),
                )?;
            }
            if ui.report()["paintNodesBuilt"] != before["paintNodesBuilt"]
                || renderer.ui_texture_work().uploads != initial_uploads
                || std::fs::read(&cold).map_err(|e| e.to_string())?
                    != std::fs::read(&warm).map_err(|e| e.to_string())?
            {
                return Err("NATIVE_UI_WINDOW_WARM_WORK".into());
            }
            let rows = [(
                (admitted.bundle().entry.clone(), "row-000".into()),
                Fields {
                    text: "更新中文".into(),
                    visible: true,
                    enabled: true,
                },
            )]
            .into();
            ui.commit(&rows)?;
            render(&mut ui, &mut renderer, root, None)?;
            let changed = ui.report()["paintNodesBuilt"]
                .as_u64()
                .ok_or("NATIVE_UI_WINDOW_REPORT")?
                - before["paintNodesBuilt"]
                    .as_u64()
                    .ok_or("NATIVE_UI_WINDOW_REPORT")?;
            if changed != 1 {
                return Err("NATIVE_UI_WINDOW_LEAF_WORK".into());
            }
            for _ in 0..200 {
                ui.input(Input::KeyDown {
                    key: Key::Tab,
                    shift: false,
                })?;
                ui.input(Input::KeyUp(Key::Tab))?;
            }
            let scrolled = output.join(format!("{prefix}-last-row.png"));
            render(&mut ui, &mut renderer, root, Some(&scrolled))?;
            let report = ui.report();
            if report["focus"] != "row-199" {
                return Err("NATIVE_UI_WINDOW_FOCUS".into());
            }
            let (_, down) = ui.input(Input::KeyDown {
                key: Key::Enter,
                shift: false,
            })?;
            let (_, up) = ui.input(Input::KeyUp(Key::Enter))?;
            if down.is_some() == up.is_some() || down.or(up).as_deref() != Some("ui:activate") {
                return Err("NATIVE_UI_WINDOW_ACTION".into());
            }
            let stable = json!({"dpi":report["dpi"],"viewport":report["viewport"],"focus":report["focus"],"retained":report["retained"]});
            if observe {
                observed.push(stable);
            } else {
                plain.push(stable);
            }
            let close = ui.close()?;
            if close["glyphResidency"]["entries"] != 0
                || close["retained"].as_array().is_none_or(|a| !a.is_empty())
            {
                return Err("NATIVE_UI_WINDOW_CLOSE".into());
            }
            let snapshot = json!({"payload":{}});
            let camera = crate::projection::snapshot::snapshot_camera(&snapshot, width, height);
            let scene = crate::projection::snapshot::snapshot_scene3d(&snapshot, width, height)?;
            if !renderer.render(&[], camera, scene, root, None)? || !renderer.texture_count().eq(&0)
            {
                return Err("NATIVE_UI_WINDOW_GPU_RELEASE".into());
            }
            modes.push(json!({"observe":observe,"dpi":dpi,"adapter":format!("{:?}",renderer.adapter_info()),"warmFrames":120,"warmUploads":0,"warmPaintBuilds":0,"changedPaintBuilds":changed,
                "focus":report["focus"],"retained":report["retained"].as_array().map(Vec::len),"cold":cold,"warm":warm,"scrolled":scrolled,"postCloseTextures":renderer.texture_count(),"close":close}));
        }
    }
    if plain != observed {
        return Err("NATIVE_UI_WINDOW_OBSERVATION_CHANGED_STATE".into());
    }
    Ok(
        json!({"modes":modes,"observationEquivalent":true,"scope":"WINDOW_OWNER_WITH_REAL_OFFSCREEN_GPU_NOT_REGISTERED_DELIVERY"}),
    )
}
