//! Explicit selected save envelope. Old single/region formats retain their original rules.
use crate::*;
use sha2::{Digest, Sha256};
#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Extended {
    version: String,
    map_hash: Option<String>,
    avoidance: Option<AvoidanceConfig>,
    base: String,
}
fn map_hash(map: &Option<Map2d>) -> Result<Option<String>> {
    map.as_ref()
        .map(|m| {
            serde_json::to_vec(m)
                .map(|bytes| format!("{:x}", Sha256::digest(bytes)))
                .map_err(|_| Error::new("NAV_SAVE_INVALID"))
        })
        .transpose()
}
impl World {
    pub fn save_selected(&self) -> Result<Vec<u8>> {
        self.save_extended()
    }
    pub(super) fn save_extended(&self) -> Result<Vec<u8>> {
        let e = Extended {
            version: "native-navigation-selected-save/1".into(),
            map_hash: map_hash(&self.planar)?,
            avoidance: self.avoidance_config(),
            base: String::from_utf8(self.save_base()?)
                .map_err(|_| Error::new("NAV_SAVE_INVALID"))?,
        };
        let bytes = serde_json::to_vec(&e).map_err(|_| Error::new("NAV_SAVE_INVALID"))?;
        if bytes.len() > 524_288 {
            return Err(Error::new("NAV_SAVE_LIMIT"));
        }
        Ok(bytes)
    }
    pub fn restore_selected(
        id: &str,
        geometry: Option<&Geometry>,
        regions: Option<RegionSource>,
        map: Option<Map2d>,
        config: Config,
        agents: Vec<String>,
        avoidance: Option<AvoidanceConfig>,
        bytes: &[u8],
    ) -> Result<Self> {
        if bytes.len() > 524_288 {
            return Err(Error::new("NAV_SAVE_LIMIT"));
        }
        let e: Extended =
            serde_json::from_slice(bytes).map_err(|_| Error::new("NAV_SAVE_INVALID"))?;
        if e.version != "native-navigation-selected-save/1"
            || e.map_hash != map_hash(&map)?
            || e.avoidance != avoidance
            || [geometry.is_some(), regions.is_some(), map.is_some()]
                .into_iter()
                .filter(|v| *v)
                .count()
                != 1
        {
            return Err(Error::new("NAV_SAVE_SOURCE"));
        }
        let mut world = if let Some(m) = &map {
            Self::restore(id, &m.geometry()?, config, agents, e.base.as_bytes())?
        } else if let Some(r) = regions {
            Self::restore_regions(id, r, config, agents, e.base.as_bytes())?
        } else {
            Self::restore(
                id,
                geometry.expect("selected"),
                config,
                agents,
                e.base.as_bytes(),
            )?
        };
        if map.is_some()
            && world.agents.values().any(|a| {
                a.task
                    .as_ref()
                    .is_some_and(|t| t.start[1] != 0. || t.target[1] != 0.)
            })
        {
            return Err(Error::new("NAV_SAVE_INVALID"));
        }
        world.planar = map;
        if let Some(c) = avoidance {
            c.validate(config.radius)?;
            world.avoidance = Some(avoidance::Context::new(c));
        }
        Ok(world)
    }
}
