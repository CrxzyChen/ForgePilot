//! Device-free, versioned static irradiance data. Resource ownership and source
//! dependency resolution remain with the caller; this module validates bytes.
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::BTreeSet;
use std::io::Write;

pub const VERSION: &str = "native-light-probes-resource/1";
pub const BAKER_VERSION: &str = "light-probes-cpu/1";
pub const MAX_FILE_BYTES: usize = 4 * 1024 * 1024;
pub const MAX_GPU_BYTES: usize = 1024 * 1024;
pub const MAX_PROBES: usize = 512;
pub const VISIBILITY_RESOLUTION: u32 = 8;
pub const GPU_HEADER_BYTES: usize = 64;
pub const GPU_PROBE_BYTES: usize = 672;
const INVALID: &str = "NATIVE_LIGHT_PROBES_INVALID";
const BUDGET: &str = "NATIVE_LIGHT_PROBES_BUDGET_EXCEEDED";

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct Contributor {
    pub id: String,
    pub signature: String,
}
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct Source {
    pub contributors: Vec<Contributor>,
    pub lighting_hash: String,
    pub dependencies: Vec<Value>,
}
impl Source {
    pub fn validate(&self) -> Result<(), String> {
        if self.contributors.len() > 1024 || self.dependencies.len() > 128 {
            return Err(BUDGET.into());
        }
        let hash = |s: &str| {
            s.len() == 64
                && s.bytes()
                    .all(|c| c.is_ascii_digit() || (b'a'..=b'f').contains(&c))
        };
        let mut ids = BTreeSet::new();
        if !hash(&self.lighting_hash)
            || self.contributors.iter().any(|c| {
                c.id.is_empty() || c.id.len() > 512 || !hash(&c.signature) || !ids.insert(&c.id)
            })
            || self
                .dependencies
                .iter()
                .any(|d| !d.is_object() || !matches!(d["kind"].as_str(), Some("mesh" | "image")))
        {
            return Err(INVALID.into());
        }
        // Exact version/path/hash admission of references is deliberately shared
        // with the resource catalogue, rather than duplicated in this codec.
        encoded_size(self)?;
        Ok(())
    }
}
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Grid {
    pub origin: [f32; 3],
    pub spacing: [f32; 3],
    pub counts: [u32; 3],
}
impl Grid {
    pub fn probe_count(&self) -> Result<usize, String> {
        let mut count = 1_usize;
        for axis in 0..3 {
            if !self.origin[axis].is_finite()
                || self.origin[axis].abs() > 100_000.
                || !self.spacing[axis].is_finite()
                || !(0.1..=100.).contains(&self.spacing[axis])
                || !(2..=16).contains(&self.counts[axis])
            {
                return Err(INVALID.into());
            }
            let end = self.origin[axis] as f64
                + self.spacing[axis] as f64 * (self.counts[axis] - 1) as f64;
            if end.abs() > 100_000. {
                return Err(INVALID.into());
            }
            count = count
                .checked_mul(self.counts[axis] as usize)
                .ok_or(BUDGET)?;
        }
        if count > MAX_PROBES {
            return Err(BUDGET.into());
        }
        Ok(count)
    }
    /// Call after admission; file order is x + nx * (y + ny * z).
    pub fn position(&self, index: usize) -> [f32; 3] {
        let x = index % self.counts[0] as usize;
        let y = (index / self.counts[0] as usize) % self.counts[1] as usize;
        let z = index / (self.counts[0] * self.counts[1]) as usize;
        [
            self.origin[0] + x as f32 * self.spacing[0],
            self.origin[1] + y as f32 * self.spacing[1],
            self.origin[2] + z as f32 * self.spacing[2],
        ]
    }
}
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Visibility {
    pub resolution: u32,
    pub range: f32,
    pub moments: Vec<Vec<[f32; 2]>>,
}
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct Resource {
    pub version: String,
    pub baker_version: String,
    pub source: Source,
    pub grid: Grid,
    pub coefficients: Vec<[[f32; 3]; 9]>,
    pub visibility: Visibility,
    pub valid: Vec<bool>,
}
impl Resource {
    pub fn parse(bytes: &[u8]) -> Result<Self, String> {
        if bytes.len() > MAX_FILE_BYTES {
            return Err(BUDGET.into());
        }
        let result: Self = serde_json::from_slice(bytes).map_err(|_| INVALID)?;
        result.validate()?;
        Ok(result)
    }
    pub fn gpu_bytes(&self) -> Result<usize, String> {
        let count = self.grid.probe_count()?;
        let bytes = count
            .checked_mul(GPU_PROBE_BYTES)
            .and_then(|n| n.checked_add(GPU_HEADER_BYTES))
            .ok_or(BUDGET)?;
        if bytes > MAX_GPU_BYTES {
            return Err(BUDGET.into());
        }
        Ok(bytes)
    }
    pub fn validate(&self) -> Result<(), String> {
        if self.version != VERSION || self.baker_version != BAKER_VERSION {
            return Err("NATIVE_LIGHT_PROBES_VERSION_UNSUPPORTED".into());
        }
        self.source.validate()?;
        let count = self.grid.probe_count()?;
        self.gpu_bytes()?;
        if self.coefficients.len() != count
            || self.valid.len() != count
            || self.visibility.moments.len() != count
            || self.visibility.resolution != VISIBILITY_RESOLUTION
            || !self.visibility.range.is_finite()
            || !(0. ..=100_000.).contains(&self.visibility.range)
            || self.visibility.range == 0.
            || self
                .coefficients
                .iter()
                .flatten()
                .flatten()
                .any(|v| !v.is_finite() || v.abs() > 65504.)
            || self.visibility.moments.iter().any(|probe| {
                probe.len() != 64
                    || probe.iter().any(|m| {
                        !m[0].is_finite() || !m[1].is_finite()
                        || !(0. ..=1.).contains(&m[0]) || !(0. ..=1.).contains(&m[1])
                        // Only floating point round-off is tolerated; this is
                        // not a general variance clamp of malformed input.
                        || m[1] + 1e-6 < m[0] * m[0]
                    })
            })
        {
            return Err(INVALID.into());
        }
        encoded_size(self)?;
        Ok(())
    }
}

/// Bounds serialized output without allocating another complete JSON document.
pub fn encoded_size(value: &impl Serialize) -> Result<usize, String> {
    struct Count(usize);
    impl Write for Count {
        fn write(&mut self, bytes: &[u8]) -> std::io::Result<usize> {
            self.0 = self
                .0
                .checked_add(bytes.len())
                .ok_or_else(|| std::io::Error::other(BUDGET))?;
            if self.0 > MAX_FILE_BYTES {
                return Err(std::io::Error::other(BUDGET));
            }
            Ok(bytes.len())
        }
        fn flush(&mut self) -> std::io::Result<()> {
            Ok(())
        }
    }
    let mut out = Count(0);
    serde_json::to_writer(&mut out, value).map_err(|_| BUDGET.to_owned())?;
    Ok(out.0)
}

/// Orthonormal real L2 basis. The shader must use this exact ordering.
pub fn sh_basis(d: [f32; 3]) -> [f32; 9] {
    let [x, y, z] = d;
    [
        0.2820948,
        0.48860252 * y,
        0.48860252 * z,
        0.48860252 * x,
        1.0925485 * x * y,
        1.0925485 * y * z,
        0.31539157 * (3. * z * z - 1.),
        1.0925485 * x * z,
        0.54627424 * (x * x - y * y),
    ]
}
/// Inverse of GPU oct encoding xy/L1, lower-z fold, then *0.5+0.5.
pub fn oct_direction(uv: [f32; 2]) -> [f32; 3] {
    let mut d = glam::Vec3::new(uv[0] * 2. - 1., uv[1] * 2. - 1., 0.);
    d.z = 1. - d.x.abs() - d.y.abs();
    if d.z < 0. {
        let x = d.x;
        d.x = (1. - d.y.abs()) * if x >= 0. { 1. } else { -1. };
        d.y = (1. - x.abs()) * if d.y >= 0. { 1. } else { -1. };
    }
    d.normalize().to_array()
}

#[cfg(test)]
mod tests {
    use super::*;
    pub(super) fn source() -> Source {
        Source {
            contributors: vec![],
            lighting_hash: "0".repeat(64),
            dependencies: vec![],
        }
    }
    fn resource() -> Resource {
        Resource {
            version: VERSION.into(),
            baker_version: BAKER_VERSION.into(),
            source: source(),
            grid: Grid {
                origin: [0.; 3],
                spacing: [1.; 3],
                counts: [2; 3],
            },
            coefficients: vec![[[0.; 3]; 9]; 8],
            visibility: Visibility {
                resolution: 8,
                range: 10.,
                moments: vec![vec![[1., 1.]; 64]; 8],
            },
            valid: vec![true; 8],
        }
    }
    #[test]
    fn resource_roundtrip_rejects_malformed_moments_versions_and_dimensions() {
        let r = resource();
        let bytes = serde_json::to_vec(&r).unwrap();
        assert_eq!(Resource::parse(&bytes).unwrap(), r);
        assert_eq!(r.gpu_bytes().unwrap(), 64 + 8 * 672);
        let mut bad = r.clone();
        bad.visibility.moments[0][0] = [0.9, 0.1];
        assert!(bad.validate().is_err());
        bad = r.clone();
        bad.visibility.moments[0].pop();
        assert!(bad.validate().is_err());
        bad = r.clone();
        bad.coefficients[0][0][0] = f32::NAN;
        assert!(bad.validate().is_err());
        bad = r.clone();
        bad.baker_version = "future".into();
        assert!(bad.validate().is_err());
        let mut unknown = serde_json::to_value(&r).unwrap();
        unknown["unknown"] = true.into();
        assert!(Resource::parse(&serde_json::to_vec(&unknown).unwrap()).is_err());
    }
    #[test]
    fn grid_and_serialized_budget_are_admitted_before_use() {
        let mut r = resource();
        r.grid.counts = [8; 3];
        assert_eq!(r.grid.probe_count().unwrap(), 512);
        r.grid.counts = [9, 8, 8];
        assert!(r.grid.probe_count().is_err());
        r.grid.counts = [2; 3];
        r.grid.origin[0] = 100000.;
        assert!(r.grid.probe_count().is_err());
        assert!(Resource::parse(&vec![b' '; MAX_FILE_BYTES + 1]).is_err());
        r = resource();
        r.source
            .dependencies
            .push(serde_json::json!({"kind":"image","data":"x".repeat(MAX_FILE_BYTES)}));
        assert_eq!(r.validate().unwrap_err(), BUDGET);
    }
}
