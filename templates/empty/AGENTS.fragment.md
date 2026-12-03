## Empty project authoring rules

- Add only the capabilities the game actually needs.
- Use Scene, object, Component, Prefab, resource, System, Command, and Event semantic operations.
- Keep gameplay vocabulary in project scripts and project Component schemas, never in engine-core files.
- Validate affected references and behavior after application; deterministic tests are required when gameplay semantics change, not for unrelated instruction or cosmetic edits.
