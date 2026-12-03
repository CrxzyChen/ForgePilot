## Make a game resource

Observation and `model.build.start` do not publish resources. A build uses the exact source hash and an idempotency key; poll `model.build.status` and read its result rather than starting duplicates.

Query `model.resource.query({path, resourceId})` and `model.resource.references({resourceId})`. Review the complete affected-instance list; propose `model.resource.publish` using the current query hashes and reference revision. Bind the ready resource through `model.resource.bind` to a stable scene component. Preserve behavior, colliders and Prefab overrides. Validate the running scene and requested game packages separately: a correct model is not proof of a working game.

For exact undo, read the applied change and propose `change.propose_rollback` with its ID and proposal hash. Review and apply the new inverse through the configured policy; never use a global reset to undo one model edit.
