//! Bounded, device-free linear HDR capture data. Authored capture boxes and
//! source identities survive rebuilding; pixels are disposable derived data.
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{collections::BTreeSet, io::Write};

pub use super::light_probe_data::Contributor;
pub const VERSION: &str = "native-reflection-probes-resource/1";
pub const BAKER_VERSION: &str = "reflection-capture-gpu/1";
pub const MAX_FILE_BYTES: usize = 8 * 1024 * 1024;
pub const MAX_PROBES: usize = 4;
pub const RESOLUTION: u32 = 64;
pub const MIP_COUNT: u32 = 7;
pub const HALF_VALUES_PER_PROBE: usize = 131_064;
pub const BYTES_PER_PROBE: usize = HALF_VALUES_PER_PROBE * 2;
const INVALID: &str = "NATIVE_REFLECTION_PROBES_INVALID";
const BUDGET: &str = "NATIVE_REFLECTION_PROBES_BUDGET_EXCEEDED";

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
        crate::static_mesh_gpu::validate_hash(&self.lighting_hash)?;
        let mut ids = BTreeSet::new();
        for c in &self.contributors {
            if c.id.is_empty() || c.id.len() > 512 || !ids.insert(&c.id) {
                return Err(INVALID.into());
            }
            crate::static_mesh_gpu::validate_hash(&c.signature)?;
        }
        let mut ids = BTreeSet::new();
        for d in &self.dependencies {
            validate_dependency(d)?;
            if !ids.insert(d["id"].as_str().ok_or(INVALID)?) {
                return Err(INVALID.into());
            }
        }
        encoded_size(self)?;
        Ok(())
    }
}

pub fn validate_dependency(value: &Value) -> Result<(), String> {
    match value["kind"].as_str() {
        Some("image") => crate::native_material_selected::image(value),
        Some("light-probes") => crate::native_light_probes::validate_reference(value),
        Some("mesh") => {
            let fields = value.as_object().ok_or(INVALID)?;
            if fields.keys().any(|k| {
                !matches!(
                    k.as_str(),
                    "id" | "kind" | "projectPath" | "sourceHash" | "derivedHash" | "variant"
                )
            }) || !value["id"]
                .as_str()
                .is_some_and(|s| s.len() <= 256 && ai_game_core::semantic_id(s))
            {
                return Err(INVALID.into());
            }
            if let Some(v) = value.get("variant") {
                if !v.as_str().is_some_and(|s| s.len() <= 256) {
                    return Err(INVALID.into());
                }
            }
            let path = value["projectPath"].as_str().ok_or(INVALID)?;
            if path.len() > 1024
                || path
                    .chars()
                    .any(|c| c.is_control() || matches!(c, '\\' | ':'))
                || path.split('/').any(|s| matches!(s, "" | "." | ".."))
            {
                return Err(INVALID.into());
            }
            crate::static_mesh_gpu::validate_hash(value["sourceHash"].as_str().ok_or(INVALID)?)?;
            let hash = crate::static_mesh_gpu::artifact_hash(Some(value))?.ok_or(INVALID)?;
            crate::static_mesh_gpu::versioned_key(path, &hash)?;
            Ok(())
        }
        _ => Err(INVALID.into()),
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct Probe {
    pub id: String,
    pub capture_position: [f32; 3],
    pub box_min: [f32; 3],
    pub box_max: [f32; 3],
    pub blend_distance: f32,
    pub intensity: f32,
    pub rgba16: Vec<u16>,
}
impl Probe {
    pub fn validate_settings(&self) -> Result<(), String> {
        if self.id.len() > 256
            || !ai_game_core::semantic_id(&self.id)
            || !self.blend_distance.is_finite()
            || self.blend_distance <= 0.
            || !self.intensity.is_finite()
            || !(0. ..=4.).contains(&self.intensity)
        {
            return Err(INVALID.into());
        }
        for i in 0..3 {
            if [self.capture_position[i], self.box_min[i], self.box_max[i]]
                .iter()
                .any(|v| !v.is_finite() || v.abs() > 100_000.)
                || self.box_min[i] >= self.capture_position[i]
                || self.capture_position[i] >= self.box_max[i]
                || self.blend_distance > (self.box_max[i] - self.box_min[i]) * 0.5
            {
                return Err(INVALID.into());
            }
        }
        Ok(())
    }
    fn validate(&self) -> Result<(), String> {
        self.validate_settings()?;
        if self.rgba16.len() != HALF_VALUES_PER_PROBE {
            return Err(INVALID.into());
        }
        for pixel in self.rgba16.chunks_exact(4) {
            for (channel, &half) in pixel.iter().enumerate() {
                // All exponent bits set are Inf/NaN. Positive finite half bits
                // have monotonically increasing values; 0x3c00 is exactly 1.
                if half & 0x7c00 == 0x7c00
                    || (half & 0x8000 != 0 && half & 0x7fff != 0)
                    || (channel == 3 && half & 0x7fff > 0x3c00)
                {
                    return Err(INVALID.into());
                }
            }
        }
        Ok(())
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct Resource {
    pub version: String,
    pub baker_version: String,
    pub source: Source,
    pub resolution: u32,
    pub mip_count: u32,
    pub layout: String,
    pub probes: Vec<Probe>,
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
        if self.probes.is_empty() || self.probes.len() > MAX_PROBES {
            return Err(BUDGET.into());
        }
        self.probes
            .len()
            .checked_mul(BYTES_PER_PROBE)
            .ok_or_else(|| BUDGET.into())
    }
    pub fn cpu_bytes(&self) -> Result<usize, String> {
        let mut bytes = std::mem::size_of::<Self>()
            + self.probes.capacity() * std::mem::size_of::<Probe>()
            + self.version.capacity()
            + self.baker_version.capacity()
            + self.layout.capacity();
        bytes += crate::input_charge::value_bytes(
            &serde_json::to_value(&self.source).map_err(|_| INVALID)?,
            MAX_FILE_BYTES,
        )?;
        for p in &self.probes {
            bytes = bytes
                .checked_add(p.rgba16.capacity().checked_mul(2).ok_or(BUDGET)? + p.id.capacity())
                .ok_or(BUDGET)?;
        }
        if bytes > MAX_FILE_BYTES {
            return Err(BUDGET.into());
        }
        Ok(bytes)
    }
    pub fn validate(&self) -> Result<(), String> {
        if self.version != VERSION || self.baker_version != BAKER_VERSION {
            return Err("NATIVE_REFLECTION_PROBES_VERSION_UNSUPPORTED".into());
        }
        if self.resolution != RESOLUTION
            || self.mip_count != MIP_COUNT
            || self.layout != "mip-face-row-rgba16"
        {
            return Err(INVALID.into());
        }
        self.gpu_bytes()?;
        self.source.validate()?;
        let mut ids = BTreeSet::new();
        for p in &self.probes {
            if !ids.insert(&p.id) {
                return Err(INVALID.into());
            }
            p.validate()?;
        }
        self.cpu_bytes()?;
        encoded_size(self)?;
        Ok(())
    }
}
pub fn encoded_size(value: &impl Serialize) -> Result<usize, String> {
    struct Counter(usize);
    impl Write for Counter {
        fn write(&mut self, b: &[u8]) -> std::io::Result<usize> {
            self.0 = self
                .0
                .checked_add(b.len())
                .ok_or_else(|| std::io::Error::other(BUDGET))?;
            if self.0 > MAX_FILE_BYTES {
                return Err(std::io::Error::other(BUDGET));
            }
            Ok(b.len())
        }
        fn flush(&mut self) -> std::io::Result<()> {
            Ok(())
        }
    }
    let mut out = Counter(0);
    serde_json::to_writer(&mut out, value).map_err(|_| BUDGET)?;
    Ok(out.0)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn mesh_dependency_paths_are_confined_before_cache_admission() {
        let reference = serde_json::json!({"id":"mesh:wall","kind":"mesh",
            "projectPath":"assets/wall.glb","sourceHash":"a".repeat(64),
            "derivedHash":"b".repeat(64),"variant":"render"});
        validate_dependency(&reference).unwrap();
        for path in [
            "../wall.glb",
            "/wall.glb",
            "assets//wall.glb",
            "assets/./wall.glb",
            "assets/../wall.glb",
            "C:/wall.glb",
            "assets\\wall.glb",
            "assets/\nwall.glb",
        ] {
            let mut bad = reference.clone();
            bad["projectPath"] = serde_json::json!(path);
            assert_eq!(validate_dependency(&bad).unwrap_err(), INVALID, "{path:?}");
        }
        let mut bad = reference;
        bad["projectPath"] = serde_json::json!(format!("{}.glb", "x".repeat(1024)));
        assert_eq!(validate_dependency(&bad).unwrap_err(), INVALID);
    }
    fn resource() -> Resource {
        Resource {
            version: VERSION.into(),
            baker_version: BAKER_VERSION.into(),
            source: Source {
                contributors: vec![],
                lighting_hash: "a".repeat(64),
                dependencies: vec![],
            },
            resolution: RESOLUTION,
            mip_count: MIP_COUNT,
            layout: "mip-face-row-rgba16".into(),
            probes: vec![Probe {
                id: "probe:room".into(),
                capture_position: [0.; 3],
                box_min: [-2.; 3],
                box_max: [2.; 3],
                blend_distance: 1.,
                intensity: 1.,
                rgba16: vec![0x3c00; HALF_VALUES_PER_PROBE],
            }],
        }
    }
    #[test]
    fn bounded_linear_hdr_keeps_overbright_values_and_rejects_invalid_half_boxes() {
        let mut data = resource();
        data.probes[0].rgba16[0] = 0x4800;
        let encoded = serde_json::to_vec(&data).unwrap();
        assert_eq!(Resource::parse(&encoded).unwrap(), data);
        assert_eq!(data.gpu_bytes().unwrap(), 262128);
        for (index, value) in [(0, 0x7c00), (0, 0x7fff), (0, 0xbc00), (3, 0x4000)] {
            let mut bad = data.clone();
            bad.probes[0].rgba16[index] = value;
            assert!(bad.validate().is_err());
        }
        for i in 0..3 {
            let mut bad = data.clone();
            bad.probes[0].capture_position[i] = 2.;
            assert!(bad.validate().is_err());
        }
        let mut bad = data.clone();
        bad.probes[0].blend_distance = 3.;
        assert!(bad.validate().is_err());
        let mut bad = data.clone();
        bad.probes[0].rgba16.pop();
        assert!(bad.validate().is_err());
        let mut bad = data.clone();
        bad.probes = vec![data.probes[0].clone(); 5];
        assert!(bad.validate().is_err());
    }
}
