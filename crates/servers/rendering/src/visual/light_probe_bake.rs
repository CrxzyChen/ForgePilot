//! Explicit, deterministic, window/device/world-free static diffuse bake.
//! A probe ray sees either the fixed sky or one static surface. At that surface
//! we integrate emitted light, shadowed analytic lights, and visible sky; we do
//! not recurse to a second reflecting surface or bake direct light at receivers.
use super::light_probe_data::{self as data, Grid, Resource, Source, Visibility};
use glam::{Vec2, Vec3};
use std::f32::consts::{PI, TAU};

#[path = "light_probe_geometry.rs"]
mod geometry;
use geometry::Bvh;

pub const MAX_CPU_BYTES: usize = 128 * 1024 * 1024;
const INVALID: &str = "NATIVE_LIGHT_PROBE_BAKE_INVALID";
const BUDGET: &str = "NATIVE_LIGHT_PROBE_BAKE_BUDGET_EXCEEDED";
const CANCELLED: &str = "NATIVE_LIGHT_PROBE_BAKE_CANCELLED";

#[derive(Debug, Clone, Copy)]
pub struct Triangle {
    pub positions: [[f32; 3]; 3],
    pub normals: [[f32; 3]; 3],
    pub uvs: [[f32; 2]; 3],
    pub material: usize,
}
#[derive(Debug, Clone, Copy)]
pub enum Wrap {
    Repeat,
    Mirror,
    Clamp,
}
#[derive(Debug, Clone, Copy)]
pub enum Filter {
    Nearest,
    Linear,
}
#[derive(Debug, Clone, Copy)]
pub struct Sampler {
    pub texture: usize,
    pub wrap_u: Wrap,
    pub wrap_v: Wrap,
    pub filter: Filter,
}
#[derive(Debug, Clone, Copy)]
pub struct Texture<'a> {
    pub width: u32,
    pub height: u32,
    pub rgba: &'a [u8],
}
#[derive(Debug, Clone)]
pub struct Material {
    /// Linear factors. Texture color channels are decoded from sRGB before
    /// filtering; alpha and metallic/roughness channels remain linear.
    pub base_color: [f32; 4],
    pub emissive: [f32; 3],
    pub metallic: f32,
    pub roughness: f32,
    pub base_texture: Option<Sampler>,
    pub emissive_texture: Option<Sampler>,
    pub metallic_roughness_texture: Option<Sampler>,
    pub alpha_cutoff: Option<f32>,
    pub double_sided: bool,
}
impl Default for Material {
    fn default() -> Self {
        Self {
            base_color: [1.; 4],
            emissive: [0.; 3],
            metallic: 0.,
            roughness: 1.,
            base_texture: None,
            emissive_texture: None,
            metallic_roughness_texture: None,
            alpha_cutoff: None,
            double_sided: false,
        }
    }
}
#[derive(Debug, Clone, Copy)]
pub enum Environment {
    Constant([f32; 3]),
    /// Matches ordinary environment image orientation: atan2(z,x), acos(y),
    /// after the same y-axis rotation. Images are sRGB RGBA8, LOD zero.
    LatLong {
        texture: Sampler,
        intensity: f32,
        tint: [f32; 3],
        rotation_radians: f32,
    },
}
#[derive(Debug, Clone)]
pub struct DirectionalLight {
    /// Unit direction from a surface toward the light, not ray travel direction.
    pub direction: [f32; 3],
    pub color: [f32; 3],
    pub intensity: f32,
}
#[derive(Debug, Clone)]
pub struct PointLight {
    pub position: [f32; 3],
    pub color: [f32; 3],
    pub intensity: f32,
    pub radius: f32,
}
#[derive(Debug, Clone)]
pub struct Lighting {
    pub environment: Environment,
    pub directional: Vec<DirectionalLight>,
    pub points: Vec<PointLight>,
}
#[derive(Debug, Clone, Copy)]
pub struct Settings {
    pub direction_samples: u32,
    pub sky_samples: u32,
    pub range: f32,
    pub ray_bias: f32,
    pub cpu_budget_bytes: usize,
}
impl Default for Settings {
    fn default() -> Self {
        Self {
            direction_samples: 128,
            sky_samples: 16,
            range: 100.,
            ray_bias: 0.002,
            cpu_budget_bytes: MAX_CPU_BYTES,
        }
    }
}
pub struct BakeInput<'a> {
    pub triangles: &'a [Triangle],
    pub materials: &'a [Material],
    pub textures: &'a [Texture<'a>],
    pub lighting: &'a Lighting,
    pub source: &'a Source,
    pub grid: Grid,
    pub settings: Settings,
}

fn cancelled(check: &dyn Fn() -> bool) -> Result<(), String> {
    if check() {
        Err(CANCELLED.into())
    } else {
        Ok(())
    }
}
fn bounded_rgb(c: [f32; 3], max: f32) -> bool {
    c.iter().all(|v| v.is_finite() && (0. ..=max).contains(v))
}
/// Includes borrowed input residency and all bounded BVH/output allocations.
/// This is admission before allocation, not a measurement of allocator overhead.
pub fn required_cpu_bytes(input: &BakeInput<'_>) -> Result<usize, String> {
    let n = input.grid.probe_count()?;
    let mut bytes = 0_usize;
    let mut add = |count: usize, size: usize| -> Result<(), String> {
        bytes = bytes
            .checked_add(count.checked_mul(size).ok_or(BUDGET)?)
            .ok_or(BUDGET)?;
        Ok(())
    };
    add(input.triangles.len(), std::mem::size_of::<Triangle>())?;
    add(input.triangles.len(), std::mem::size_of::<usize>())?;
    add(
        input.triangles.len().checked_mul(2).ok_or(BUDGET)?,
        geometry::NODE_BYTES,
    )?;
    add(input.materials.len(), std::mem::size_of::<Material>())?;
    add(input.textures.len(), std::mem::size_of::<Texture<'_>>())?;
    for t in input.textures {
        add(t.rgba.len(), 1)?;
    }
    add(
        input.lighting.directional.len(),
        std::mem::size_of::<DirectionalLight>(),
    )?;
    add(
        input.lighting.points.len(),
        std::mem::size_of::<PointLight>(),
    )?;
    add(
        n,
        std::mem::size_of::<[[f32; 3]; 9]>()
            + 64 * std::mem::size_of::<[f32; 2]>()
            + std::mem::size_of::<Vec<[f32; 2]>>()
            + std::mem::size_of::<bool>(),
    )?;
    // The caller's source is borrowed and the result owns an independent copy.
    // Count JSON plus Value overhead conservatively for both copies.
    add(data::encoded_size(input.source)?, 8)?;
    add(1, 8192)?; // traversal stacks, fixed SH/moment accumulators and owner structs
    Ok(bytes)
}
fn validate(input: &BakeInput<'_>, check: &dyn Fn() -> bool) -> Result<usize, String> {
    cancelled(check)?;
    input.source.validate()?;
    let n = input.grid.probe_count()?;
    let s = input.settings;
    if !(64..=512).contains(&s.direction_samples)
        || !(4..=64).contains(&s.sky_samples)
        || !s.range.is_finite()
        || !(0. ..=100000.).contains(&s.range)
        || s.range == 0.
        || !s.ray_bias.is_finite()
        || !(0.00001..=0.1).contains(&s.ray_bias)
        || s.ray_bias * 2. >= s.range
        || s.cpu_budget_bytes == 0
        || s.cpu_budget_bytes > MAX_CPU_BYTES
        || input.lighting.directional.len() > 4
        || input.lighting.points.len() > 64
    {
        return Err(INVALID.into());
    }
    if required_cpu_bytes(input)? > s.cpu_budget_bytes {
        return Err(BUDGET.into());
    }
    for t in input.textures {
        cancelled(check)?;
        let bytes = (t.width as usize)
            .checked_mul(t.height as usize)
            .and_then(|n| n.checked_mul(4))
            .ok_or(BUDGET)?;
        if t.width == 0
            || t.height == 0
            || t.width > 8192
            || t.height > 8192
            || bytes != t.rgba.len()
        {
            return Err(INVALID.into());
        }
    }
    let sampler = |s: Sampler| s.texture < input.textures.len();
    for (i, m) in input.materials.iter().enumerate() {
        if i % 256 == 0 {
            cancelled(check)?;
        }
        if !m
            .base_color
            .iter()
            .all(|v| v.is_finite() && (0. ..=1.).contains(v))
            || !bounded_rgb(m.emissive, 65504.)
            || !m.metallic.is_finite()
            || !(0. ..=1.).contains(&m.metallic)
            || !m.roughness.is_finite()
            || !(0. ..=1.).contains(&m.roughness)
            || [
                m.base_texture,
                m.emissive_texture,
                m.metallic_roughness_texture,
            ]
            .into_iter()
            .flatten()
            .any(|s| !sampler(s))
            || m.alpha_cutoff
                .is_some_and(|c| !c.is_finite() || !(0. ..=1.).contains(&c))
        {
            return Err(INVALID.into());
        }
    }
    for (i, t) in input.triangles.iter().enumerate() {
        if i % 256 == 0 {
            cancelled(check)?;
        }
        if t.material >= input.materials.len()
            || t.positions
                .iter()
                .flatten()
                .any(|v| !v.is_finite() || v.abs() > 100000.)
            || t.normals.iter().any(|v| {
                let v = Vec3::from_array(*v);
                !v.is_finite() || v.length_squared() < 1e-12 || v.length_squared() > 1e12
            })
            || t.uvs
                .iter()
                .flatten()
                .any(|v| !v.is_finite() || v.abs() > 1e6)
        {
            return Err(INVALID.into());
        }
        let [a, b, c] = t.positions.map(Vec3::from_array);
        if (b - a).cross(c - a).length_squared() < 1e-16 {
            return Err("NATIVE_LIGHT_PROBE_DEGENERATE_TRIANGLE".into());
        }
    }
    match &input.lighting.environment {
        Environment::Constant(c) if bounded_rgb(*c, 65504.) => {}
        Environment::LatLong {
            texture,
            intensity,
            tint,
            rotation_radians,
        } if sampler(*texture)
            && intensity.is_finite()
            && (0. ..=8.).contains(intensity)
            && bounded_rgb(*tint, 1.)
            && rotation_radians.is_finite()
            && rotation_radians.abs() <= TAU => {}
        _ => return Err(INVALID.into()),
    }
    for l in &input.lighting.directional {
        let direction = Vec3::from_array(l.direction);
        if !direction.is_finite()
            || (direction.length_squared() - 1.).abs() > 0.001
            || !bounded_rgb(l.color, 65504.)
            || !l.intensity.is_finite()
            || !(0. ..=65504.).contains(&l.intensity)
        {
            return Err(INVALID.into());
        }
    }
    for l in &input.lighting.points {
        if l.position
            .iter()
            .any(|v| !v.is_finite() || v.abs() > 100000.)
            || !bounded_rgb(l.color, 65504.)
            || !l.intensity.is_finite()
            || !(0. ..=65504.).contains(&l.intensity)
            || !l.radius.is_finite()
            || !(0. ..=100000.).contains(&l.radius)
            || l.radius == 0.
        {
            return Err(INVALID.into());
        }
    }
    Ok(n)
}

fn srgb(v: f32) -> f32 {
    if v <= 0.04045 {
        v / 12.92
    } else {
        ((v + 0.055) / 1.055).powf(2.4)
    }
}
fn texel_index(i: i64, size: u32, wrap: Wrap) -> usize {
    let n = size as i64;
    match wrap {
        Wrap::Clamp => i.clamp(0, n - 1) as usize,
        Wrap::Repeat => i.rem_euclid(n) as usize,
        Wrap::Mirror => {
            let x = i.rem_euclid(n * 2);
            if x < n {
                x as usize
            } else {
                (n * 2 - 1 - x) as usize
            }
        }
    }
}
/// Fixed LOD-zero sampling. Mipmap minification is not inferred without a pixel
/// footprint; callers must not silently pass unsupported UV transforms/modes.
fn sample(input: &BakeInput<'_>, sampler: Sampler, uv: Vec2, color: bool) -> [f32; 4] {
    let t = input.textures[sampler.texture];
    let read = |x: i64, y: i64| {
        let x = texel_index(x, t.width, sampler.wrap_u);
        let y = texel_index(y, t.height, sampler.wrap_v);
        let offset = 4 * (x + y * t.width as usize);
        let mut c = [0.; 4];
        for (i, out) in c.iter_mut().enumerate() {
            *out = t.rgba[offset + i] as f32 / 255.;
            if color && i < 3 {
                *out = srgb(*out);
            }
        }
        c
    };
    match sampler.filter {
        Filter::Nearest => read(
            (uv.x * t.width as f32).floor() as i64,
            (uv.y * t.height as f32).floor() as i64,
        ),
        Filter::Linear => {
            let p = uv * Vec2::new(t.width as f32, t.height as f32) - Vec2::splat(0.5);
            let x = p.x.floor() as i64;
            let y = p.y.floor() as i64;
            let f = p - p.floor();
            let a = read(x, y);
            let b = read(x + 1, y);
            let c = read(x, y + 1);
            let d = read(x + 1, y + 1);
            std::array::from_fn(|i| {
                (a[i] * (1. - f.x) + b[i] * f.x) * (1. - f.y)
                    + (c[i] * (1. - f.x) + d[i] * f.x) * f.y
            })
        }
    }
}
fn alpha(input: &BakeInput<'_>, triangle: usize, uv: Vec2) -> bool {
    let m = &input.materials[input.triangles[triangle].material];
    m.alpha_cutoff.is_none_or(|cutoff| {
        let a = m
            .base_texture
            .map_or(1., |s| sample(input, s, uv, false)[3]);
        m.base_color[3] * a >= cutoff
    })
}
fn environment(input: &BakeInput<'_>, direction: Vec3) -> Vec3 {
    match input.lighting.environment {
        Environment::Constant(c) => Vec3::from_array(c),
        Environment::LatLong {
            texture,
            intensity,
            tint,
            rotation_radians,
        } => {
            let (s, c) = rotation_radians.sin_cos();
            let d = Vec3::new(
                c * direction.x - s * direction.z,
                direction.y,
                s * direction.x + c * direction.z,
            );
            let uv = Vec2::new(d.z.atan2(d.x) / TAU + 0.5, d.y.clamp(-1., 1.).acos() / PI);
            let color = sample(input, texture, uv, true);
            Vec3::new(color[0], color[1], color[2]) * Vec3::from_array(tint) * intensity
        }
    }
}
fn material(input: &BakeInput<'_>, id: usize, uv: Vec2) -> (Vec3, Vec3) {
    let m = &input.materials[id];
    let mut albedo = Vec3::new(m.base_color[0], m.base_color[1], m.base_color[2]);
    if let Some(s) = m.base_texture {
        let c = sample(input, s, uv, true);
        albedo *= Vec3::new(c[0], c[1], c[2]);
    }
    let mut emission = Vec3::from_array(m.emissive);
    if let Some(s) = m.emissive_texture {
        let c = sample(input, s, uv, true);
        emission *= Vec3::new(c[0], c[1], c[2]);
    }
    let mut metal = m.metallic;
    if let Some(s) = m.metallic_roughness_texture {
        let c = sample(input, s, uv, false);
        metal *= c[2];
    }
    // Only diffuse transport is baked; roughness belongs to the unchanged live
    // specular path. Metallic surfaces do not become diffuse white reflectors.
    (albedo * (1. - metal), emission)
}
fn sphere_direction(i: u32, count: u32) -> Vec3 {
    let z = 1. - 2. * (i as f32 + 0.5) / count as f32;
    let phi = i as f32 * 2.3999631;
    let r = (1. - z * z).max(0.).sqrt();
    Vec3::new(r * phi.cos(), r * phi.sin(), z)
}
fn cosine_direction(i: u32, count: u32, n: Vec3) -> Vec3 {
    let r = ((i as f32 + 0.5) / count as f32).sqrt();
    let phi = TAU * (i.reverse_bits() as f64 * (1.0 / 4294967296.0)) as f32;
    let up = if n.z.abs() > 0.999 { Vec3::X } else { Vec3::Z };
    let tangent = up.cross(n).normalize();
    (tangent * (r * phi.cos())
        + n.cross(tangent) * (r * phi.sin())
        + n * (1. - r * r).max(0.).sqrt())
    .normalize()
}

fn surface_radiance(
    input: &BakeInput<'_>,
    bvh: &Bvh<'_, '_>,
    ray: Vec3,
    hit: geometry::Hit,
) -> Result<Vec3, String> {
    let t = &input.triangles[hit.triangle];
    let m = &input.materials[t.material];
    // Backfaces still occlude (solid volume); a one-sided material emits and
    // reflects only on its visible side. Double-sided faces orient toward ray.
    if hit.backface && !m.double_sided {
        return Ok(Vec3::ZERO);
    }
    let [a, b, c] = t.positions.map(Vec3::from_array);
    let mut geometric = (b - a).cross(c - a).normalize();
    let mut n = Vec3::from_array(t.normals[0]) * hit.weights[0]
        + Vec3::from_array(t.normals[1]) * hit.weights[1]
        + Vec3::from_array(t.normals[2]) * hit.weights[2];
    if n.length_squared() < 1e-12 {
        return Err(INVALID.into());
    }
    n = n.normalize();
    if n.dot(geometric) < 0. {
        n = -n;
    }
    if geometric.dot(ray) > 0. {
        geometric = -geometric;
        n = -n;
    }
    let p = a * hit.weights[0] + b * hit.weights[1] + c * hit.weights[2];
    let origin = p + geometric * input.settings.ray_bias;
    let (albedo, emission) = material(input, t.material, hit.uv);
    let mut direct = Vec3::ZERO;
    for l in &input.lighting.directional {
        let direction = Vec3::from_array(l.direction);
        let cosine = n.dot(direction).max(0.);
        if cosine > 0.
            && bvh
                .trace(origin, direction, input.settings.range)?
                .is_none()
        {
            direct += Vec3::from_array(l.color) * (l.intensity * cosine / PI);
        }
    }
    for l in &input.lighting.points {
        let delta = Vec3::from_array(l.position) - p;
        let distance = delta.length();
        if distance <= input.settings.ray_bias || distance >= l.radius {
            continue;
        }
        let direction = delta / distance;
        let cosine = n.dot(direction).max(0.);
        // Match the ordinary point attenuation, while testing actual static
        // occlusion on the segment. This is reflected light, not receiver direct.
        if cosine > 0.
            && bvh
                .trace(
                    origin,
                    direction,
                    (distance - input.settings.ray_bias).max(input.settings.ray_bias),
                )?
                .is_none()
        {
            let window = 1. - (distance / l.radius).powi(4);
            let attenuation = window * window / (distance * distance).max(1.);
            direct += Vec3::from_array(l.color) * (l.intensity * attenuation * cosine / PI);
        }
    }
    let mut sky = Vec3::ZERO;
    for i in 0..input.settings.sky_samples {
        let direction = cosine_direction(i, input.settings.sky_samples, n);
        if geometric.dot(direction) > 0.
            && bvh
                .trace(origin, direction, input.settings.range)?
                .is_none()
        {
            sky += environment(input, direction);
        }
    }
    Ok(emission + albedo * (direct + sky / input.settings.sky_samples as f32))
}

pub fn bake(input: &BakeInput<'_>, check: &dyn Fn() -> bool) -> Result<Resource, String> {
    let count = validate(input, check)?;
    let bvh = Bvh::new(input, check)?;
    let mut coefficients = Vec::with_capacity(count);
    let mut moments = Vec::with_capacity(count);
    let mut valid = Vec::with_capacity(count);
    for probe in 0..count {
        cancelled(check)?;
        let origin = Vec3::from_array(input.grid.position(probe));
        let mut sums = [[0_f64; 3]; 9];
        let mut backfaces = 0_u32;
        let mut near = false;
        for i in 0..input.settings.direction_samples {
            let direction = sphere_direction(i, input.settings.direction_samples);
            let radiance = match bvh.trace(origin, direction, input.settings.range)? {
                Some(hit) => {
                    if hit.distance < input.settings.ray_bias * 2. {
                        near = true;
                    }
                    if hit.backface
                        && !input.materials[input.triangles[hit.triangle].material].double_sided
                    {
                        backfaces += 1;
                    }
                    surface_radiance(input, &bvh, direction, hit)?
                }
                None => environment(input, direction),
            };
            if !radiance.is_finite() {
                return Err(INVALID.into());
            }
            let basis = data::sh_basis(direction.to_array());
            for (band, sum) in sums.iter_mut().enumerate() {
                let convolution = if band == 0 {
                    1.
                } else if band < 4 {
                    2. / 3.
                } else {
                    0.25
                };
                let weight = 4. * std::f64::consts::PI / input.settings.direction_samples as f64
                    * convolution;
                for c in 0..3 {
                    sum[c] += radiance[c] as f64 * basis[band] as f64 * weight;
                }
            }
        }
        // This is an explicit conservative validity heuristic, not a closed-mesh
        // inside/outside guarantee: reject near surfaces and predominantly
        // back-facing single-sided geometry. Authors still place usable grids.
        let usable = !near && backfaces <= input.settings.direction_samples / 2;
        valid.push(usable);
        coefficients.push(if usable {
            sums.map(|c| c.map(|v| v as f32))
        } else {
            [[0.; 3]; 9]
        });
        let mut distances = Vec::with_capacity(64);
        for y in 0..8 {
            for x in 0..8 {
                let mut mean = 0_f64;
                let mut second = 0_f64;
                // Four deterministic subtexel directions, including alpha-mask
                // visibility. The GPU uses the same octahedral row order.
                for oy in [0.25, 0.75] {
                    for ox in [0.25, 0.75] {
                        let direction = Vec3::from_array(data::oct_direction([
                            (x as f32 + ox) / 8.,
                            (y as f32 + oy) / 8.,
                        ]));
                        let distance = bvh
                            .trace(origin, direction, input.settings.range)?
                            .map_or(1., |h| h.distance / input.settings.range)
                            .clamp(0., 1.) as f64;
                        mean += distance * 0.25;
                        second += distance * distance * 0.25;
                    }
                }
                distances.push([mean as f32, second as f32]);
            }
        }
        moments.push(distances);
    }
    cancelled(check)?;
    let output = Resource {
        version: data::VERSION.into(),
        baker_version: data::BAKER_VERSION.into(),
        source: input.source.clone(),
        grid: input.grid,
        coefficients,
        visibility: Visibility {
            resolution: data::VISIBILITY_RESOLUTION,
            range: input.settings.range,
            moments,
        },
        valid,
    };
    output.validate()?;
    cancelled(check)?;
    Ok(output)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::Cell;
    fn source() -> Source {
        Source {
            contributors: vec![],
            lighting_hash: "0".repeat(64),
            dependencies: vec![],
        }
    }
    fn lighting(c: [f32; 3]) -> Lighting {
        Lighting {
            environment: Environment::Constant(c),
            directional: vec![],
            points: vec![],
        }
    }
    fn grid() -> Grid {
        Grid {
            origin: [-0.5; 3],
            spacing: [1.; 3],
            counts: [2; 3],
        }
    }
    fn irradiance(c: &[[f32; 3]; 9], normal: [f32; 3]) -> Vec3 {
        let b = data::sh_basis(normal);
        let mut out = Vec3::ZERO;
        for i in 0..9 {
            out += Vec3::from_array(c[i]) * b[i];
        }
        out
    }
    /// Two inward-facing triangles per wall; the normal is derived from their
    /// actual winding, so the closed-room validity check is also exercised.
    fn quad(out: &mut Vec<Triangle>, p: [[f32; 3]; 4], material: usize) {
        for [i, j, k] in [[0, 2, 1], [0, 3, 2]] {
            let normal = (Vec3::from_array(p[j]) - Vec3::from_array(p[i]))
                .cross(Vec3::from_array(p[k]) - Vec3::from_array(p[i]))
                .normalize()
                .to_array();
            out.push(Triangle {
                positions: [p[i], p[j], p[k]],
                normals: [normal; 3],
                uvs: [[0., 0.], [1., 0.], [1., 1.]],
                material,
            });
        }
    }
    fn room() -> Vec<Triangle> {
        let mut v = vec![];
        quad(
            &mut v,
            [
                [-2., -2., -2.],
                [-2., -2., 2.],
                [-2., 2., 2.],
                [-2., 2., -2.],
            ],
            0,
        ); // +x
        quad(
            &mut v,
            [[2., -2., 2.], [2., -2., -2.], [2., 2., -2.], [2., 2., 2.]],
            0,
        ); // -x
        quad(
            &mut v,
            [
                [-2., -2., 2.],
                [-2., -2., -2.],
                [2., -2., -2.],
                [2., -2., 2.],
            ],
            0,
        ); // +y
        quad(
            &mut v,
            [[-2., 2., -2.], [-2., 2., 2.], [2., 2., 2.], [2., 2., -2.]],
            0,
        ); // -y
        quad(
            &mut v,
            [
                [2., -2., -2.],
                [-2., -2., -2.],
                [-2., 2., -2.],
                [2., 2., -2.],
            ],
            0,
        ); // +z
        quad(
            &mut v,
            [[-2., -2., 2.], [2., -2., 2.], [2., 2., 2.], [-2., 2., 2.]],
            0,
        ); // -z
        v
    }
    #[test]
    fn fixed_sky_sh_is_normalized_deterministic_and_does_not_bake_receiver_direct() {
        let source = source();
        let lights = lighting([0.25, 0.5, 0.75]);
        let input = BakeInput {
            triangles: &[],
            materials: &[],
            textures: &[],
            lighting: &lights,
            source: &source,
            grid: grid(),
            settings: Settings::default(),
        };
        let a = bake(&input, &|| false).unwrap();
        let b = bake(&input, &|| false).unwrap();
        assert_eq!(a, b);
        assert!(a.valid.iter().all(|v| *v));
        assert!(
            a.visibility
                .moments
                .iter()
                .flatten()
                .all(|m| *m == [1., 1.])
        );
        for n in [Vec3::X, Vec3::Y, Vec3::Z, -Vec3::X, -Vec3::Y, -Vec3::Z] {
            let result = irradiance(&a.coefficients[0], n.to_array());
            assert!(
                (result - Vec3::new(0.25, 0.5, 0.75)).abs().max_element() < 0.015,
                "{result:?}"
            );
        }
        let mut direct_lights = lights.clone();
        direct_lights.directional.push(DirectionalLight {
            direction: [0., 1., 0.],
            color: [1.; 3],
            intensity: 40.,
        });
        direct_lights.points.push(PointLight {
            position: [0.; 3],
            color: [1.; 3],
            intensity: 40.,
            radius: 10.,
        });
        let input = BakeInput {
            lighting: &direct_lights,
            ..input
        };
        assert_eq!(
            bake(&input, &|| false).unwrap().coefficients,
            a.coefficients,
            "live direct at receiver must not be counted twice"
        );
    }
    #[test]
    fn bvh_occludes_offscreen_sky_and_emission_propagates_directionally() {
        let triangles = room();
        let source = source();
        let lights = lighting([1.; 3]);
        let materials = vec![
            Material::default(),
            Material {
                emissive: [3., 0.2, 0.1],
                ..Material::default()
            },
        ];
        let input = BakeInput {
            triangles: &triangles,
            materials: &materials,
            textures: &[],
            lighting: &lights,
            source: &source,
            grid: grid(),
            settings: Settings::default(),
        };
        let dark = bake(&input, &|| false).unwrap();
        assert!(dark.valid.iter().all(|v| *v));
        assert!(
            dark.coefficients
                .iter()
                .flatten()
                .flatten()
                .all(|v| v.abs() < 1e-6)
        );
        assert!(
            dark.visibility
                .moments
                .iter()
                .flatten()
                .all(|m| m[0] < 0.1 && m[1] >= m[0] * m[0] - 1e-6)
        );
        let mut emissive = triangles.clone();
        emissive[0].material = 1;
        emissive[1].material = 1;
        let lit = bake(
            &BakeInput {
                triangles: &emissive,
                ..input
            },
            &|| false,
        )
        .unwrap();
        let toward = irradiance(&lit.coefficients[0], [-1., 0., 0.]);
        let away = irradiance(&lit.coefficients[0], [1., 0., 0.]);
        assert!(
            toward.x > 0.4 && toward.x > toward.y * 5. && toward.x > away.x + 0.3,
            "{toward:?} {away:?}"
        );
    }
    #[test]
    fn diffuse_one_bounce_uses_lit_surface_color_and_shadow_segments() {
        let source = source();
        let mut triangles = vec![];
        quad(
            &mut triangles,
            [
                [-20., -1., 20.],
                [-20., -1., -20.],
                [20., -1., -20.],
                [20., -1., 20.],
            ],
            0,
        );
        let materials = [Material {
            base_color: [0.8, 0.05, 0.02, 1.],
            ..Material::default()
        }];
        let mut lights = lighting([0.; 3]);
        lights.directional.push(DirectionalLight {
            direction: [0., 1., 0.],
            color: [1.; 3],
            intensity: 3.,
        });
        let input = BakeInput {
            triangles: &triangles,
            materials: &materials,
            textures: &[],
            lighting: &lights,
            source: &source,
            grid: grid(),
            settings: Settings::default(),
        };
        let lit = bake(&input, &|| false).unwrap();
        let reflected = irradiance(&lit.coefficients[0], [0., -1., 0.]);
        assert!(
            reflected.x > 0.4 && reflected.x > reflected.y * 8.,
            "{reflected:?}"
        );
        // A roof above both probe and floor blocks the directional light. Its
        // downward-facing side reflects no direct light, and the sky is black.
        let mut shadowed = triangles.clone();
        quad(
            &mut shadowed,
            [
                [-30., 2., -30.],
                [-30., 2., 30.],
                [30., 2., 30.],
                [30., 2., -30.],
            ],
            0,
        );
        let dark = bake(
            &BakeInput {
                triangles: &shadowed,
                ..input
            },
            &|| false,
        )
        .unwrap();
        assert!(
            dark.coefficients
                .iter()
                .flatten()
                .flatten()
                .all(|v| v.abs() < 1e-5)
        );
        let sky = lighting([1.; 3]);
        let bounced_sky = bake(
            &BakeInput {
                lighting: &sky,
                ..input
            },
            &|| false,
        )
        .unwrap();
        let reflected_sky = irradiance(&bounced_sky.coefficients[0], [0., -1., 0.]);
        assert!(
            reflected_sky.x > reflected_sky.y + 0.3,
            "secondary sky transport must inherit the floor albedo: {reflected_sky:?}"
        );
    }
    #[test]
    fn texture_color_alpha_mask_metalness_and_wrap_are_not_solid_white_fallbacks() {
        let source = source();
        let lights = lighting([1.; 3]);
        let triangles = room();
        let transparent = [128, 64, 32, 0];
        let metallic = [0, 128, 255, 255];
        let textures = [
            Texture {
                width: 1,
                height: 1,
                rgba: &transparent,
            },
            Texture {
                width: 1,
                height: 1,
                rgba: &metallic,
            },
        ];
        let sampler = Sampler {
            texture: 0,
            wrap_u: Wrap::Repeat,
            wrap_v: Wrap::Mirror,
            filter: Filter::Linear,
        };
        let materials = [Material {
            base_texture: Some(sampler),
            alpha_cutoff: Some(0.5),
            ..Material::default()
        }];
        let input = BakeInput {
            triangles: &triangles,
            materials: &materials,
            textures: &textures,
            lighting: &lights,
            source: &source,
            grid: grid(),
            settings: Settings::default(),
        };
        let out = bake(&input, &|| false).unwrap();
        assert!(
            out.visibility
                .moments
                .iter()
                .flatten()
                .all(|m| *m == [1., 1.])
        );
        let rgb = sample(&input, sampler, Vec2::new(-2.3, 4.5), true);
        assert!((rgb[0] - 0.21586053).abs() < 1e-6);
        assert_eq!(rgb[3], 0.);
        let image_sky = Lighting {
            environment: Environment::LatLong {
                texture: sampler,
                intensity: 2.,
                tint: [0.5, 1., 1.],
                rotation_radians: 0.7,
            },
            directional: vec![],
            points: vec![],
        };
        let latlong = BakeInput {
            lighting: &image_sky,
            ..input
        };
        let sampled_sky = environment(&latlong, Vec3::Y);
        assert!((sampled_sky.x - rgb[0]).abs() < 1e-6);
        assert!((sampled_sky.y - rgb[1] * 2.).abs() < 1e-6);
        let metal = [Material {
            metallic: 1.,
            metallic_roughness_texture: Some(Sampler {
                texture: 1,
                ..sampler
            }),
            ..Material::default()
        }];
        let metallic_input = BakeInput {
            materials: &metal,
            ..input
        };
        assert_eq!(material(&metallic_input, 0, Vec2::ZERO).0, Vec3::ZERO);
        let pixels = [255, 0, 0, 255, 0, 0, 255, 255];
        let t = [Texture {
            width: 2,
            height: 1,
            rgba: &pixels,
        }];
        let plain = [Material::default()];
        let input = BakeInput {
            materials: &plain,
            textures: &t,
            ..metallic_input
        };
        let nearest = Sampler {
            filter: Filter::Nearest,
            wrap_u: Wrap::Clamp,
            ..sampler
        };
        assert_eq!(
            sample(&input, nearest, Vec2::new(-1., 0.), true),
            [1., 0., 0., 1.]
        );
        assert_eq!(
            sample(
                &input,
                Sampler {
                    wrap_u: Wrap::Repeat,
                    ..nearest
                },
                Vec2::new(-0.25, 0.),
                true
            ),
            [0., 0., 1., 1.]
        );
        assert_eq!(
            sample(
                &input,
                Sampler {
                    wrap_u: Wrap::Mirror,
                    ..nearest
                },
                Vec2::new(1.25, 0.),
                true
            ),
            [0., 0., 1., 1.]
        );
    }
    #[test]
    fn cpu_budget_cancellation_and_bad_inputs_fail_without_partial_result() {
        let source = source();
        let lights = lighting([0.1; 3]);
        let triangles = room();
        let materials = [Material::default()];
        let mut input = BakeInput {
            triangles: &triangles,
            materials: &materials,
            textures: &[],
            lighting: &lights,
            source: &source,
            grid: grid(),
            settings: Settings::default(),
        };
        let needed = required_cpu_bytes(&input).unwrap();
        input.settings.cpu_budget_bytes = needed - 1;
        assert_eq!(bake(&input, &|| false).unwrap_err(), BUDGET);
        input.settings.cpu_budget_bytes = needed;
        assert!(bake(&input, &|| false).is_ok());
        let calls = Cell::new(0);
        let cancel = || {
            calls.set(calls.get() + 1);
            calls.get() > 100
        };
        assert_eq!(bake(&input, &cancel).unwrap_err(), CANCELLED);
        assert!(calls.get() > 100);
        let mut bad = triangles.clone();
        bad[0].material = 100;
        assert_eq!(
            bake(
                &BakeInput {
                    triangles: &bad,
                    ..input
                },
                &|| false
            )
            .unwrap_err(),
            INVALID
        );
        input.settings.direction_samples = 513;
        assert_eq!(bake(&input, &|| false).unwrap_err(), INVALID);
    }
    #[test]
    fn shared_triangle_edge_is_closed_without_filling_real_geometry_gaps() {
        let source = source();
        let lights = lighting([1.; 3]);
        let triangles = room();
        let materials = [Material::default()];
        let input = BakeInput {
            triangles: &triangles,
            materials: &materials,
            textures: &[],
            lighting: &lights,
            source: &source,
            grid: grid(),
            settings: Settings::default(),
        };
        let check = || false;
        let bvh = Bvh::new(&input, &check).unwrap();
        let origin = Vec3::new(0.5, -0.5, -0.5);
        // The original f32 Moller-Trumbore path rejected both wall triangles:
        // triangle 10 had v=-1.67e-8, triangle 11 had u=-3.35e-8.
        let direction = Vec3::from_array(data::oct_direction([2.75 / 8., 3.75 / 8.]));
        let hit = bvh.trace(origin, direction, 100.).unwrap().unwrap();
        assert!(matches!(hit.triangle, 10 | 11));
        assert!((hit.distance - 2.5 / direction.z).abs() < 1e-6);
        assert!((hit.distance - 2.806243).abs() < 1e-6);
        assert!(!hit.backface);
        assert!(hit.weights.iter().all(|w| *w >= 0. && *w <= 1.));
        assert!((hit.weights.iter().sum::<f32>() - 1.).abs() < 1e-6);

        let mut separated = vec![];
        quad(
            &mut separated,
            [[-1., -1., 0.], [1., -1., 0.], [1., 1., 0.], [-1., 1., 0.]],
            0,
        );
        for (i, triangle) in separated.iter_mut().enumerate() {
            let offset = if i == 0 { 0.00001 } else { -0.00001 };
            for vertex in &mut triangle.positions {
                vertex[0] += offset;
                vertex[1] -= offset;
            }
        }
        let separated_input = BakeInput {
            triangles: &separated,
            ..input
        };
        let separated_bvh = Bvh::new(&separated_input, &check).unwrap();
        assert!(
            separated_bvh
                .trace(-Vec3::Z, Vec3::Z, 100.)
                .unwrap()
                .is_none()
        );
        let solid = separated_bvh
            .trace(Vec3::new(0.5, -0.5, -1.), Vec3::Z, 100.)
            .unwrap()
            .unwrap();
        assert_eq!(solid.distance, 1.);
        assert!(!solid.backface);
    }
}
