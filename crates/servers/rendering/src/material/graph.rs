//! Bounded, device-free surface DAG compiler. Only generated WGSL is executable.
use serde_json::{Map, Value};
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap, BTreeSet};

#[derive(Debug, Clone)]
pub struct Program {
    pub hash: String,
    pub wgsl: String,
    pub layer_texture: Option<usize>,
    /// True when the validated surface depends on authoritative presentation time.
    pub uses_time: bool,
}
type Result<T> = std::result::Result<T, String>;
fn fail(path: &str, reason: &str) -> String {
    format!("MATERIAL_GRAPH_INVALID: /material/graph{path}: {reason}")
}
fn object<'a>(v: &'a Value, path: &str) -> Result<&'a Map<String, Value>> {
    v.as_object().ok_or_else(|| fail(path, "expected object"))
}
fn fields(n: &Map<String, Value>, names: &[&str], path: &str) -> Result<()> {
    if n.len() != names.len() || names.iter().any(|k| !n.contains_key(*k)) {
        return Err(fail(path, "unexpected or missing fields"));
    }
    Ok(())
}
fn id<'a>(v: &'a Value, path: &str) -> Result<&'a str> {
    let s = v.as_str().ok_or_else(|| fail(path, "expected node ID"))?;
    if s.is_empty()
        || s.len() > 64
        || !s.as_bytes()[0].is_ascii_lowercase()
        || !s
            .bytes()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == b'_' || c == b'-')
    {
        return Err(fail(path, "invalid node ID"));
    }
    Ok(s)
}
fn ty(width: usize) -> String {
    if width == 1 {
        "f32".into()
    } else {
        format!("vec{width}<f32>")
    }
}
struct Compiler<'a> {
    version: u64,
    nodes: BTreeMap<&'a str, &'a Map<String, Value>>,
    active: BTreeSet<String>,
    values: BTreeMap<String, (usize, String)>,
    body: String,
}
impl Compiler<'_> {
    fn visit(&mut self, reference: &Value, path: &str) -> Result<(usize, String)> {
        let key = id(reference, path)?.to_owned();
        if let Some(v) = self.values.get(&key) {
            return Ok(v.clone());
        }
        let n = *self
            .nodes
            .get(key.as_str())
            .ok_or_else(|| fail(path, "missing node"))?;
        if !self.active.insert(key.clone()) {
            return Err(fail(path, "cycle"));
        }
        let p = format!("/nodes/{key}");
        let op = n
            .get("op")
            .and_then(Value::as_str)
            .ok_or_else(|| fail(&p, "missing operation"))?;
        let (width, expression) = match op {
            "constant" => {
                fields(n, &["id", "op", "value"], &p)?;
                let values = match n["value"].as_array() {
                    Some(a) if matches!(a.len(), 2 | 3) => a.iter().collect::<Vec<_>>(),
                    Some(_) => return Err(fail(&p, "expected vec2 or vec3")),
                    None => vec![&n["value"]],
                };
                let mut literals = Vec::new();
                for v in &values {
                    let f = v
                        .as_f64()
                        .ok_or_else(|| fail(&p, "expected finite constant"))?;
                    if !f.is_finite() || f.abs() > 10000. {
                        return Err(fail(&p, "constant budget"));
                    }
                    literals.push(format!("{:?}", f as f32));
                }
                (
                    values.len(),
                    format!("{}({})", ty(values.len()), literals.join(",")),
                )
            }
            "input" => {
                fields(n, &["id", "op", "name"], &p)?;
                let (w, e) = match n["name"].as_str() {
                    Some("time") => (1, "scene.ambient_and_intensity.z"),
                    Some("uv") => (2, "input.uv"),
                    Some("worldPosition") => (3, "input.world_position"),
                    Some("baseColor") => (3, "base"),
                    Some("emissive") => (3, "emission"),
                    Some("roughness") => (1, "rough"),
                    Some("worldXZ") if self.version == 2 => (2, "input.world_position.xz"),
                    Some("localXZ") if self.version == 2 => (2, "input.local_position.xz"),
                    Some("worldNormal") if self.version == 2 => {
                        (3, "normalize(input.world_normal)")
                    }
                    _ => return Err(fail(&p, "unsupported input")),
                };
                (w, e.into())
            }
            "add" | "multiply" => {
                fields(n, &["id", "op", "a", "b"], &p)?;
                let (a, av) = self.visit(&n["a"], &format!("{p}/a"))?;
                let (b, bv) = self.visit(&n["b"], &format!("{p}/b"))?;
                if a != b && !(op == "multiply" && (a == 1 || b == 1)) {
                    return Err(fail(&p, "operand type mismatch"));
                }
                (
                    a.max(b),
                    format!("{av} {} {bv}", if op == "add" { "+" } else { "*" }),
                )
            }
            "sin" | "saturate" | "abs" => {
                if op == "abs" && self.version != 2 {
                    return Err(fail(&p, "requires graph /2"));
                }
                fields(n, &["id", "op", "value"], &p)?;
                let (w, v) = self.visit(&n["value"], &format!("{p}/value"))?;
                (
                    w,
                    if op == "sin" || op == "abs" {
                        format!("{op}({v})")
                    } else {
                        format!("clamp({v},{}(0.0),{}(1.0))", ty(w), ty(w))
                    },
                )
            }
            "noise" => {
                fields(n, &["id", "op", "value"], &p)?;
                let (w, v) = self.visit(&n["value"], &format!("{p}/value"))?;
                if self.version != 2 || w != 2 {
                    return Err(fail(&p, "noise requires /2 and vec2"));
                }
                (1, format!("graph_noise({v})"))
            }
            "sample" => {
                fields(n, &["id", "op", "channel", "uv"], &p)?;
                let (w, v) = self.visit(&n["uv"], &format!("{p}/uv"))?;
                if self.version != 2 || w != 2 {
                    return Err(fail(&p, "sample requires /2 and vec2"));
                }
                let (texture, sampler) = match n["channel"].as_str() {
                    Some("baseColor") => ("material_texture", "material_sampler"),
                    Some("layer") => ("material_auxiliary", "material_auxiliary_sampler"),
                    _ => return Err(fail(&p, "unsupported texture channel")),
                };
                (3, format!("textureSample({texture},{sampler},{v}).rgb"))
            }
            "component" => {
                fields(n, &["id", "op", "value", "channel"], &p)?;
                let (w, v) = self.visit(&n["value"], &format!("{p}/value"))?;
                let c = n["channel"].as_str().unwrap_or("");
                let index = match c {
                    "x" => 0,
                    "y" => 1,
                    "z" => 2,
                    _ => 3,
                };
                if w == 1 || index >= w {
                    return Err(fail(&p, "component outside vector"));
                }
                (1, format!("{v}.{c}"))
            }
            "mix" => {
                fields(n, &["id", "op", "a", "b", "factor"], &p)?;
                let (a, av) = self.visit(&n["a"], &format!("{p}/a"))?;
                let (b, bv) = self.visit(&n["b"], &format!("{p}/b"))?;
                let (f, fv) = self.visit(&n["factor"], &format!("{p}/factor"))?;
                if a != b || f != 1 {
                    return Err(fail(&p, "mix type mismatch"));
                }
                (a, format!("mix({av},{bv},clamp({fv},0.0,1.0))"))
            }
            _ => return Err(fail(&p, "unsupported operation")),
        };
        let name = format!("g{}", self.values.len());
        // Saturating arithmetic bounds intermediates, including repeated multiplication.
        self.body.push_str(&format!(
            "let {name} = clamp({expression},{}(-10000000000.0),{}(10000000000.0));\n",
            ty(width),
            ty(width)
        ));
        self.active.remove(&key);
        self.values.insert(key, (width, name.clone()));
        Ok((width, name))
    }
}
pub fn compile(value: &Value) -> Result<Program> {
    let g = object(value, "")?;
    let version = g["version"].as_u64().unwrap_or(0);
    if ![1, 2].contains(&version) {
        return Err(fail("/version", "unsupported version"));
    }
    fields(
        g,
        if version == 2 {
            &["version", "nodes", "outputs", "layerTexture"]
        } else {
            &["version", "nodes", "outputs"]
        },
        "",
    )?;
    let layer_texture = if version == 2 {
        let t = object(&g["layerTexture"], "/layerTexture")?;
        fields(t, &["index"], "/layerTexture")?;
        Some(
            t["index"]
                .as_u64()
                .filter(|v| *v <= 4095)
                .ok_or_else(|| fail("/layerTexture", "bounded texture index"))?
                as usize,
        )
    } else {
        None
    };
    let nodes = g["nodes"]
        .as_array()
        .ok_or_else(|| fail("/nodes", "expected array"))?;
    if nodes.is_empty() || nodes.len() > 64 {
        return Err(fail("/nodes", "expected 1–64 nodes"));
    }
    let mut compiler = Compiler {
        version,
        nodes: BTreeMap::new(),
        active: BTreeSet::new(),
        values: BTreeMap::new(),
        body: String::new(),
    };
    for (i, node) in nodes.iter().enumerate() {
        let path = format!("/nodes/{i}");
        let n = object(node, &path)?;
        let key = id(n.get("id").unwrap_or(&Value::Null), &path)?;
        if compiler.nodes.insert(key, n).is_some() {
            return Err(fail(&path, "duplicate node ID"));
        }
    }
    let outputs = object(&g["outputs"], "/outputs")?;
    if outputs.is_empty()
        || outputs
            .keys()
            .any(|k| !matches!(k.as_str(), "baseColor" | "emissive" | "roughness"))
    {
        return Err(fail("/outputs", "unsupported or missing output"));
    }
    let mut result = Vec::new();
    for (key, fallback, width, limit) in [
        ("baseColor", "base", 3, 1.),
        ("emissive", "emission", 3, 64.),
        ("roughness", "rough", 1, 1.),
    ] {
        if let Some(reference) = outputs.get(key) {
            let (w, v) = compiler.visit(reference, &format!("/outputs/{key}"))?;
            if w != width {
                return Err(fail(&format!("/outputs/{key}"), "output type mismatch"));
            }
            result.push(format!("clamp({v},{}(0.0),{}({limit:.1}))", ty(w), ty(w)));
        } else {
            result.push(fallback.into());
        }
    }
    if compiler.values.len() != nodes.len() {
        return Err(fail("/nodes", "unused nodes"));
    }
    if version == 2
        && !nodes
            .iter()
            .any(|n| n["op"] == "sample" && n["channel"] == "layer")
    {
        return Err(fail("/layerTexture", "unused layer resource"));
    }
    if nodes.iter().filter(|n| n["op"] == "sample").count() > 4 {
        return Err(fail("/nodes", "texture sample budget"));
    }
    let wgsl = format!(
        "struct GraphSurface {{ base:vec3<f32>, emission:vec3<f32>, rough:f32, }}\nfn material_graph(input:VertexOutput,base:vec3<f32>,emission:vec3<f32>,rough:f32)->GraphSurface{{\n{}return GraphSurface({});\n}}",
        compiler.body,
        result.join(",")
    );
    let wgsl = if version == 2 {
        format!("{}\n{wgsl}", include_str!("material_graph_noise.wgsl"))
    } else {
        wgsl
    };
    Ok(Program {
        uses_time: nodes
            .iter()
            .any(|node| node["op"] == "input" && node["name"] == "time"),
        layer_texture,
        hash: format!("{:x}", Sha256::digest(wgsl.as_bytes())),
        wgsl,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    fn graph() -> Value {
        json!({"version":1,"nodes":[{"id":"color","op":"constant","value":[0.2,0.4,0.8]},{"id":"time","op":"input","name":"time"},{"id":"wave","op":"sin","value":"time"},{"id":"result","op":"multiply","a":"color","b":"wave"}],"outputs":{"emissive":"result"}})
    }
    #[test]
    fn order_independent_program_and_revision_identity() {
        let a = graph();
        let mut b = a.clone();
        b["nodes"].as_array_mut().unwrap().reverse();
        assert_eq!(compile(&a).unwrap().hash, compile(&b).unwrap().hash);
        b["nodes"][3]["value"] = json!([0.8, 0.4, 0.2]);
        assert_ne!(compile(&a).unwrap().hash, compile(&b).unwrap().hash);
    }
    #[test]
    fn rejects_invalid_graphs_before_gpu() {
        for (field, value) in [
            ("version", json!(2)),
            ("outputs", json!({"emissive":"time"})),
            ("code", json!("discard;")),
        ] {
            let mut g = graph();
            g[field] = value;
            assert!(compile(&g).is_err());
        }
        let mut g = graph();
        g["nodes"][2]["value"] = json!("result");
        assert!(compile(&g).unwrap_err().contains("cycle"));
        let mut g = graph();
        g["nodes"][0]["value"] = json!([1e30, 0., 0.]);
        assert!(compile(&g).unwrap_err().contains("budget"));
        let mut g = graph();
        g["nodes"][0]["id"] = json!("color;discard");
        assert!(compile(&g).is_err());
    }
    #[test]
    fn layered_graph_requires_version_resource_and_bounded_samples() {
        let mut g = json!({"version":2,"layerTexture":{"index":0},"nodes":[{"id":"uv","op":"input","name":"worldXZ"},{"id":"tex","op":"sample","channel":"layer","uv":"uv"}],"outputs":{"baseColor":"tex"}});
        let p = compile(&g).unwrap();
        assert_eq!(p.layer_texture, Some(0));
        assert!(p.wgsl.contains("material_auxiliary"));
        g["layerTexture"] = json!({"resourceId":"fixture:image"});
        assert!(compile(&g).is_err());
        g["layerTexture"] = json!({"index":5000});
        assert!(compile(&g).is_err());
        g["layerTexture"] = json!({"index":0});
        g["version"] = json!(1);
        assert!(compile(&g).is_err());
        g["version"] = json!(2);
        g["nodes"][1]["channel"] = json!("baseColor");
        assert!(compile(&g).unwrap_err().contains("unused layer"));
    }
    #[test]
    fn compiled_temporal_dependency_distinguishes_static_capture_surfaces() {
        let animated = compile(&graph()).unwrap();
        assert!(animated.uses_time);
        let mut fixed = graph();
        fixed["nodes"][1] = json!({"id":"time","op":"constant","value":0.25});
        let static_graph = compile(&fixed).unwrap();
        assert!(
            !static_graph.uses_time,
            "semantic input dependency, not node ID, determines time use"
        );
        assert_ne!(animated.hash, static_graph.hash);
        assert_eq!(compile(&fixed).unwrap().wgsl, static_graph.wgsl);
    }
}
