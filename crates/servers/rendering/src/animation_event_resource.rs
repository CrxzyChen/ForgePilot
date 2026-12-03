//! Bounded, project-contained event definitions pinned to source/resource hashes.
#![allow(dead_code)]
use crate::{
    animation_events::{EventSet, Occurrence},
    animation_resource::AnimationResource,
};
use sha2::{Digest, Sha256};
use std::path::Path;
pub struct EventResource {
    source: AnimationResource,
    set: EventSet,
}
impl EventResource {
    pub fn script_metadata(&self) -> serde_json::Value {
        let mut value = self.source.event_script_metadata();
        value["definition"] = serde_json::to_value(&self.set).expect("validated event set");
        value
    }
    pub fn read(
        root: &Path,
        source_path: &str,
        source_hash: &str,
        event_path: &str,
        event_hash: &str,
    ) -> Result<Self, String> {
        let bytes = AnimationResource::read_bytes(root, source_path)?;
        if format!("{:x}", Sha256::digest(&bytes)) != source_hash {
            return Err("Event animation source changed".into());
        }
        let source = AnimationResource::parse(&bytes)?;
        let leaf = event_path
            .strip_prefix("animations/events/")
            .and_then(|s| s.strip_suffix(".events.json"))
            .ok_or("Invalid event resource path")?;
        if event_path.len() > 240
            || leaf.is_empty()
            || !leaf
                .bytes()
                .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b"_-".contains(&b))
            || !(leaf.as_bytes()[0].is_ascii_lowercase() || leaf.as_bytes()[0].is_ascii_digit())
        {
            return Err("Invalid event resource path".into());
        }
        let bytes = crate::animation_snapshot::read_event_file(root, event_path)?;
        if format!("{:x}", Sha256::digest(&bytes)) != event_hash {
            return Err("Event definition changed".into());
        }
        let set = source.event_set(&bytes)?;
        Ok(Self { source, set })
    }
    pub fn collect(
        &self,
        playback: &serde_json::Value,
        from: u64,
        to: u64,
    ) -> Result<Vec<Occurrence>, String> {
        self.source.collect_events(&self.set, playback, from, to)
    }
}
pub fn attach_script_events(root: &Path, request: &mut serde_json::Value) -> Result<(), String> {
    use serde::Deserialize;
    use serde_json::{Value, json};
    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase", deny_unknown_fields)]
    struct Binding {
        schema_version: String,
        event_path: String,
        source_hash: String,
        event_hash: String,
    }
    let mut documents = vec![&request["scene"]];
    for name in ["scenes", "prefabs"] {
        if let Some(library) = request[name].as_object() {
            documents.extend(library.values());
        }
    }
    let mut resources = serde_json::Map::new();
    let mut total = 0;
    for document in documents {
        for object in document["objects"].as_array().into_iter().flatten() {
            if object["enabled"] == false {
                continue;
            }
            for component in object["components"].as_array().into_iter().flatten() {
                if component["enabled"] == false || component["type"] != "render:mesh3d" {
                    continue;
                }
                let Some(raw) = component.pointer("/data/eventBinding") else {
                    continue;
                };
                let binding: Binding =
                    serde_json::from_value(raw.clone()).map_err(|e| e.to_string())?;
                if binding.schema_version != "1.0.0" {
                    return Err("Invalid event binding version".into());
                }
                let retarget = component
                    .pointer("/data/animation/schemaVersion")
                    .and_then(Value::as_str)
                    == Some("1.4.0");
                let source_path = component
                    .pointer(if retarget {
                        "/data/animation/retarget/sourcePath"
                    } else {
                        "/data/animation/sourcePath"
                    })
                    .and_then(Value::as_str)
                    .ok_or("Missing event owner animation")?;
                if retarget
                    && component
                        .pointer("/data/animation/retarget/sourceHash")
                        .and_then(Value::as_str)
                        != Some(binding.source_hash.as_str())
                {
                    return Err("Retarget event source revision changed".into());
                }
                let resource = EventResource::read(
                    root,
                    source_path,
                    &binding.source_hash,
                    &binding.event_path,
                    &binding.event_hash,
                )?;
                let mut entry = resource.script_metadata();
                entry["sourcePath"] = json!(source_path);
                entry["sourceHash"] = json!(binding.source_hash);
                entry["eventPath"] = json!(binding.event_path);
                entry["eventHash"] = json!(binding.event_hash);
                let key = serde_json::to_string(&[source_path, &binding.event_path])
                    .map_err(|e| e.to_string())?;
                if let Some(prior) = resources.get(&key) {
                    if prior != &entry {
                        return Err("Conflicting event resources".into());
                    }
                } else {
                    if resources.len() >= 256 {
                        return Err("Event resource count budget".into());
                    }
                    total += serde_json::to_vec(&entry).map_err(|e| e.to_string())?.len();
                    if total > 64 * 1024 * 1024 {
                        return Err("Event resource total byte budget".into());
                    }
                    resources.insert(key, entry);
                }
            }
        }
    }
    request["animationEvents"] = Value::Object(resources);
    Ok(())
}
#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    #[ignore = "requires saved event project fixture"]
    fn saved_project_matches_mcp() {
        let fixture: serde_json::Value = serde_json::from_slice(
            &std::fs::read(std::env::var("AIGAME_EVENT_PROJECT_FIXTURE").unwrap()).unwrap(),
        )
        .unwrap();
        let root = Path::new(fixture["root"].as_str().unwrap());
        let args = &fixture["args"];
        let sp = args["path"].as_str().unwrap();
        let sh = args["expectedSourceHash"].as_str().unwrap();
        let ep = args["eventPath"].as_str().unwrap();
        let eh = args["expectedEventHash"].as_str().unwrap();
        let resource = EventResource::read(root, sp, sh, ep, eh).unwrap();
        let from = args["fromTick"].as_u64().unwrap();
        let to = args["toTick"].as_u64().unwrap();
        let expected: Vec<Occurrence> =
            serde_json::from_value(fixture["remote"]["events"].clone()).unwrap();
        assert_eq!(
            resource.collect(&args["playback"], from, to).unwrap(),
            expected
        );
        assert_eq!(
            EventResource::read(root, sp, sh, ep, eh)
                .unwrap()
                .collect(&args["playback"], from, to)
                .unwrap(),
            expected
        );
        assert!(EventResource::read(root, sp, &"0".repeat(64), ep, eh).is_err());
        assert!(EventResource::read(root, sp, sh, ep, &"0".repeat(64)).is_err());
        for invalid in [
            "../events.json",
            "animations/events/../test.events.json",
            "animations/events/_bad.events.json",
            "animations/events/missing.events.json",
        ] {
            assert!(EventResource::read(root, sp, sh, invalid, eh).is_err());
        }
        let original = std::fs::read(root.join(ep)).unwrap();
        std::fs::write(root.join(ep), [original.as_slice(), b"\n"].concat()).unwrap();
        let changed = EventResource::read(root, sp, sh, ep, eh);
        let captured = resource.collect(&args["playback"], from, to);
        std::fs::write(root.join(ep), &original).unwrap();
        assert!(changed.is_err());
        // Already loaded resources remain immutable even if disk revisions change.
        assert_eq!(captured.unwrap(), expected);
        let budget_path = "animations/events/oversize.events.json";
        let bytes = vec![b' '; 256 * 1024 + 1];
        std::fs::write(root.join(budget_path), &bytes).unwrap();
        assert!(
            EventResource::read(
                root,
                sp,
                sh,
                budget_path,
                &format!("{:x}", Sha256::digest(&bytes))
            )
            .is_err()
        );
    }
}
