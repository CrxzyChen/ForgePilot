//! Selected detached provenance only; default render snapshots stay unchanged.
use super::Projection;
use crate::read_model::ReadModel;
use serde_json::{Value, json};
impl Projection {
    pub fn upload_snapshot(
        &self,
        model: &ReadModel,
        full: bool,
        mesh_uploads: bool,
        address: Result<Value, String>,
    ) -> Value {
        let mut snapshot = if full {
            self.snapshot(model)
        } else {
            self.display_snapshot(model)
        };
        let source = address.unwrap_or_else(|code| json!({"unavailable":code}));
        let mut charged = 0usize;
        let mut omitted = 0usize;
        if let Some(draws) = snapshot
            .pointer_mut("/payload/drawables")
            .and_then(Value::as_array_mut)
        {
            for draw in draws {
                if (draw["primitive"] != "sprite2d"
                    && !(mesh_uploads && draw["primitive"] == "mesh3d"))
                    || !self.scene.selected
                {
                    continue;
                }
                let Some(object) = draw["objectId"].as_str() else {
                    continue;
                };
                let Some(components) = model.components.get(object) else {
                    continue;
                };
                let Some((key, _)) = components.iter().find(|(_, c)| {
                    c.enabled
                        && c.component_type.as_deref()
                            == Some(if draw["primitive"] == "sprite2d" {
                                crate::projection::sprites::TYPE
                            } else {
                                "render:mesh3d"
                            })
                }) else {
                    continue;
                };
                if draw["id"] != crate::projection::render_id(object, key) {
                    continue;
                }
                let material = (draw["primitive"] == "mesh3d")
                    .then(|| {
                        components.iter().find(|(_, c)| {
                            c.enabled
                                && c.component_type.as_deref()
                                    == Some(ai_game_rendering::native_material_selected::TYPE)
                        })
                    })
                    .flatten()
                    .map(|(key, _)| key);
                let charge = if draw["primitive"] == "sprite2d" {
                    128usize.saturating_add(key.len().saturating_mul(6))
                } else {
                    256usize.saturating_add(
                        (key.len() + material.map_or(0, String::len)).saturating_mul(6),
                    )
                };
                if charged.saturating_add(charge) > 262144 {
                    omitted += 1;
                    continue;
                }
                charged += charge;
                if draw["primitive"] == "sprite2d" {
                    draw["uploadComponentId"] = json!(key);
                } else {
                    draw["uploadMeshComponentId"] = json!(key);
                    draw["uploadMaterialComponentId"] = json!(material);
                }
            }
        }
        snapshot["uploadProvenance"] = json!({"format":if mesh_uploads{"native-player-upload-provenance/2"}else{"native-player-upload-provenance/1"},"source":source,"omittedComponentBindings":omitted});
        snapshot
    }
}
