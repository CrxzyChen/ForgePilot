//! Bounded analytic visual effects. Authority supplies one versioned trigger;
//! particles never enter the runtime world or depend on wall-clock scheduling.
use super::draw::{MeshDraw, RenderItem};
use ai_game_core::ComponentData;
use glam::{Mat4, Vec3};
use serde::Deserialize;
use serde_json::Value;
use std::{collections::BTreeMap, sync::Arc};
pub const TYPE: &str = "render:burst3d";
const INVALID: &str = "NATIVE_BURST3D_INVALID";
#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct Vector {
    x: f32,
    y: f32,
    z: f32,
}
impl Vector {
    fn vec(&self) -> Vec3 {
        Vec3::new(self.x, self.y, self.z)
    }
    fn valid(&self, limit: f32) -> bool {
        self.vec().is_finite() && self.vec().abs().max_element() <= limit
    }
}
#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct Burst {
    version: String,
    start_tick: f64,
    duration_ticks: f64,
    delay_ticks: f64,
    count: f64,
    seed: f64,
    velocity: Vector,
    spread: f32,
    gravity: Vector,
    surface: String,
    facing: String,
    direction: Vector,
    frame_blend: bool,
    lighting: String,
    atlas_columns: u32,
    atlas_rows: u32,
    atlas_frames: u32,
    scale_curve: Vector,
    alpha_curve: Vector,
    color_start: Vector,
    color_end: Vector,
    rotation: f32,
    angular_velocity: f32,
    world_space: bool,
    detach_on_trigger: bool,
    max_bursts: usize,
    origin: Vector,
}
impl Burst {
    pub fn parse(value: &Value) -> Result<Self, String> {
        let decode = crate::render_timeline::sum_scope("particles.parameters-decode");
        let b = Self::deserialize(value).map_err(|_| INVALID)?;
        drop(decode);
        let _validate = crate::render_timeline::sum_scope("particles.parameters-validate");
        let integer = |n: f64, min: f64, max: f64| {
            n.is_finite() && n.fract() == 0. && (min..=max).contains(&n)
        };
        // Lifetime is explicitly versioned; longer retention does not increase
        // the emitter's reserved particle count or captured-emission capacity.
        let lifetime = match b.version.as_str() {
            "native-burst3d/4" => 120.,
            "native-burst3d/5" => 1800.,
            "native-burst3d/6" => 3600.,
            _ => return Err(INVALID.into()),
        };
        if !integer(b.start_tick, -1., 9007199254740991.)
            || !integer(b.duration_ticks, 1., lifetime)
            || !integer(b.delay_ticks, 0., 120.)
            || b.delay_ticks + b.duration_ticks > lifetime
            || !integer(b.count, 1., 16.)
            || !(1..=if b.version == "native-burst3d/6" {
                64
            } else {
                16
            })
                .contains(&b.max_bursts)
            || b.count as usize * b.max_bursts
                > if b.version == "native-burst3d/6" {
                    64
                } else {
                    16
                }
            || (b.version == "native-burst3d/6" && (b.alpha_curve.x != 0. || b.alpha_curve.z != 0.))
            || (if b.detach_on_trigger {
                b.world_space
            } else {
                b.max_bursts != 1
            })
            || !integer(b.seed, 0., 4294967295.)
            || !b.velocity.valid(100.)
            || !b.gravity.valid(100.)
            || !b.origin.valid(1000000.)
            || !b.spread.is_finite()
            || !(0. ..=100.).contains(&b.spread)
            || !matches!(b.surface.as_str(), "mesh" | "alpha" | "additive")
            || !matches!(
                b.facing.as_str(),
                "mesh" | "billboard" | "axial" | "directional"
            )
            || !b.direction.valid(1.)
            || b.direction.vec().length_squared() < 0.000001
            || !matches!(b.lighting.as_str(), "unlit" | "scene")
            || (b.facing == "directional" && (b.rotation != 0. || b.angular_velocity != 0.))
            || (b.surface == "mesh" && (b.frame_blend || b.lighting != "unlit"))
            || !(1..=8).contains(&b.atlas_columns)
            || !(1..=8).contains(&b.atlas_rows)
            || b.atlas_frames == 0
            || b.atlas_frames > b.atlas_columns * b.atlas_rows
            || !b.scale_curve.valid(16.)
            || b.scale_curve.vec().min_element() < 0.01
            || [&b.alpha_curve, &b.color_start, &b.color_end]
                .iter()
                .any(|v| !v.valid(1.) || v.vec().min_element() < 0.)
            || !b.rotation.is_finite()
            || b.rotation.abs() > 6.283186
            || !b.angular_velocity.is_finite()
            || b.angular_velocity.abs() > 20.
            || (b.surface == "mesh"
                && (b.facing != "mesh"
                    || b.atlas_columns != 1
                    || b.atlas_rows != 1
                    || b.atlas_frames != 1))
        {
            return Err(INVALID.into());
        }
        Ok(b)
    }
    pub fn phase(&self, tick: u64) -> Option<(f32, f32)> {
        if self.start_tick < 0. || tick > 9007199254740991 {
            return None;
        }
        let age = tick as f64 - self.start_tick - self.delay_ticks;
        if age < 0. || age >= self.duration_ticks {
            return None;
        }
        let phase = (age / self.duration_ticks) as f32;
        let alpha = if self.version == "native-burst3d/6" {
            // An impulsive onset (at most150ms) followed by a long smooth tail.
            // The authored endpoints must be zero, including immediately before expiry.
            let peak = (9. / self.duration_ticks as f32).min(0.1);
            let u = if phase < peak {
                phase / peak
            } else {
                (1. - phase) / (1. - peak)
            };
            self.alpha_curve.y * u * u * (3. - 2. * u)
        } else {
            curve(&self.alpha_curve, phase)
        };
        Some((age as f32 / 60., alpha))
    }
    fn scale(&self, phase: f32) -> f32 {
        if self.version != "native-burst3d/6" {
            return curve(&self.scale_curve, phase);
        }
        // Most expansion is blast-driven in the first half second. Residual
        // expansion slows thereafter without replacing the captured world origin.
        let split = (30. / self.duration_ticks as f32).min(0.25);
        let (a, b, u) = if phase < split {
            (self.scale_curve.x, self.scale_curve.y, phase / split)
        } else {
            (
                self.scale_curve.y,
                self.scale_curve.z,
                (phase - split) / (1. - split),
            )
        };
        a + (b - a) * (1. - (1. - u).powi(3))
    }
    fn atlas_phase(&self, phase: f32) -> f32 {
        if self.version != "native-burst3d/6" {
            return phase;
        }
        let split = (30. / self.duration_ticks as f32).min(0.25);
        if phase < split {
            0.5 * (1. - (1. - phase / split).powi(3))
        } else {
            0.5 + 0.5 * (phase - split) / (1. - split)
        }
    }
}
pub fn validate_descriptor(descriptor: &Value) -> Result<(), String> {
    let expected: Value = serde_json::from_str(include_str!(
        "../../../../../schemas/native-burst3d-component.json"
    ))
    .unwrap();
    if descriptor["fields"] != expected["fields"] {
        return Err("NATIVE_BURST3D_DESCRIPTOR_INVALID".into());
    }
    Ok(())
}
pub fn source(values: &BTreeMap<String, ComponentData>) -> Result<Option<Value>, String> {
    let entries = values
        .values()
        .filter(|c| c.component_type.as_deref() == Some(TYPE))
        .collect::<Vec<_>>();
    if entries.is_empty() {
        return Ok(None);
    }
    if entries.len() != 1
        || values
            .values()
            .filter(|c| c.component_type.as_deref() == Some("render:mesh3d"))
            .count()
            != 1
        || values.values().any(|c| {
            matches!(
                c.component_type.as_deref(),
                Some(
                    "render:animation"
                        | "render:mesh-lod"
                        | "render:material"
                        | "render:camera3d"
                        | "render:camera2d"
                        | "render:directional-light"
                )
            )
        })
    {
        return Err(INVALID.into());
    }
    let component = entries[0];
    let parsed = Burst::parse(&component.value)?;
    if parsed.detach_on_trigger
        && values
            .values()
            .any(|c| c.component_type.as_deref() == Some("render:point-light"))
    {
        return Err(INVALID.into());
    }
    let mut value = component.value.clone();
    if !component.enabled {
        value["startTick"] = (-1).into();
    }
    Ok(Some(value))
}
fn curve(v: &Vector, t: f32) -> f32 {
    if t < 0.5 {
        v.x + (v.y - v.x) * (t * 2.)
    } else {
        v.y + (v.z - v.y) * ((t - 0.5) * 2.)
    }
}
fn random(seed: &mut u32) -> f32 {
    *seed = seed.wrapping_mul(1664525).wrapping_add(1013904223);
    ((*seed >> 8) as f32 / 16777215.) * 2. - 1.
}
#[derive(Default)]
pub struct Budget {
    emitters: usize,
    particles: usize,
}
pub fn expand_snapshot(
    drawable: &Value,
    draw: Arc<MeshDraw>,
    tick: u64,
    eye: Vec3,
    output: &mut Vec<RenderItem>,
    budget: &mut Budget,
) -> Result<(), String> {
    let _cost = crate::render_timeline::sum_cpu_scope("particles.snapshot-prepare");
    let medium = drawable
        .get("particleMedium")
        .map(|m| super::particle_medium::Medium::parse(m, &drawable["burst"]))
        .transpose()?;
    let Some(value) = drawable.get("burst") else {
        return expand(None, None, draw, tick, eye, output, budget);
    };
    let b = Burst::parse(value)?;
    if !b.detach_on_trigger {
        return expand_parsed(Some(&b), medium.as_ref(), draw, tick, eye, output, budget);
    }
    budget.emitters += 1;
    budget.particles += b.count as usize * b.max_bursts;
    if budget.emitters > 16 || budget.particles > 256 {
        return Err("NATIVE_BURST3D_BUDGET".into());
    }
    let emissions = drawable
        .get("burstEmissions")
        .and_then(Value::as_array)
        .ok_or(INVALID)?;
    if emissions.len() > b.max_bursts {
        return Err(INVALID.into());
    }
    // Always retain the original resource, even when every emission has expired.
    output.push(RenderItem::MeshResource(draw.clone()));
    let mut previous = -1.;
    for e in emissions {
        if e.as_object().is_none_or(|v| v.len() != 2) {
            return Err(INVALID.into());
        }
        let captured = Burst::parse(&e["burst"])?;
        if let Some(m) = &medium {
            m.validate_burst(&e["burst"])?;
        }
        if captured.version != b.version
            || !captured.detach_on_trigger
            || captured.count != b.count
            || captured.max_bursts != b.max_bursts
            || captured.start_tick < 0.
            || captured.start_tick <= previous
        {
            return Err(INVALID.into());
        }
        previous = captured.start_tick;
        let matrix_cost = crate::render_timeline::sum_scope("particles.captured-matrix");
        let matrix = <[f64; 16]>::deserialize(&e["worldMatrix"])
            .map_err(|_| "Invalid 3D camera world matrix")?;
        crate::affine_camera3d::from_matrix(matrix)?;
        drop(matrix_cost);
        if captured.phase(tick).is_none() {
            continue;
        }
        let copy = crate::render_timeline::sum_scope("particles.captured-draw-copy");
        let mut instance = (*draw).clone();
        instance.gpu.model = Mat4::from_cols_array(&matrix.map(|v| v as f32)).to_cols_array_2d();
        instance.semantic_id = draw
            .semantic_id
            .as_ref()
            .map(|id| format!("{id}/emission-{}", captured.start_tick as u64));
        drop(copy);
        expand_parsed(
            Some(&captured),
            medium.as_ref(),
            Arc::new(instance),
            tick,
            eye,
            output,
            &mut Budget::default(),
        )?;
    }
    Ok(())
}
pub fn expand(
    value: Option<&Value>,
    medium: Option<&super::particle_medium::Medium>,
    draw: Arc<MeshDraw>,
    tick: u64,
    eye: Vec3,
    output: &mut Vec<RenderItem>,
    budget: &mut Budget,
) -> Result<(), String> {
    let parsed = value.map(Burst::parse).transpose()?;
    expand_parsed(parsed.as_ref(), medium, draw, tick, eye, output, budget)
}
fn expand_parsed(
    value: Option<&Burst>,
    medium: Option<&super::particle_medium::Medium>,
    draw: Arc<MeshDraw>,
    tick: u64,
    eye: Vec3,
    output: &mut Vec<RenderItem>,
    budget: &mut Budget,
) -> Result<(), String> {
    let Some(burst) = value else {
        output.push(RenderItem::Mesh3D(draw));
        return Ok(());
    };
    let _cost = crate::render_timeline::sum_cpu_scope("particles.expand");
    budget.emitters += 1;
    budget.particles += burst.count as usize;
    if budget.emitters > 16 || budget.particles > 256 {
        return Err("NATIVE_BURST3D_BUDGET".into());
    }
    if draw.animation.is_some() || draw.material.is_some() {
        return Err(INVALID.into());
    }
    let Some((seconds, alpha)) = burst.phase(tick) else {
        output.push(RenderItem::MeshResource(draw));
        return Ok(());
    };
    let phase = seconds * 60. / burst.duration_ticks as f32;
    let scale = burst.scale(phase);
    let mut base = Mat4::from_cols_array_2d(&draw.gpu.model);
    if burst.world_space {
        let scale = Vec3::new(
            base.x_axis.truncate().length(),
            base.y_axis.truncate().length(),
            base.z_axis.truncate().length(),
        );
        base =
            Mat4::from_scale_rotation_translation(scale, glam::Quat::IDENTITY, burst.origin.vec());
    }
    let mut seed = burst.seed as u32;
    for index in 0..burst.count as usize {
        let velocity = burst.velocity.vec()
            + Vec3::new(random(&mut seed), random(&mut seed), random(&mut seed)) * burst.spread;
        let offset = velocity * seconds + burst.gravity.vec() * (0.5 * seconds * seconds);
        let copy = crate::render_timeline::sum_scope("particles.instance-copy");
        let mut particle = (*draw).clone();
        particle.semantic_id = draw
            .semantic_id
            .as_ref()
            .map(|id| format!("{id}/burst-{index}"));
        drop(copy);
        let mut matrix = if burst.detach_on_trigger {
            let offset = base.transform_vector3(velocity * seconds)
                + burst.gravity.vec() * (0.5 * seconds * seconds);
            Mat4::from_translation(offset) * base * Mat4::from_scale(Vec3::splat(scale))
        } else if burst.world_space {
            Mat4::from_translation(offset) * base * Mat4::from_scale(Vec3::splat(scale))
        } else {
            base * Mat4::from_translation(offset) * Mat4::from_scale(Vec3::splat(scale))
        };
        if burst.facing == "directional" {
            let center = matrix.w_axis.truncate();
            let axis = base
                .transform_vector3(burst.direction.vec())
                .try_normalize()
                .ok_or(INVALID)?;
            let view = (eye - center).try_normalize().unwrap_or(Vec3::Z);
            let fallback = if axis.dot(Vec3::Y).abs() < 0.99 {
                Vec3::Y
            } else {
                Vec3::X
            };
            let right = axis
                .cross(view)
                .try_normalize()
                .unwrap_or_else(|| axis.cross(fallback).normalize());
            let normal = right.cross(axis).normalize();
            matrix = Mat4::from_cols(
                (right * matrix.x_axis.truncate().length()).extend(0.),
                (axis * matrix.y_axis.truncate().length()).extend(0.),
                (normal * matrix.z_axis.truncate().length()).extend(0.),
                center.extend(1.),
            );
        } else if burst.facing != "mesh" {
            let center = matrix.w_axis.truncate();
            let mut forward = eye - center;
            if burst.facing == "axial" {
                forward.y = 0.;
            }
            let forward = forward.try_normalize().unwrap_or(Vec3::Z);
            let up = if forward.dot(Vec3::Y).abs() > 0.999 {
                Vec3::Z
            } else {
                Vec3::Y
            };
            let right = up.cross(forward).normalize();
            let up = forward.cross(right).normalize();
            matrix = Mat4::from_cols(
                (right * matrix.x_axis.truncate().length()).extend(0.),
                (up * matrix.y_axis.truncate().length()).extend(0.),
                (forward * matrix.z_axis.truncate().length()).extend(0.),
                center.extend(1.),
            );
        }
        matrix *= Mat4::from_rotation_z(burst.rotation + burst.angular_velocity * seconds);
        if !matrix.is_finite() {
            return Err(INVALID.into());
        }
        particle.gpu.model = matrix.to_cols_array_2d();
        particle.gpu.color[3] *= alpha;
        let color = burst.color_start.vec().lerp(burst.color_end.vec(), phase);
        for (c, factor) in particle.gpu.color[..3].iter_mut().zip(color.to_array()) {
            *c *= factor;
        }
        if burst.surface != "mesh" {
            let position = burst.atlas_phase(phase)
                * if burst.frame_blend {
                    (burst.atlas_frames - 1) as f32
                } else {
                    burst.atlas_frames as f32
                };
            let frame = (position.floor() as u32).min(burst.atlas_frames - 1);
            let next = if burst.frame_blend {
                (frame + 1).min(burst.atlas_frames - 1)
            } else {
                frame
            };
            let rect = |f: u32| {
                [
                    (f % burst.atlas_columns) as f32 / burst.atlas_columns as f32,
                    (f / burst.atlas_columns) as f32 / burst.atlas_rows as f32,
                    1. / burst.atlas_columns as f32,
                    1. / burst.atlas_rows as f32,
                ]
            };
            particle.sprite_surface = Some(super::sprite_surface::SpriteSurface {
                uv: rect(frame),
                next_uv: rect(next),
                blend: if burst.frame_blend {
                    position.fract()
                } else {
                    0.
                },
                lit: burst.lighting == "scene",
                additive: burst.surface == "additive",
                medium: medium.map_or([0., 1., 0., 0.], |m| m.instance()),
            });
        }
        output.push(RenderItem::Mesh3D(Arc::new(particle)));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    fn preset() -> Value {
        let descriptor: Value = serde_json::from_str(include_str!(
            "../../../../../schemas/native-burst3d-component.json"
        ))
        .unwrap();
        let mut value = Value::Object(
            descriptor["fields"]
                .as_array()
                .unwrap()
                .iter()
                .map(|f| (f["name"].as_str().unwrap().into(), f["default"].clone()))
                .collect(),
        );
        value["startTick"] = 10.into();
        value["durationTicks"] = 60.into();
        value["count"] = 3.into();
        value["velocity"]["x"] = 2.into();
        value["spread"] = 1.into();
        value
    }
    fn draw() -> Arc<MeshDraw> {
        Arc::new(
            crate::visual::snapshot::snapshot_mesh_draw(
                &json!({"id":"fixture:burst","primitive":"mesh3d","tint":[1,1,1,1]}),
                0,
            )
            .unwrap(),
        )
    }
    fn sample(value: &Value, tick: u64) -> Vec<RenderItem> {
        let mut out = Vec::new();
        expand(
            Some(value),
            None,
            draw(),
            tick,
            Vec3::new(0., 0., 10.),
            &mut out,
            &mut Budget::default(),
        )
        .unwrap();
        out.retain(|item| matches!(item, RenderItem::Mesh3D(_)));
        out
    }
    #[test]
    fn impulse_envelope_is_continuous_and_legacy_limits_remain() {
        let mut p = preset();
        p["version"] = "native-burst3d/6".into();
        p["durationTicks"] = 2700.into();
        p["alphaCurve"] = json!({"x":0,"y":0.5,"z":0});
        p["scaleCurve"] = json!({"x":0.08,"y":1.4,"z":3.8});
        let b = Burst::parse(&p).unwrap();
        assert_eq!(b.phase(10).unwrap().1, 0.);
        assert!((b.phase(19).unwrap().1 - 0.5).abs() < 1e-6);
        assert!(b.phase(11).unwrap().1 > 0.);
        assert!(b.phase(2709).unwrap().1 < 1e-6);
        assert!(b.phase(2710).is_none());
        for t in 20..2710 {
            assert!(b.phase(t).unwrap().1 <= b.phase(t - 1).unwrap().1 + 1e-7);
        }
        assert!(b.scale(12. / 2700.) > 1.);
        assert!((b.scale(30. / 2700.) - 1.4).abs() < 1e-6);
        assert!(b.scale(60. / 2700.) >= 1.4);
        assert_eq!(b.atlas_phase(0.), 0.);
        assert!((b.atlas_phase(30. / 2700.) - 0.5).abs() < 1e-6);
        assert_eq!(b.atlas_phase(1.), 1.);
        assert!(b.atlas_phase(6. / 2700.) > 0.24);
        p["alphaCurve"]["x"] = 0.1.into();
        assert!(Burst::parse(&p).is_err());
        p["alphaCurve"]["x"] = 0.into();
        p["alphaCurve"]["z"] = 0.1.into();
        assert!(Burst::parse(&p).is_err());
        p["alphaCurve"]["z"] = 0.into();
        p["count"] = 1.into();
        p["detachOnTrigger"] = true.into();
        p["maxBursts"] = 64.into();
        assert!(Burst::parse(&p).is_ok());
        p["count"] = 2.into();
        assert!(Burst::parse(&p).is_err());
        p["count"] = 1.into();
        p["version"] = "native-burst3d/5".into();
        p["durationTicks"] = 1800.into();
        assert!(Burst::parse(&p).is_err());
        p["maxBursts"] = 16.into();
        assert!(Burst::parse(&p).is_ok());
        p["version"] = "native-burst3d/4".into();
        assert!(Burst::parse(&p).is_err());
    }
    #[test]
    fn extended_lifetime_is_versioned_bounded_and_expires() {
        let mut p = preset();
        p["durationTicks"] = 121.into();
        assert!(Burst::parse(&p).is_err()); // /4 contract is unchanged.
        p["version"] = "native-burst3d/5".into();
        p["durationTicks"] = 1800.into();
        assert_eq!(sample(&p, 610).len(), 3);
        assert_eq!(sample(&p, 1809).len(), 3);
        assert!(sample(&p, 1810).is_empty());
        let a = sample(&p, 1000);
        let b = sample(&p, 1000);
        for (a, b) in a.iter().zip(b.iter()) {
            let (RenderItem::Mesh3D(a), RenderItem::Mesh3D(b)) = (a, b) else {
                panic!()
            };
            assert_eq!(a.gpu.model, b.gpu.model);
        }
        p["delayTicks"] = 1.into();
        assert!(Burst::parse(&p).is_err());
        p["durationTicks"] = 1799.into();
        assert!(Burst::parse(&p).is_ok());
        p["count"] = 17.into();
        assert!(Burst::parse(&p).is_err());
    }
    #[test]
    fn burst_lifetime_pause_restart_and_determinism() {
        let p = preset();
        assert!(sample(&p, 9).is_empty());
        assert!(sample(&p, 70).is_empty());
        let at = sample(&p, 40);
        let again = sample(&p, 40);
        assert_eq!(at.len(), 3);
        for (a, b) in at.iter().zip(again.iter()) {
            let (RenderItem::Mesh3D(a), RenderItem::Mesh3D(b)) = (a, b) else {
                panic!()
            };
            assert_eq!(a.gpu.model, b.gpu.model);
            assert_eq!(a.gpu.color[3], 0.5);
        }
        let mut idle = p.clone();
        idle["startTick"] = (-1).into();
        assert!(sample(&idle, 40).is_empty());
        idle["startTick"] = 40.into();
        assert_eq!(sample(&idle, 40).len(), 3);
        assert_eq!(draw().gpu.color[3], 1.); // Sampling cannot mutate the shared template.
    }
    #[test]
    fn burst_world_origin_stays_detached_and_invalid_data_rejects() {
        let mut p = preset();
        p["worldSpace"] = true.into();
        p["origin"] = json!({"x":8,"y":9,"z":10});
        let d = draw();
        let mut moved = (*d).clone();
        moved.gpu.model = Mat4::from_translation(Vec3::splat(100.)).to_cols_array_2d();
        let mut out = vec![];
        expand(
            Some(&p),
            None,
            Arc::new(moved),
            10,
            Vec3::new(0., 0., 10.),
            &mut out,
            &mut Budget::default(),
        )
        .unwrap();
        let RenderItem::Mesh3D(first) = &out[0] else {
            panic!()
        };
        assert_eq!(first.gpu.model[3], [8., 9., 10., 1.]);
        for (field, value) in [
            ("count", json!(1.5)),
            ("count", json!(17)),
            ("startTick", json!(-2)),
            ("seed", json!(4294967296_u64)),
            ("version", json!("native-burst3d/1")),
            ("gpuHandle", json!(1)),
        ] {
            let mut bad = p.clone();
            bad[field] = value;
            assert!(Burst::parse(&bad).is_err(), "{field}");
        }
        let mut budget = Budget::default();
        let mut out = vec![];
        for _ in 0..16 {
            expand(
                Some(&p),
                None,
                d.clone(),
                10,
                Vec3::Z,
                &mut out,
                &mut budget,
            )
            .unwrap();
        }
        assert!(expand(Some(&p), None, d, 10, Vec3::Z, &mut out, &mut budget).is_err());
    }
    #[test]
    fn sprite_atlas_curves_and_camera_facing() {
        let mut p = preset();
        p["surface"] = "additive".into();
        p["facing"] = "billboard".into();
        p["atlasColumns"] = 2.into();
        p["atlasRows"] = 2.into();
        p["atlasFrames"] = 4.into();
        p["scaleCurve"] = json!({"x":1,"y":2,"z":1});
        p["colorEnd"] = json!({"x":0,"y":0.5,"z":1});
        let mut out = vec![];
        expand(
            Some(&p),
            None,
            draw(),
            40,
            Vec3::new(8., 4., 10.),
            &mut out,
            &mut Budget::default(),
        )
        .unwrap();
        let RenderItem::Mesh3D(first) = &out[0] else {
            panic!()
        };
        assert_eq!(first.sprite_surface.unwrap().uv, [0., 0.5, 0.5, 0.5]);
        assert!(first.sprite_surface.unwrap().additive);
        assert_eq!(first.gpu.color, [0.5, 0.75, 1., 0.5]);
        let matrix = Mat4::from_cols_array_2d(&first.gpu.model);
        assert!((matrix.x_axis.truncate().length() - 2.).abs() < 0.00001);
        let normal = matrix.z_axis.truncate().normalize();
        assert!(
            normal.dot((Vec3::new(8., 4., 10.) - matrix.w_axis.truncate()).normalize()) > 0.99999
        );
        p["atlasFrames"] = 5.into();
        assert!(Burst::parse(&p).is_err());
        p["atlasFrames"] = 4.into();
        p["scaleCurve"]["y"] = 0.into();
        assert!(Burst::parse(&p).is_err());
    }
    #[test]
    fn detached_validation_includes_expired_captures_and_changed_medium() {
        let mut p = preset();
        p["count"] = 1.into();
        p["detachOnTrigger"] = true.into();
        p["maxBursts"] = 4.into();
        p["surface"] = "alpha".into();
        p["lighting"] = "unlit".into();
        let source = json!({"burst":p,"particleMedium":{"version":"native-particle-medium/1","softDistance":0.2,"density":1,"lighting":"smoke","scattering":0.2},
            "burstEmissions":[{"burst":p,"worldMatrix":Mat4::IDENTITY.to_cols_array()}]});
        let expand = |v: &Value, tick| {
            let mut out = vec![];
            expand_snapshot(v, draw(), tick, Vec3::Z, &mut out, &mut Budget::default()).map(|_| out)
        };
        assert!(
            expand(&source, 100)
                .unwrap()
                .iter()
                .all(|v| matches!(v, RenderItem::MeshResource(_)))
        );
        let mut bad = source.clone();
        bad["burstEmissions"][0]["burst"]["surface"] = "additive".into();
        assert_eq!(
            expand(&bad, 100).unwrap_err(),
            "NATIVE_PARTICLE_MEDIUM_INVALID"
        );
        let mut bad = source.clone();
        bad["burstEmissions"][0]["worldMatrix"] = json!(vec![0.; 16]);
        assert!(expand(&bad, 100).is_err());
        let mut bad = source.clone();
        bad["burstEmissions"][0]["burst"]["extra"] = true.into();
        assert_eq!(expand(&bad, 100).unwrap_err(), INVALID);
        let density = |v: &Value| {
            expand(v, 20)
                .unwrap()
                .iter()
                .find_map(|item| match item {
                    RenderItem::Mesh3D(m) => Some(m.sprite_surface.unwrap().medium[1]),
                    _ => None,
                })
                .unwrap()
        };
        assert_eq!(density(&source), 1.);
        let mut next = source.clone();
        next["particleMedium"]["density"] = 0.5.into();
        assert_eq!(density(&next), 0.5);
        next["particleMedium"]["version"] = "native-particle-medium/2".into();
        assert!(expand(&next, 20).is_err());
    }
    #[test]
    fn detached_snapshot_ignores_current_transform_and_uses_world_gravity() {
        let mut p = preset();
        p["count"] = 1.into();
        p["detachOnTrigger"] = true.into();
        p["maxBursts"] = 4.into();
        p["spread"] = 0.into();
        p["velocity"] = json!({"x":2,"y":0,"z":0});
        p["gravity"] = json!({"x":0,"y":-4,"z":0});
        let frozen = Mat4::from_rotation_y(std::f32::consts::FRAC_PI_2);
        let row =
            json!({"burst":p,"burstEmissions":[{"burst":p,"worldMatrix":frozen.to_cols_array()}]});
        let mut moving = (*draw()).clone();
        moving.gpu.model = Mat4::from_translation(Vec3::splat(100.)).to_cols_array_2d();
        let mut out = vec![];
        expand_snapshot(
            &row,
            Arc::new(moving),
            40,
            Vec3::Z,
            &mut out,
            &mut Budget::default(),
        )
        .unwrap();
        let particle = out
            .iter()
            .find_map(|r| {
                if let RenderItem::Mesh3D(d) = r {
                    Some(d)
                } else {
                    None
                }
            })
            .unwrap();
        let position = Mat4::from_cols_array_2d(&particle.gpu.model)
            .w_axis
            .truncate();
        assert!((position - Vec3::new(0., -0.5, -1.)).length() < 0.00001);
        let mut bad = row.clone();
        bad["burstEmissions"][0]["worldMatrix"] = json!([1, 2]);
        assert!(
            expand_snapshot(
                &bad,
                draw(),
                40,
                Vec3::Z,
                &mut vec![],
                &mut Budget::default()
            )
            .is_err()
        );
        let mut bad = row.clone();
        bad["burstEmissions"][0]["burst"]["version"] = "native-burst3d/3".into();
        assert!(
            expand_snapshot(
                &bad,
                draw(),
                40,
                Vec3::Z,
                &mut vec![],
                &mut Budget::default()
            )
            .is_err()
        );
    }
    #[test]
    fn directional_delay_blending_and_validation() {
        let mut p = preset();
        p["surface"] = "alpha".into();
        p["facing"] = "directional".into();
        p["direction"] = json!({"x":0,"y":0,"z":-1});
        p["delayTicks"] = 4.into();
        p["frameBlend"] = true.into();
        p["atlasColumns"] = 2.into();
        p["atlasRows"] = 2.into();
        p["atlasFrames"] = 4.into();
        p["lighting"] = "scene".into();
        p["spread"] = 0.into();
        p["velocity"] = json!({"x":0,"y":0,"z":0});
        assert!(sample(&p, 13).is_empty());
        for eye in [
            Vec3::new(0., 1., 5.),
            Vec3::new(5., 4., 3.),
            Vec3::new(0., 0., -5.),
        ] {
            let mut out = vec![];
            expand(
                Some(&p),
                None,
                draw(),
                44,
                eye,
                &mut out,
                &mut Budget::default(),
            )
            .unwrap();
            let RenderItem::Mesh3D(d) = &out[0] else {
                panic!()
            };
            let m = Mat4::from_cols_array_2d(&d.gpu.model);
            assert!(m.is_finite());
            assert!(m.y_axis.truncate().normalize().dot(-Vec3::Z) > 0.99999);
            let s = d.sprite_surface.unwrap();
            assert_eq!(s.uv, [0.5, 0., 0.5, 0.5]);
            assert_eq!(s.next_uv, [0., 0.5, 0.5, 0.5]);
            assert!((s.blend - 0.5).abs() < 0.00001);
            assert!(s.lit && s.valid());
        }
        let last = sample(&p, 73);
        let RenderItem::Mesh3D(d) = &last[0] else {
            panic!()
        };
        assert_eq!(d.sprite_surface.unwrap().next_uv, [0.5, 0.5, 0.5, 0.5]);
        assert!(sample(&p, 74).is_empty());
        for (key, value) in [
            ("version", json!("native-burst3d/2")),
            ("delayTicks", json!(61)),
            ("delayTicks", json!(0.5)),
            ("direction", json!({"x":0,"y":0,"z":0})),
            ("rotation", json!(1)),
            ("lighting", json!("pbr")),
        ] {
            let mut bad = p.clone();
            bad[key] = value;
            assert!(Burst::parse(&bad).is_err(), "{key}");
        }
        let mut snapshot = json!({"tick":13,"payload":{"lights":[{"id":"fixture:light","objectId":"fixture:emitter","kind":"point","position":[0,0,0],"radius":5,"color":[1,0.5,0,1],"intensity":8,"ambientIntensity":0,"burst":p}]}});
        assert_eq!(
            crate::native_render_lighting::from_snapshot(&snapshot)
                .unwrap()
                .lights[0]
                .color_intensity[3],
            0.
        );
        snapshot["tick"] = 14.into();
        assert_eq!(
            crate::native_render_lighting::from_snapshot(&snapshot)
                .unwrap()
                .lights[0]
                .color_intensity[3],
            8.
        );
    }
    #[test]
    fn burst_point_light_expires_with_mesh() {
        let mut snapshot = json!({"tick":10,"payload":{"lights":[{"id":"fixture:light","objectId":"fixture:emitter","kind":"point","position":[0,0,0],"radius":5,"color":[1,0.5,0,1],"intensity":8,"ambientIntensity":0,"burst":preset()}]}});
        assert_eq!(
            crate::native_render_lighting::from_snapshot(&snapshot)
                .unwrap()
                .lights[0]
                .color_intensity[3],
            8.
        );
        snapshot["tick"] = 40.into();
        assert_eq!(
            crate::native_render_lighting::from_snapshot(&snapshot)
                .unwrap()
                .lights[0]
                .color_intensity[3],
            4.
        );
        snapshot["tick"] = 70.into();
        assert_eq!(
            crate::native_render_lighting::from_snapshot(&snapshot)
                .unwrap()
                .lights[0]
                .color_intensity[3],
            0.
        );
    }

    #[test]
    #[ignore = "requires actual GPU and explicit burst fixture paths"]
    fn burst_resource_residency_across_idle_and_retrigger() {
        use crate::visual::snapshot::{snapshot_camera, snapshot_render_items, snapshot_scene3d};
        let root = std::path::PathBuf::from(std::env::var("AIGAME_BURST_FIXTURE_ROOT").unwrap());
        let evidence = std::path::PathBuf::from(std::env::var("AIGAME_BURST_EVIDENCE").unwrap());
        let mut snapshot: Value =
            serde_json::from_slice(&std::fs::read(evidence.join("snapshot-2.json")).unwrap())
                .unwrap();
        let mut renderer = pollster::block_on(crate::Renderer::offscreen(128, 128)).unwrap();
        for tick in [0_u64, 2, 62, 2, 62, 2] {
            snapshot["tick"] = tick.into();
            let items = snapshot_render_items(&snapshot).unwrap();
            if tick == 0 || tick == 62 {
                assert!(
                    items
                        .iter()
                        .all(|item| matches!(item, RenderItem::MeshResource(_)))
                );
            }
            assert!(
                renderer
                    .render(
                        &items,
                        snapshot_camera(&snapshot, 128, 128),
                        snapshot_scene3d(&snapshot, 128, 128).unwrap(),
                        &root,
                        None
                    )
                    .unwrap()
            );
            assert_eq!(
                renderer
                    .scene
                    .resources
                    .gpu
                    .static_resource_work
                    .read_attempts,
                1
            );
            assert_eq!(
                renderer
                    .scene
                    .resources
                    .gpu
                    .static_resource_work
                    .decoded_models,
                1
            );
            assert_eq!(
                renderer
                    .scene
                    .resources
                    .gpu
                    .static_resource_work
                    .gpu_uploads,
                1
            );
            if tick == 0 || tick == 62 {
                assert_eq!(renderer.scene.mesh_instances.live_outputs(), 0);
            }
        }
        let work = renderer.scene.resources.gpu.static_resource_work;
        assert!(
            renderer
                .render(
                    &[],
                    snapshot_camera(&snapshot, 128, 128),
                    snapshot_scene3d(&snapshot, 128, 128).unwrap(),
                    &root,
                    None
                )
                .unwrap()
        );
        assert!(renderer.scene.resources.gpu.mesh_cache.is_empty());
        std::fs::write(evidence.join("resource-residency.json"),serde_json::to_vec_pretty(&json!({"status":"passed","sequence":["idle","emit","expire","emit","expire","emit","remove"],"work":work,"releasedOnRemoval":true,"idleInstanceBuffers":0})).unwrap()).unwrap();
    }
}
