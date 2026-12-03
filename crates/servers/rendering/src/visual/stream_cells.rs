//! Static presentation/resource residency. Never mutates the authoritative world.
use ai_game_core::ComponentData;
use serde_json::{Value, json};
use std::collections::{BTreeMap, BTreeSet};
pub const TYPE: &str = "render:stream-cell";
const INVALID: &str = "NATIVE_STREAM_CELL_INVALID";
#[derive(Clone, PartialEq)]
struct Definition {
    cell: String,
    min: [f64; 3],
    max: [f64; 3],
    load: f64,
    unload: f64,
}
fn point(v: &Value) -> Result<[f64; 3], String> {
    let o = v.as_object().filter(|v| v.len() == 3).ok_or(INVALID)?;
    let mut p = [0.; 3];
    for (i, k) in ["x", "y", "z"].iter().enumerate() {
        p[i] = o
            .get(*k)
            .and_then(Value::as_f64)
            .filter(|n| n.is_finite() && n.abs() <= 100000.)
            .ok_or(INVALID)?;
    }
    Ok(p)
}
fn semantic(v: &Value) -> Result<String, String> {
    let s = v
        .as_str()
        .filter(|s| {
            !s.is_empty()
                && s.len() <= 160
                && s.as_bytes()[0].is_ascii_alphanumeric()
                && s.bytes()
                    .all(|c| c.is_ascii_alphanumeric() || b":._/-".contains(&c))
        })
        .ok_or(INVALID)?;
    Ok(s.into())
}
fn source(
    values: &BTreeMap<String, ComponentData>,
) -> Result<Option<(&ComponentData, Definition)>, String> {
    let rows = values
        .values()
        .filter(|c| c.component_type.as_deref() == Some(TYPE))
        .collect::<Vec<_>>();
    if rows.is_empty() {
        return Ok(None);
    }
    if rows.len() != 1 {
        return Err(INVALID.into());
    }
    let c = rows[0];
    let v = &c.value;
    if v.as_object().is_none_or(|o| o.len() != 6) || v["version"] != "native-static-stream-cell/1" {
        return Err(INVALID.into());
    }
    let min = point(&v["min"])?;
    let max = point(&v["max"])?;
    let load = v["loadDistance"]
        .as_f64()
        .filter(|n| n.is_finite() && *n >= 1. && *n <= 100000.)
        .ok_or(INVALID)?;
    let unload = v["unloadDistance"]
        .as_f64()
        .filter(|n| n.is_finite() && *n > load && *n <= 100000.)
        .ok_or(INVALID)?;
    if (0..3).any(|i| min[i] >= max[i])
        || values
            .values()
            .filter(|c| c.enabled && c.component_type.as_deref() == Some("render:mesh3d"))
            .count()
            != 1
        || values.values().any(|c| {
            c.component_type.as_deref().is_some_and(|t| {
                t.starts_with("animation:")
                    || matches!(
                        t,
                        "render:animation"
                            | "render:burst3d"
                            | "render:mesh-variants"
                            | "render:water-interaction"
                            | "terrain:surface"
                            | "render:point-light"
                            | "render:directional-light"
                            | "render:camera3d"
                    )
            })
        })
    {
        return Err(INVALID.into());
    }
    Ok(Some((
        c,
        Definition {
            cell: semantic(&v["cell"])?,
            min,
            max,
            load,
            unload,
        },
    )))
}
pub fn validate_descriptor(registry: &Value) -> Result<(), String> {
    let expected: Value = serde_json::from_str(include_str!(
        "../../../../../schemas/native-stream-cell-component.json"
    ))
    .map_err(|_| INVALID)?;
    for row in registry["components"]
        .as_array()
        .ok_or(INVALID)?
        .iter()
        .filter(|r| r["type"] == TYPE)
    {
        let fields = row["fields"].as_array().ok_or(INVALID)?;
        let wanted = expected["fields"].as_array().unwrap();
        if fields.len() != wanted.len()
            || wanted
                .iter()
                .any(|f| fields.iter().filter(|r| *r == f).count() != 1)
        {
            return Err(format!("{INVALID}: descriptor"));
        }
    }
    Ok(())
}
pub fn marker(draw: &Value) -> Result<Option<String>, String> {
    let Some(v) = draw.get("streamCell") else {
        return Ok(None);
    };
    if v.as_object().is_none_or(|o| o.len() != 2)
        || v["version"] != "native-static-stream-cell/1"
        || draw["primitive"] != "mesh3d"
        || draw["space"] != "3d"
        || draw.get("animation").is_some()
    {
        return Err(INVALID.into());
    }
    Ok(Some(semantic(&v["cell"])?))
}
struct Cell {
    definition: Definition,
    members: usize,
}
fn cell_bytes(definition: &Definition) -> usize {
    // Both the map key and the definition own a cell ID. Keep map/node overhead
    // charged under the existing preparation budget, independent of membership.
    2 * definition.cell.len() + std::mem::size_of::<(String, Cell)>() + 128
}
#[derive(Default)]
pub struct Cells {
    bindings: BTreeMap<String, String>,
    definitions: BTreeMap<String, Cell>,
    resident: BTreeSet<String>,
    camera: Option<[f64; 3]>,
    dirty: bool,
    entered: u64,
    left: u64,
    base_bytes: usize,
    observation: Value,
}
impl Cells {
    pub fn bytes(&self) -> usize {
        self.base_bytes + self.resident.iter().map(|id| id.len() + 64).sum::<usize>()
    }
    pub fn admit(
        &mut self,
        id: &str,
        metadata: Option<&Value>,
        values: &BTreeMap<String, ComponentData>,
    ) -> Result<(), String> {
        let definition = source(values)?;
        let next = definition
            .filter(|(c, _)| c.enabled && metadata.is_some_and(|m| m["enabled"] != false))
            .map(|(_, d)| d);
        let previous = self.bindings.get(id);
        if match (&next, previous) {
            (None, None) => true,
            (Some(next), Some(cell)) => self.definitions[cell].definition == *next,
            _ => false,
        } {
            return Ok(());
        }
        if let Some(d) = &next {
            if let Some(existing) = self.definitions.get(&d.cell) {
                let other_members = existing.members - usize::from(previous == Some(&d.cell));
                if other_members > 0 && existing.definition != *d {
                    return Err(format!("{INVALID}: conflicting cell"));
                }
            }
            if previous.is_none() && self.bindings.len() >= 4096 {
                return Err(format!("{INVALID}: member budget"));
            }
            // Preserve the original pre-mutation capacity rule, including a
            // replacement at the limit. Failed admission changes no index.
            if !self.definitions.contains_key(&d.cell) && self.definitions.len() >= 256 {
                return Err(format!("{INVALID}: cell budget"));
            }
        }
        if let Some(cell) = self.bindings.remove(id) {
            self.base_bytes -= id.len() + cell.len() + 256;
            let entry = self
                .definitions
                .get_mut(&cell)
                .expect("admitted membership");
            entry.members -= 1;
            if entry.members == 0 {
                self.base_bytes -= cell_bytes(&entry.definition);
                self.definitions.remove(&cell);
            }
        }
        if let Some(d) = next {
            self.base_bytes += id.len() + d.cell.len() + 256;
            self.bindings.insert(id.into(), d.cell.clone());
            match self.definitions.entry(d.cell.clone()) {
                std::collections::btree_map::Entry::Occupied(mut entry) => {
                    entry.get_mut().members += 1
                }
                std::collections::btree_map::Entry::Vacant(entry) => {
                    self.base_bytes += cell_bytes(&d);
                    entry.insert(Cell {
                        definition: d,
                        members: 1,
                    });
                }
            }
        }
        self.dirty = true;
        Ok(())
    }
    pub fn binding(&self, id: &str) -> Option<&str> {
        self.bindings.get(id).map(String::as_str)
    }
    pub fn refresh(&mut self, camera: Option<[f64; 3]>) -> Result<(), String> {
        if self.bindings.is_empty() {
            self.left += self.resident.len() as u64;
            self.resident.clear();
            self.camera = camera;
            self.dirty = false;
            self.update_report();
            return Ok(());
        }
        let camera = camera
            .filter(|p| p.iter().all(|n| n.is_finite()))
            .ok_or(INVALID)?;
        if self.camera == Some(camera) && !self.dirty {
            return Ok(());
        }
        let mut next = BTreeSet::new();
        for cell in self.definitions.values() {
            let d = &cell.definition;
            let distance = (0..3)
                .map(|i| {
                    let delta = (d.min[i] - camera[i]).max(0.).max(camera[i] - d.max[i]);
                    delta * delta
                })
                .sum::<f64>();
            let radius = if self.resident.contains(&d.cell) {
                d.unload
            } else {
                d.load
            };
            if distance <= radius * radius {
                next.insert(d.cell.clone());
            }
        }
        self.entered += next.difference(&self.resident).count() as u64;
        self.left += self.resident.difference(&next).count() as u64;
        let changed = self.dirty || self.resident != next;
        self.resident = next;
        self.camera = Some(camera);
        self.dirty = false;
        if changed {
            self.update_report();
        }
        Ok(())
    }
    pub fn includes(&self, id: &str) -> bool {
        self.bindings
            .get(id)
            .is_none_or(|cell| self.resident.contains(cell))
    }
    pub fn report(&self) -> Value {
        self.observation.clone()
    }
    fn update_report(&mut self) {
        self.observation = json!({"version":"native-static-stream-observation/1","members":self.bindings.len(),"residentCells":self.resident,"residentMembers":self.bindings.keys().filter(|id|self.includes(id)).count(),"entered":self.entered,"left":self.left,"metadataBytes":self.bytes(),"scope":"static-visual-resources only; authoritative activity and physics residency have independent owners"});
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn values(cell: &str, x: f64) -> BTreeMap<String, ComponentData> {
        [("mesh".into(),ComponentData{enabled:true,component_type:Some("render:mesh3d".into()),value:json!({})}),
   ("cell".into(),ComponentData{enabled:true,component_type:Some(TYPE.into()),value:json!({"version":"native-static-stream-cell/1","cell":cell,"min":{"x":x,"y":-10,"z":0},"max":{"x":x+100.,"y":100,"z":100},"loadDistance":20,"unloadDistance":40})})].into()
    }
    #[test]
    fn idle_and_final_member_removal_keep_exact_residency_report() {
        let mut cells = Cells::default();
        let empty = |entered, left| {
            json!({
                "version":"native-static-stream-observation/1", "members":0,
                "residentCells":[], "residentMembers":0, "entered":entered,
                "left":left, "metadataBytes":0,
                "scope":"static-visual-resources only; authoritative activity and physics residency have independent owners"
            })
        };
        cells.refresh(None).unwrap();
        assert_eq!(cells.report(), empty(0, 0));
        cells.refresh(None).unwrap();
        assert_eq!(cells.report(), empty(0, 0));

        let meta = json!({"enabled":true});
        for id in ["a", "b"] {
            cells.admit(id, Some(&meta), &values("cell:a", 0.)).unwrap();
        }
        cells.refresh(Some([50., 0., 50.])).unwrap();
        let expected = |members: usize| {
            json!({
                "version":"native-static-stream-observation/1", "members":members,
                "residentCells":["cell:a"], "residentMembers":members,
                "entered":1, "left":0,
                "metadataBytes":members * (1 + 6 + 256)
                    + 2 * 6 + std::mem::size_of::<(String, Cell)>() + 128 + 6 + 64,
                "scope":"static-visual-resources only; authoritative activity and physics residency have independent owners"
            })
        };
        assert_eq!(cells.report(), expected(2));
        for _ in 0..16 {
            cells.refresh(Some([50., 0., 50.])).unwrap();
            assert_eq!(cells.report(), expected(2));
        }
        cells.admit("a", None, &BTreeMap::new()).unwrap();
        cells.refresh(Some([50., 0., 50.])).unwrap();
        assert_eq!(
            cells.report(),
            expected(1),
            "a shared cell remains resident"
        );
        cells.admit("b", None, &BTreeMap::new()).unwrap();
        cells.refresh(Some([50., 0., 50.])).unwrap();
        assert_eq!(cells.report(), empty(1, 1));
        for camera in [Some([50., 0., 50.]), Some([350., 0., 50.]), None] {
            cells.refresh(camera).unwrap();
            assert_eq!(
                cells.report(),
                empty(1, 1),
                "idle cannot count the exit twice"
            );
        }
        for (id, cell) in [("a", "cell:a"), ("b", "cell:b")] {
            cells.admit(id, Some(&meta), &values(cell, 0.)).unwrap();
        }
        cells.refresh(Some([50., 0., 50.])).unwrap();
        assert_eq!(cells.report()["entered"], 3);
        for id in ["a", "b"] {
            cells.admit(id, None, &BTreeMap::new()).unwrap();
        }
        cells.refresh(None).unwrap();
        assert_eq!(
            cells.report(),
            empty(3, 3),
            "both final resident cells leave"
        );
    }
    #[test]
    fn partition_admission_hysteresis_removal_restore_and_cold_membership() {
        let mut c = Cells::default();
        let meta = json!({"enabled":true});
        c.admit("object:a", Some(&meta), &values("cell:a", 0.))
            .unwrap();
        c.admit("object:b", Some(&meta), &values("cell:b", 300.))
            .unwrap();
        c.refresh(Some([50., 0., 50.])).unwrap();
        assert!(c.includes("object:a"));
        assert!(!c.includes("object:b"));
        assert!(c.includes("global"));
        c.refresh(Some([130., 0., 50.])).unwrap();
        assert!(c.includes("object:a"));
        c.refresh(Some([145., 0., 50.])).unwrap();
        assert!(!c.includes("object:a"));
        c.refresh(Some([125., 0., 50.])).unwrap();
        assert!(!c.includes("object:a"));
        c.refresh(Some([115., 0., 50.])).unwrap();
        assert!(c.includes("object:a"));
        c.refresh(Some([350., 0., 50.])).unwrap();
        assert!(!c.includes("object:a"));
        assert!(c.includes("object:b"));
        let stats = c.report();
        c.refresh(Some([350., 0., 50.])).unwrap();
        assert_eq!(stats, c.report());
        c.admit("object:b", None, &BTreeMap::new()).unwrap();
        c.refresh(Some([350., 0., 50.])).unwrap();
        assert_eq!(c.report()["residentCells"], json!([]));
        let mut restored = Cells::default();
        restored
            .admit("object:b", Some(&meta), &values("cell:b", 300.))
            .unwrap();
        restored.refresh(Some([350., 0., 50.])).unwrap();
        assert!(restored.includes("object:b"));
    }
    #[test]
    fn invalid_disabled_sources_conflicts_and_untrusted_markers_fail() {
        let meta = json!({"enabled":true});
        let mut c = Cells::default();
        c.admit("a", Some(&meta), &values("cell:a", 0.)).unwrap();
        assert!(c.admit("b", Some(&meta), &values("cell:a", 2.)).is_err());
        for (field, value) in [
            ("version", json!("wrong")),
            ("cell", json!("../escape")),
            ("loadDistance", json!(40)),
            ("unloadDistance", json!(1)),
            ("min", json!({"x":100,"y":0,"z":0})),
        ] {
            let mut v = values("cell:b", 0.);
            v.get_mut("cell").unwrap().value[field] = value;
            v.get_mut("cell").unwrap().enabled = false;
            assert!(c.admit("b", Some(&meta), &v).is_err(), "{field}");
        }
        let mut d = json!({"primitive":"mesh3d","space":"3d","streamCell":{"version":"native-static-stream-cell/1","cell":"cell:a"}});
        assert_eq!(marker(&d).unwrap(), Some("cell:a".into()));
        d["animation"] = Value::Null;
        assert!(marker(&d).is_err());
    }
    #[test]
    fn shared_definitions_reject_conflicts_atomically_and_release_last_member() {
        let meta = json!({"enabled":true});
        let mut c = Cells::default();
        c.admit("a", Some(&meta), &values("cell:a", 0.)).unwrap();
        c.admit("b", Some(&meta), &values("cell:a", 0.)).unwrap();
        c.refresh(Some([0., 0., 0.])).unwrap();
        let before = c.report();
        let bytes = c.bytes();
        assert!(c.admit("a", Some(&meta), &values("cell:a", 300.)).is_err());
        assert_eq!(c.bytes(), bytes);
        assert_eq!(c.definitions["cell:a"].members, 2);
        c.refresh(Some([0., 0., 0.])).unwrap();
        assert_eq!(before, c.report());
        c.admit("b", None, &BTreeMap::new()).unwrap();
        c.admit("a", Some(&meta), &values("cell:a", 300.)).unwrap();
        c.refresh(Some([0., 0., 0.])).unwrap();
        assert!(!c.includes("a"));
        assert_eq!(c.definitions.len(), 1);
        assert_eq!(c.definitions["cell:a"].members, 1);
        assert_eq!(
            c.base_bytes,
            "a".len() + "cell:a".len() + 256 + cell_bytes(&c.definitions["cell:a"].definition)
        );
        c.admit("a", None, &BTreeMap::new()).unwrap();
        c.refresh(Some([0., 0., 0.])).unwrap();
        assert!(c.definitions.is_empty() && c.bindings.is_empty());
        assert_eq!(c.bytes(), 0);
    }
    #[test]
    fn indexed_membership_preserves_both_capacity_limits_and_accounting() {
        let meta = json!({"enabled":true});
        let mut c = Cells::default();
        for n in 0..4096 {
            c.admit(
                &format!("o{n}"),
                Some(&meta),
                &values(&format!("cell:{}", n % 256), 0.),
            )
            .unwrap();
        }
        assert_eq!(c.definitions.len(), 256);
        let bytes = c.bytes();
        assert!(
            c.admit("extra", Some(&meta), &values("cell:0", 0.))
                .unwrap_err()
                .contains("member budget")
        );
        assert!(
            c.admit("o0", Some(&meta), &values("cell:new", 0.))
                .unwrap_err()
                .contains("cell budget")
        );
        assert_eq!(c.bytes(), bytes);
        // Counted membership and its conservative charge match an independent
        // cold scan, including removal of all references to one definition.
        let expected = c
            .bindings
            .iter()
            .map(|(id, cell)| id.len() + cell.len() + 256)
            .sum::<usize>()
            + c.definitions
                .values()
                .map(|cell| cell_bytes(&cell.definition))
                .sum::<usize>();
        assert_eq!(c.base_bytes, expected);
        for n in (0..4096).step_by(256) {
            c.admit(&format!("o{n}"), None, &BTreeMap::new()).unwrap();
        }
        assert!(!c.definitions.contains_key("cell:0"));
        assert_eq!(c.definitions.len(), 255);
        c.admit("new", Some(&meta), &values("cell:new", 0.))
            .unwrap();
        assert_eq!(c.definitions.len(), 256);
        assert_eq!(c.definitions["cell:new"].members, 1);
    }
}
