//! Logical texel payload of persistent targets, not physical VRAM or swapchain size.

use crate::Renderer;
use serde_json::{Value, json};

fn payload(
    width: u32,
    height: u32,
    layers: u32,
    mips: u32,
    samples: u32,
    bytes: u32,
) -> Result<u64, String> {
    if width == 0
        || height == 0
        || layers == 0
        || samples == 0
        || bytes == 0
        || mips == 0
        || mips > width.max(height).ilog2() + 1
    {
        return Err("PLAYER_CONTROL_TARGET_DESCRIPTOR_INVALID".into());
    }
    let mut total = 0u64;
    for level in 0..mips {
        let size = u64::from((width >> level).max(1))
            .checked_mul(u64::from((height >> level).max(1)))
            .and_then(|v| v.checked_mul(u64::from(layers)))
            .and_then(|v| v.checked_mul(u64::from(samples)))
            .and_then(|v| v.checked_mul(u64::from(bytes)))
            .ok_or("PLAYER_CONTROL_TARGET_PAYLOAD_OVERFLOW")?;
        total = total
            .checked_add(size)
            .ok_or("PLAYER_CONTROL_TARGET_PAYLOAD_OVERFLOW")?;
    }
    Ok(total)
}
fn texel_bytes(format: wgpu::TextureFormat) -> Result<u32, String> {
    use wgpu::TextureFormat::*;
    match format {
        Rgba8Unorm | Rgba8UnormSrgb | Bgra8Unorm | Bgra8UnormSrgb | Rgb10a2Unorm | Depth32Float => {
            Ok(4)
        }
        Rgba16Float => Ok(8),
        _ => Err("PLAYER_CONTROL_TARGET_FORMAT_UNAVAILABLE".into()),
    }
}
pub fn describe(
    role: &str,
    texture: &wgpu::Texture,
    resource_budget: bool,
) -> Result<Value, String> {
    if texture.dimension() != wgpu::TextureDimension::D2 {
        return Err("PLAYER_CONTROL_TARGET_DESCRIPTOR_INVALID".into());
    }
    let size = texture.size();
    let bytes = texel_bytes(texture.format())?;
    let count = payload(
        size.width,
        size.height,
        size.depth_or_array_layers,
        texture.mip_level_count(),
        texture.sample_count(),
        bytes,
    )?;
    Ok(
        json!({"role":role,"width":size.width,"height":size.height,"layers":size.depth_or_array_layers,
        "mipLevels":texture.mip_level_count(),"samples":texture.sample_count(),
        "format":format!("{:?}",texture.format()),"bytesPerTexel":bytes,"payloadBytes":count,"resourceBudget":resource_budget}),
    )
}
pub fn append(renderer: &Renderer, value: &mut Value) -> Result<(), String> {
    let mut targets = vec![
        describe(
            "multisample-color",
            renderer.multisample_target.texture(),
            false,
        )?,
        describe("multisample-depth", &renderer.depth_texture, false)?,
    ];
    let mut inventory = renderer.scene_pipeline.as_ref().map(|p|p.inventory()).transpose()?.unwrap_or_default();
    if let Some(buffer) = renderer
        .gpu_profile
        .as_ref()
        .and_then(|profile| profile.exposure_buffer())
    {
        inventory.buffer("diagnostic-exposure-history", buffer, false)?;
    }
    for entry in &inventory.textures {
        targets.push(describe(entry.role, entry.texture, entry.resource_budget)?);
    }
    for key in inventory.counters.keys() {
        if value.get(key).is_some() {
            return Err(format!("EFFECT_COUNTER_COLLISION:{key}"));
        }
    }
    let bytes = targets
        .iter()
        .try_fold(0u64, |total, row| {
            total.checked_add(row["payloadBytes"].as_u64().unwrap())
        })
        .ok_or("PLAYER_CONTROL_TARGET_PAYLOAD_OVERFLOW")?;
    let effect_buffers: Vec<_> = inventory.buffers.iter().map(|(role,buffer,budgeted)|
        json!({"role":role,"payloadBytes":buffer.size(),"resourceBudget":budgeted})).collect();
    let device_texture_bytes = targets
        .iter()
        .filter(|row| row["resourceBudget"] == false)
        .try_fold(0u64, |total, row| {
            total.checked_add(row["payloadBytes"].as_u64().unwrap())
        })
        .ok_or("PLAYER_CONTROL_TARGET_PAYLOAD_OVERFLOW")?;
    let buffer_bytes = inventory
        .buffers
        .iter()
        .try_fold(0u64, |total, (_, buffer, _)| {
            total.checked_add(buffer.size())
        })
        .ok_or("PLAYER_CONTROL_TARGET_PAYLOAD_OVERFLOW")?;
    let device_buffer_bytes = inventory
        .buffers
        .iter()
        .filter(|(_, _, budgeted)| !budgeted)
        .try_fold(0u64, |total, (_, buffer, _)| {
            total.checked_add(buffer.size())
        })
        .ok_or("PLAYER_CONTROL_TARGET_PAYLOAD_OVERFLOW")?;
    let observed = renderer
        .scene
        .owned_resource_gpu_payload_bytes()?
        .checked_add(device_texture_bytes)
        .and_then(|value| value.checked_add(device_buffer_bytes))
        .ok_or("PLAYER_CONTROL_TARGET_PAYLOAD_OVERFLOW")?;
    value["format"] = json!("native-player-renderer-resources/3");
    value["frameTargets"] = json!(targets);
    value["effectBuffers"] = json!(effect_buffers);
    value["effectBufferPayloadBytes"] = json!(buffer_bytes);
    value["effectBufferScope"] = json!(
        "Module-declared persistent buffers. resourceBudget=true is already included in resource payload; only device-owned buffers outside that payload are added separately to the observed total. Logical payload, not physical VRAM."
    );
    for (key, counter) in inventory.counters {
        value[key] = counter;
    }
    value["frameTargetPayloadBytes"] = json!(bytes);
    value["observedResourceAndTargetPayloadBytes"] = json!(observed);
    value["frameTargetScope"] = json!(
        "Persistent renderer-owned textures, including module-declared fallback/capture/compute targets at observation; logical texel payload, not physical VRAM. resourceBudget=true is already included in resource payload and is not added twice to the observed total. Device-lifetime fallback allocation is counted even when disabled. Excludes swapchain/compositor and transient diagnostic capture targets and staging."
    );
    let exclusions = value["unaccountedCategories"].as_array_mut().unwrap();
    exclusions.retain(|v| v != "frame-targets");
    exclusions.extend([
        json!("surface-swapchain-and-compositor"),
        json!("transient-offscreen-capture-targets-and-staging"),
    ]);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn exact_mips_formats_and_invalid_descriptors() {
        assert_eq!(payload(7, 3, 1, 3, 1, 4).unwrap(), (21 + 3 + 1) * 4);
        assert_eq!(payload(7, 3, 2, 1, 4, 4).unwrap(), 672);
        assert_eq!(texel_bytes(wgpu::TextureFormat::Rgba16Float).unwrap(), 8);
        assert!(texel_bytes(wgpu::TextureFormat::Depth24Plus).is_err());
        for args in [
            (0, 1, 1, 1, 1, 4),
            (1, 0, 1, 1, 1, 4),
            (1, 1, 0, 1, 1, 4),
            (1, 1, 1, 0, 1, 4),
            (1, 1, 1, 2, 1, 4),
            (1, 1, 1, 1, 0, 4),
            (1, 1, 1, 1, 1, 0),
        ] {
            assert!(payload(args.0, args.1, args.2, args.3, args.4, args.5).is_err());
        }
        assert!(payload(u32::MAX, u32::MAX, u32::MAX, 1, 4, 4).is_err());
    }
    #[test]
    #[ignore = "actual GPU; explicitly run with owned artifact directory"]
    fn actual_targets_resize_disabled_shadow_and_observation_parity() {
        let root =
            std::path::PathBuf::from(std::env::var_os("AIGAME_FRAME_TARGET_ARTIFACTS").unwrap());
        std::fs::create_dir_all(&root).unwrap();
        let mut renderer = pollster::block_on(Renderer::offscreen(63, 47)).unwrap();
        let observe = |r: &Renderer| {
            crate::renderer_diagnostics::snapshot_with_frame_targets(r, &[], 1, 1, None).unwrap()
        };
        let initial = observe(&renderer);
        assert_eq!(
            initial["frameTargetPayloadBytes"],
            63 * 47 * 32 + 512 * 512 * 4 + 24 + 32816
        );
        assert!(renderer.scene_pipeline.shadow.settings.is_none());
        assert_eq!(initial["frameTargets"][2]["payloadBytes"], 512 * 512 * 4);
        renderer.resize(winit::dpi::PhysicalSize::new(0, 0));
        assert_eq!(observe(&renderer), initial);
        renderer.resize(winit::dpi::PhysicalSize::new(95, 61));
        let resized = observe(&renderer);
        assert_eq!(
            resized["frameTargetPayloadBytes"],
            95 * 61 * 32 + 512 * 512 * 4 + 24 + 32816
        );
        let snapshot = json!({"payload":{}});
        let render = |r: &mut Renderer, path: &std::path::Path| {
            r.render(
                &[],
                crate::visual::snapshot::snapshot_camera(&snapshot, 95, 61),
                crate::visual::snapshot::snapshot_scene3d(&snapshot, 95, 61).unwrap(),
                &root,
                Some(path),
            )
            .unwrap()
        };
        let before = root.join("before.png");
        assert!(render(&mut renderer, &before));
        let first = observe(&renderer);
        assert_eq!(observe(&renderer), first);
        assert_eq!(
            first["frameTargetPayloadBytes"],
            95 * 61 * 72 + 512 * 512 * 4 + 24 + 32816
        );
        let after = root.join("after.png");
        assert!(render(&mut renderer, &after));
        let second = observe(&renderer);
        assert_eq!(first, second);
        assert_eq!(
            image::open(&before).unwrap().into_rgba8(),
            image::open(&after).unwrap().into_rgba8()
        );
        renderer.scene_pipeline.shadow.settings = Some(crate::shadow::ShadowSettings {
            version: 1,
            center: [0.; 3],
            radius: 2.,
            resolution: 1024,
            bias: 0.002,
        });
        assert!(render(&mut renderer, &root.join("shadow.png")));
        let shadow = observe(&renderer);
        assert_eq!(shadow["frameTargets"][2]["payloadBytes"], 1024 * 1024 * 4);
        renderer.scene_pipeline.shadow.settings = None;
        assert!(render(&mut renderer, &root.join("disabled.png")));
        assert_eq!(
            observe(&renderer)["frameTargetPayloadBytes"],
            shadow["frameTargetPayloadBytes"]
        );
        for value in [
            crate::renderer_diagnostics::snapshot(&renderer, &[], 1, 1, None).unwrap(),
            crate::renderer_diagnostics::snapshot_with_sprites(&renderer, &[], 1, 1, None).unwrap(),
        ] {
            assert!(value.get("frameTargets").is_none());
            assert!(
                value["unaccountedCategories"]
                    .as_array()
                    .unwrap()
                    .contains(&json!("frame-targets"))
            );
        }
        std::fs::write(root.join("result.json"),serde_json::to_vec_pretty(&json!({"initial":initial,"resized":resized,"observed":first,"shadow":shadow,"status":"PASS","qualification":"NOT_RUN"})).unwrap()).unwrap();
    }
}
