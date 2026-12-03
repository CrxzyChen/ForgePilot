//! Bounded asset-authoring preview. Uses the ordinary environment resolver and renderer.
use crate::visual::snapshot::{snapshot_camera, snapshot_render_items, snapshot_scene3d};
use serde_json::{Value, json};
use std::path::Path;

pub fn preview(preset: &Value, output: &Path) -> Result<Value, String> {
    if preset["version"] != "environment-preset/1" {
        return Err("ENVIRONMENT_PRESET_VERSION".into());
    }
    let period = preset["dayNight"]["periodTicks"]
        .as_u64()
        .ok_or("ENVIRONMENT_PRESET_PERIOD")?;
    let anchor = preset["dayNight"]["anchorTick"]
        .as_u64()
        .ok_or("ENVIRONMENT_PRESET_ANCHOR")?;
    let mut renderer = pollster::block_on(crate::Renderer::offscreen(480, 270))?;
    std::fs::create_dir_all(output).map_err(|e| e.to_string())?;
    let mut samples = vec![];
    for phase in 0..4 {
        let tick = anchor
            .checked_add(period.saturating_mul(phase) / 4)
            .ok_or("ENVIRONMENT_PRESET_TICK")?;
        let mut lights = vec![
            json!({"id":"preview:sun","objectId":"preview:sun-owner","kind":"directional","direction":[0,-1,0],"color":[1,1,1,1],"intensity":1,"ambientIntensity":0,"dayNight":preset["dayNight"]}),
            json!({"id":"preview:lamp","objectId":"preview:lamp-owner","kind":"point","position":[-2,2,1],"radius":7,"color":[1,0.55,0.2,1],"intensity":5,"ambientIntensity":0}),
        ];
        if !preset["weather"].is_null() {
            lights[0]["weather"] = preset["weather"].clone();
        }
        if !preset["nightLight"].is_null() {
            lights[1]["nightLight"] = preset["nightLight"].clone();
        }
        crate::native_day_night::resolve(&mut lights, tick)?;
        let cube = |id: &str,
                    position: [f32; 3],
                    scale: [f32; 3],
                    metallic: f32,
                    roughness: f32| {
            json!({
            "id":id,"space":"3d","primitive":"mesh3d","tint":[0.7,0.72,0.66,1],
            "materialBinding":{"mode":"pbr","alpha":"opaque","cutoff":0.5,"metallic":metallic,"roughness":roughness,"doubleSided":false},
            "transform3d":{"position":position,"rotation":[0,0,0,1],"scale":scale}})
        };
        let snapshot = json!({"tick":tick,"payload":{"resources":[],"lights":lights,"cameras":[{
            "space":"3d","primary":true,"transform3d":{"position":[0,2.4,9],"rotation":[-0.09,0,0,0.995941]},"near":0.1,"far":100,"verticalFovRadians":0.9
        }],"drawables":[cube("preview:ground",[0.,-0.25,0.],[30.,0.5,30.],0.,0.85),cube("preview:stone",[-1.8,1.,0.],[2.,2.,2.],0.,0.7),cube("preview:metal",[1.8,1.,0.],[2.,2.,2.],1.,0.18)]}});
        let file = format!("phase-{phase}.png");
        renderer.configure_scene_output(Some(&snapshot))?;
        renderer.render(
            &snapshot_render_items(&snapshot)?,
            snapshot_camera(&snapshot, 480, 270),
            snapshot_scene3d(&snapshot, 480, 270)?,
            output,
            Some(&output.join(&file)),
        )?;
        samples.push(
            json!({"tick":tick,"hour":snapshot["payload"]["lights"][0]["sky"]["hour"],"file":file}),
        );
    }
    renderer
        .scene_pipeline.required_mut()?
        .retire(&renderer.graphics.queue, true);
    Ok(json!({"version":"environment-preview/1","samples":samples}))
}
