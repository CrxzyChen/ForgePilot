use ai_game_core::ComponentData;
use ai_game_presentation::read_model::ReadModel;
use ai_game_runtime::native_execution::TickReceipt;
type Components = BTreeMap<String, BTreeMap<String, ComponentData>>;

    use ai_game_presentation::ui::projection::*;
    use ai_game_core::ComponentKey;
    use serde_json::{Value,json};
    use std::collections::{BTreeMap,BTreeSet};
    use sha2::{Digest, Sha256};

    pub(crate) fn fixture() -> (Value, Value) {
        let text = include_str!("../../../tests/fixtures/r10-ui-source/menu.ui.json");
        let document = ai_game_ui::document::Document::parse(text.as_bytes()).unwrap();
        let static_bytes: usize = document
            .nodes
            .iter()
            .filter(|n| n.id != "menu:title")
            .map(|n| n.text.len())
            .sum();
        let key = json!({"object":"actor:a","component":"instance:ui"});
        let binding = json!({"node":"menu:title","key":key,"maxTextBytes":128});
        let state = json!({"schemaVersion":"native-ui-state/1","text":"初始","visible":true,"enabled":true});
        let schema: Value = serde_json::from_str(include_str!(
            "../../../schemas/native-ui-state-component.json"
        ))
        .unwrap();
        let program = json!({"version":"native-player/7","ui":{"version":"native-ui-bundle/2","entry":"ui:main","documents":[{"id":"ui:main","text":text,"sha256":format!("{:x}",Sha256::digest(text.as_bytes())),"bindings":[],"stateBindings":[binding]}]},"program":{
            "op":"open","project_revision":"a".repeat(64),"registry":{"schemaVersion":"native-registry/3","components":[schema],"prefabs":{},"uiBindings":[{"id":"ui:main","staticTextBytes":static_bytes,"bindings":[binding]}]},
            "input_actions":{},"objects":["actor:a"],"components":[[key,{"component_type":"ui:state","value":state}]],"seed":7,
            "modules":[{"id":"module:ui","source":"scripts/ui.ts","code":"exports.run={onFixedUpdate(ctx){if(ctx.tick<2)ctx.writeField('actor:a','instance:ui','/text','得分'+ctx.tick)}};"}],
            "systems":[{"id":"system:ui","module":"module:ui","export":"run","writable":[key],"object_namespace":null}]
        }});
        let scene = json!({"id":"scene:ui","space":"2d","objects":[{"id":"actor:a","name":"HUD","parentId":null,"enabled":true,"order":0,"components":[{"id":"instance:ui","type":"ui:state","enabled":true,"data":state}]}]});
        (program, scene)
    }

    #[test]
    fn native_ui_committed_world_restore_and_worker_receipts() {
        use crate::ExecutionOwner;
        let (program, scene) = fixture();
        let mut player = ExecutionOwner::open(&program, &scene).unwrap();
        let initial = player.ui.presentation(&player.input_declarations());
        assert_eq!(initial["state"][0][1]["text"], "初始");
        let mut missing = initial.clone();
        missing["state"] = json!([]);
        assert!(crate::ui_legacy::Ui::open(&missing).is_err());
        let mut duplicate = initial.clone();
        duplicate["state"]
            .as_array_mut()
            .unwrap()
            .push(initial["state"][0].clone());
        assert!(crate::ui_legacy::Ui::open(&duplicate).is_err());
        let mut ui = crate::ui_legacy::Ui::open(&initial)
            .unwrap()
            .unwrap();
        player.step(&[]).unwrap();
        let changes = player.ui.take();
        assert_eq!(changes.len(), 1);
        assert_eq!(changes.values().next().unwrap().text, "得分0");
        ui.commit(&changes).unwrap();
        let checkpoint = player.session.diagnostic_checkpoint();
        let restored = ExecutionOwner::from_checkpoint_for_test(&program, &scene, Some(checkpoint)).unwrap();
        assert_eq!(
            restored.ui.presentation(&restored.input_declarations())["state"][0][1]["text"],
            "得分0"
        );
        crate::ui_legacy::Ui::open(
            &restored.ui.presentation(&restored.input_declarations()),
        )
        .unwrap()
        .unwrap();
        let root = std::env::temp_dir().join(format!(
            "r10-ui-invalid-save-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        std::fs::create_dir(&root).unwrap();
        player
            .save_persistent(&root, "fixture:ui", "campaign", "save:valid")
            .unwrap();
        let path = root.join("campaign.json");
        let valid = std::fs::read(&path).unwrap();
        let before = player.ui.presentation(&player.input_declarations());
        let identity = player.session_identity().to_owned();
        std::fs::write(&path, b"{broken").unwrap();
        let rejected = player
            .load_persistent(
                &root,
                "fixture:ui",
                "campaign",
                "load:broken",
                &program,
                &scene,
            )
            .unwrap();
        assert_eq!(rejected["status"], "failed");
        assert_eq!(rejected["code"], "SAVE_CORRUPT");
        assert_eq!(player.ui.presentation(&player.input_declarations()), before);
        assert_eq!(player.session_identity(), identity);
        assert!(player.ui.take().is_empty());
        let envelope: Value = serde_json::from_slice(&valid).unwrap();
        let mut data: Value = serde_json::from_str(envelope["payload"].as_str().unwrap()).unwrap();
        let mut saved: Value =
            serde_json::from_str(data["checkpointJson"].as_str().unwrap()).unwrap();
        saved["components"][0][1]["value"]["text"] = json!("x".repeat(129));
        data["checkpointJson"] = json!(serde_json::to_string(&saved).unwrap());
        let receipt = ai_game_storage::container::execute::<crate::persistence::Context>(Some(&root),"fixture:ui",&[json!({"requestId":"save:invalid-state","operation":"write","slot":"campaign","tick":1,"dataVersion":1,"data":data})]).unwrap();
        assert_eq!(receipt[0]["status"], "saved");
        assert!(
            player
                .load_persistent(
                    &root,
                    "fixture:ui",
                    "campaign",
                    "load:oversized",
                    &program,
                    &scene
                )
                .is_err()
        );
        assert_eq!(player.ui.presentation(&player.input_declarations()), before);
        assert_eq!(player.session_identity(), identity);
        assert!(player.ui.take().is_empty());
        std::fs::write(&path, &valid).unwrap();
        assert_eq!(
            player
                .load_persistent(
                    &root,
                    "fixture:ui",
                    "campaign",
                    "load:valid",
                    &program,
                    &scene
                )
                .unwrap()["status"],
            "loaded"
        );
        assert_ne!(player.session_identity(), identity);
        assert_eq!(player.ui.presentation(&player.input_declarations()), before);
        player.step(&[]).unwrap();
        assert_eq!(player.ui.take().values().next().unwrap().text, "得分1");
        std::fs::remove_dir_all(root).unwrap();
        let mut failed_program = program.clone();
        failed_program["program"]["modules"][0]["code"] = json!(
            "exports.run={onFixedUpdate(ctx){ctx.writeField('actor:a','instance:ui','/text','失败');throw Error('rollback')}};"
        );
        let mut failed = ExecutionOwner::open(&failed_program, &scene).unwrap();
        assert!(failed.step(&[]).is_err());
        assert!(failed.ui.take().is_empty());
        assert_eq!(
            failed.ui.presentation(&failed.input_declarations())["state"][0][1]["text"],
            "初始"
        );
        let mut worker =
            crate::execution_host::SimulationRunner::open(program, scene).unwrap();
        for index in 0..130 {
            worker.submit(&[]).unwrap();
            let deadline = std::time::Instant::now() + std::time::Duration::from_secs(10);
            let frame = loop {
                if let Some(frame) = worker.poll().unwrap() {
                    break frame;
                }
                assert!(std::time::Instant::now() < deadline);
                std::thread::sleep(std::time::Duration::from_millis(1));
            };
            assert!(frame.snapshot.is_none());
            assert_eq!(frame.reliable.ui.len(), usize::from(index < 2));
            if index < 2 {
                assert_eq!(
                    frame.reliable.ui.values().next().unwrap().text,
                    format!("得分{index}")
                );
            }
        }
    }
    #[test]
    fn shared_binding_idle_coalescing_flags_and_tombstones() {
        let key = ComponentKey {
            object: "actor:a".into(),
            component: "instance:ui".into(),
        };
        let documents: Vec<_> = (0..2).map(|i| json!({"id":format!("ui:{i}"),"stateBindings":(0..50).map(|n| json!({"node":format!("node:{n}"),"key":key})).collect::<Vec<_>>()})).collect();
        let source = json!({"version":"native-ui-bundle/2","documents":documents});
        let data = ComponentData {
            enabled: true,
            component_type: Some("ui:state".into()),
            value: json!({"schemaVersion":"native-ui-state/1","text":"得分零","visible":true,"enabled":true}),
        };
        let mut components: Components =
            [(key.object.clone(), [(key.component.clone(), data)].into())].into();
        let mut metadata = [(key.object.clone(), json!({"enabled":true,"visible":true}))].into();
        let mut projection = Projection::new(Some(&source), &components, &metadata).unwrap();
        assert_eq!(projection.converted, 1);
        assert_eq!(projection.snapshot().len(), 100);
        assert!(projection.take().is_empty());
        for _ in 0..128 {
            projection.update(&BTreeSet::new(), &components, &metadata);
            assert!(projection.take().is_empty());
        }
        assert_eq!(projection.converted, 1);
        let dirty = projection.keys_for_object(&key.object).cloned().collect();
        assert!(projection.key(&key));
        for text in ["得分一", "得分二"] {
            components
                .get_mut(&key.object)
                .unwrap()
                .get_mut(&key.component)
                .unwrap()
                .value["text"] = json!(text);
            projection.update(&dirty, &components, &metadata);
        }
        let changed = projection.take();
        assert_eq!(changed.len(), 100);
        assert!(changed.values().all(|f| f.text == "得分二"));
        projection.update(&dirty, &components, &metadata);
        assert!(projection.take().is_empty());
        components
            .get_mut(&key.object)
            .unwrap()
            .get_mut(&key.component)
            .unwrap()
            .enabled = false;
        projection.update(&dirty, &components, &metadata);
        let disabled = projection.take();
        assert_eq!(disabled.len(), 100);
        assert!(disabled.values().all(|f| !f.visible && !f.enabled));
        components
            .get_mut(&key.object)
            .unwrap()
            .get_mut(&key.component)
            .unwrap()
            .enabled = true;
        projection.update(&dirty, &components, &metadata);
        let enabled = projection.take();
        assert_eq!(enabled.len(), 100);
        assert!(enabled.values().all(|f| f.visible && f.enabled));
        metadata.get_mut(&key.object).unwrap()["visible"] = json!(false);
        projection.update(&dirty, &components, &metadata);
        assert!(projection.take().values().all(|f| !f.visible && f.enabled));
        metadata.get_mut(&key.object).unwrap()["enabled"] = json!(false);
        projection.update(&dirty, &components, &metadata);
        assert!(projection.take().values().all(|f| !f.visible && !f.enabled));
        components.clear();
        projection.update(&dirty, &components, &metadata);
        let removed = projection.take();
        assert_eq!(removed.len(), 100);
        assert!(
            removed
                .values()
                .all(|f| f.text.is_empty() && !f.visible && !f.enabled)
        );
        assert_eq!(projection.snapshot().len(), 100);
    }

    #[test]
    fn domain_invalidation_coalesces_shared_binding_and_removes_deleted_object() {
        let key = ComponentKey {
            object: "actor:a".into(),
            component: "instance:ui".into(),
        };
        let source = json!({"version":"native-ui-bundle/3","documents":[{"id":"ui:main","stateBindings":[{"node":"a","key":key},{"node":"b","key":key}]}]});
        let components = [(
            key.object.clone(),
            [(
                key.component.clone(),
                ComponentData {
                    enabled: true,
                    component_type: Some("ui:state".into()),
                    value: json!({"text":"committed","visible":true,"enabled":true}),
                },
            )]
            .into(),
        )]
        .into();
        let mut model = ReadModel {
            game_pause: None,
            failed: false,
            components,
            metadata: [(key.object.clone(), json!({"enabled":true,"visible":true}))].into(),
            transforms: None,
            transforms3d: None,
        };
        let mut ui = Projection::new(Some(&source), &model.components, &model.metadata).unwrap();
        let idle: TickReceipt = serde_json::from_value(json!({
            "world":{"tick":1,"components":[],"objects":[],"types":[]},
            "state":{"inputs":{},"input_events":[],"random":7,"systems":{},"pending_events":[]}
        }))
        .unwrap();
        let dirty = ui.invalidated(&idle);
        assert!(dirty.is_empty());
        model.apply(idle).unwrap();
        ui.apply(&model, &dirty);
        assert!(ui.take().is_empty());
        assert_eq!(ui.converted, 1);
        // Three simultaneous reasons still visit the shared binding once;
        // an unrelated component cannot invalidate this UI source.
        let removed: TickReceipt = serde_json::from_value(json!({
            "world":{"tick":2,"components":[[key,null],[{"object":"actor:other","component":"instance:mesh"},null]],"objects":[["actor:a",false]],"types":[],"object_metadata":[["actor:a",null]]},
            "state":{"inputs":{},"input_events":[],"random":7,"systems":{},"pending_events":[]}
        })).unwrap();
        let dirty = ui.invalidated(&removed);
        assert_eq!(dirty, [key].into());
        model.apply(removed).unwrap();
        ui.apply(&model, &dirty);
        let tombstones = ui.take();
        assert_eq!(tombstones.len(), 2);
        assert!(
            tombstones
                .values()
                .all(|row| row.text.is_empty() && !row.visible && !row.enabled)
        );
        assert_eq!(ui.converted, 2);
        assert!(ui.take().is_empty());
    }

    #[test]
    fn bundle3_projection_preserves_shared_committed_component_and_idle_work() {
        let key = ComponentKey {
            object: "actor:a".into(),
            component: "instance:ui".into(),
        };
        let source = json!({"version":"native-ui-bundle/3","documents":[{"id":"ui:main","stateBindings":[{"node":"a","key":key},{"node":"b","key":key}]}]});
        let data = ComponentData {
            enabled: true,
            component_type: Some("ui:state".into()),
            value: json!({"schemaVersion":"native-ui-state/1","text":"初始","visible":true,"enabled":true}),
        };
        let mut components: Components =
            [(key.object.clone(), [(key.component.clone(), data)].into())].into();
        let metadata = [(key.object.clone(), json!({"enabled":true,"visible":true}))].into();
        let mut projection = Projection::new(Some(&source), &components, &metadata).unwrap();
        assert_eq!(projection.snapshot().len(), 2);
        assert_eq!(projection.converted, 1);
        assert!(projection.take().is_empty());
        for _ in 0..128 {
            projection.update(&BTreeSet::new(), &components, &metadata);
            assert!(projection.take().is_empty());
        }
        assert_eq!(projection.converted, 1);
        components
            .get_mut(&key.object)
            .unwrap()
            .get_mut(&key.component)
            .unwrap()
            .value["text"] = json!("提交");
        projection.update(&[key].into(), &components, &metadata);
        let changed = projection.take();
        assert_eq!(changed.len(), 2);
        assert!(changed.values().all(|v| v.text == "提交"));
        assert_eq!(projection.converted, 2);
    }
