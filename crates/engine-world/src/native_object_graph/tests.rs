use super::*;

fn state(name: &str, parent: Option<&str>) -> ObjectState {
    ObjectState {
        name: name.into(),
        parent: parent.map(str::to_owned),
        enabled: true,
        visible: true,
        order: 0,
    }
}
fn fixture() -> ObjectGraph {
    ObjectGraph::open(vec![
        ("world:leaf".into(), state("Leaf", Some("world:branch"))),
        ("world:static".into(), state("Static", None)),
        ("world:branch".into(), state("Branch", Some("world:root"))),
        ("world:root".into(), state("Root", None)),
    ])
    .unwrap()
}
fn compare_reference(graph: &ObjectGraph) {
    for (id, node) in &graph.nodes {
        let mut enabled = true;
        let mut visible = true;
        let mut next = Some(id.as_str());
        let mut seen = BTreeSet::new();
        while let Some(id) = next {
            assert!(seen.insert(id));
            let local = &graph.nodes[id].local;
            enabled &= local.enabled;
            visible &= local.visible;
            next = local.parent.as_deref();
        }
        assert_eq!(
            node.effective,
            EffectiveState {
                enabled,
                visible: visible && enabled
            }
        );
        assert!(graph.children[&node.local.parent].contains(id));
    }
    for (parent, children) in &graph.children {
        for child in children {
            assert_eq!(&graph.nodes[child].local.parent, parent);
        }
    }
}
#[test]
fn native_object_graph_flags_propagate_only_through_affected_branch() {
    let mut graph = fixture();
    let initial = graph.snapshot();
    graph.begin().unwrap();
    graph
        .update("world:root", initial["world:root"].local.clone())
        .unwrap();
    assert_eq!(graph.propagation_visits(), 0);
    assert_eq!(graph.undo_nodes(), 0);
    let mut root = initial["world:root"].local.clone();
    root.visible = false;
    graph.update("world:root", root.clone()).unwrap();
    assert_eq!(graph.propagation_visits(), 3);
    assert_eq!(graph.undo_nodes(), 3);
    assert!(graph.get("world:leaf").unwrap().effective.enabled);
    assert!(!graph.get("world:leaf").unwrap().effective.visible);
    assert_eq!(graph.get("world:static"), initial.get("world:static"));
    compare_reference(&graph);
    root.enabled = false;
    graph.update("world:root", root).unwrap();
    assert_eq!(graph.undo_nodes(), 3);
    compare_reference(&graph);
    graph.rollback().unwrap();
    assert_eq!(graph.snapshot(), initial);
    compare_reference(&graph);
}

#[test]
fn native_object_graph_callback_batch_rejection_preserves_earlier_tick_work() {
    let mut graph = fixture();
    let initial = graph.snapshot();
    graph.begin().unwrap();
    let mut root = initial["world:root"].local.clone();
    root.visible = false;
    graph
        .apply_batch(vec![ObjectChange::Update {
            id: "world:root".into(),
            state: root,
        }])
        .unwrap();
    let earlier = graph.snapshot();
    let undo = graph.undo_nodes();
    let mut branch = earlier["world:branch"].local.clone();
    branch.parent = Some("world:static".into());
    let mut cycle = earlier["world:static"].local.clone();
    cycle.parent = Some("world:leaf".into());
    assert_eq!(
        graph.apply_batch(vec![
            ObjectChange::Update {
                id: "world:branch".into(),
                state: branch
            },
            ObjectChange::Update {
                id: "world:static".into(),
                state: cycle
            }
        ]),
        Err("SDK_OBJECT_CYCLE")
    );
    assert_eq!(graph.snapshot(), earlier);
    assert_eq!(graph.undo_nodes(), undo);
    compare_reference(&graph);
    graph
        .apply_batch(vec![
            ObjectChange::RemoveSubtree {
                id: "world:branch".into(),
            },
            ObjectChange::Insert {
                id: "world:branch".into(),
                state: state("New", Some("world:static")),
            },
        ])
        .unwrap();
    compare_reference(&graph);
    graph.rollback().unwrap();
    assert_eq!(graph.snapshot(), initial);
    compare_reference(&graph);
}
#[test]
fn native_object_graph_reparent_destroy_and_recreate_rollback_exactly() {
    let mut graph = fixture();
    let before = graph.snapshot();
    graph.begin().unwrap();
    let mut node = before["world:branch"].local.clone();
    node.parent = Some("world:static".into());
    graph.update("world:branch", node).unwrap();
    assert_eq!(graph.subtree("world:root").unwrap(), vec!["world:root"]);
    assert_eq!(
        graph.subtree("world:static").unwrap(),
        vec!["world:branch", "world:leaf", "world:static"]
    );
    assert_eq!(
        graph.remove_subtree("world:static").unwrap(),
        vec!["world:branch", "world:leaf", "world:static"]
    );
    graph
        .insert(
            "world:static".into(),
            state("Replacement", Some("world:root")),
        )
        .unwrap();
    graph
        .insert("world:new".into(), state("New", Some("world:static")))
        .unwrap();
    compare_reference(&graph);
    graph.rollback().unwrap();
    assert_eq!(graph.snapshot(), before);
    compare_reference(&graph);
    graph.begin().unwrap();
    graph.remove_subtree("world:branch").unwrap();
    assert_eq!(
        graph.commit().unwrap(),
        vec![("world:branch".into(), None), ("world:leaf".into(), None)]
    );
    compare_reference(&graph);
}
#[test]
fn native_object_graph_rejects_cycles_bad_metadata_and_partial_updates() {
    let mut graph = fixture();
    graph.begin().unwrap();
    let before = graph.snapshot();
    for parent in ["world:leaf", "world:root", "world:missing"] {
        let mut root = before["world:root"].local.clone();
        root.parent = Some(parent.into());
        assert!(graph.update("world:root", root).is_err());
        assert_eq!(graph.snapshot(), before);
        assert_eq!(graph.undo_nodes(), 0);
    }
    let mut invalid = state("", None);
    assert!(graph.insert("world:new".into(), invalid.clone()).is_err());
    invalid.name = "Valid".into();
    invalid.order = 9_007_199_254_740_992;
    assert!(graph.update("world:root", invalid).is_err());
    graph.nodes.get_mut("world:leaf").unwrap().version = u64::MAX;
    let mut root = before["world:root"].local.clone();
    root.enabled = false;
    let guarded = graph.snapshot();
    assert_eq!(
        graph.update("world:root", root),
        Err("SDK_OBJECT_VERSION_EXHAUSTED")
    );
    assert_eq!(graph.snapshot(), guarded);
    assert_eq!(graph.undo_nodes(), 0);
    for objects in [
        vec![("world:a".into(), state("A", Some("world:a")))],
        vec![
            ("world:a".into(), state("A", Some("world:b"))),
            ("world:b".into(), state("B", Some("world:a"))),
        ],
        vec![("world:a".into(), state("A", Some("world:missing")))],
        vec![
            ("world:a".into(), state("A", None)),
            ("world:a".into(), state("B", None)),
        ],
    ] {
        assert!(ObjectGraph::open(objects).is_err());
    }
}

#[test]
fn native_object_graph_limits_and_transaction_boundaries_reject_without_mutation() {
    assert_eq!(
        ObjectGraph::open(vec![("world:root".into(), state("Root", None)); 65_537]).unwrap_err(),
        "SDK_OBJECT_LIMIT"
    );
    let mut graph = fixture();
    let before = graph.snapshot();
    assert_eq!(
        graph.insert("world:new".into(), state("New", None)),
        Err("SDK_OBJECT_TRANSACTION_MISSING")
    );
    graph.begin().unwrap();
    assert_eq!(graph.begin(), Err("SDK_OBJECT_TRANSACTION_ACTIVE"));
    let changes = (0..257)
        .map(|i| ObjectChange::Insert {
            id: format!("world:new{i}"),
            state: state("New", None),
        })
        .collect();
    assert_eq!(graph.apply_batch(changes), Err("SDK_OBJECT_BATCH_LIMIT"));
    assert_eq!(graph.snapshot(), before);
    assert_eq!(graph.undo_nodes(), 0);
    assert_eq!(
        graph.insert("invalid".into(), state("New", None)),
        Err("SDK_OBJECT_METADATA_INVALID")
    );
    assert_eq!(
        graph.insert("world:new".into(), state(&"字".repeat(121), None)),
        Err("SDK_OBJECT_METADATA_INVALID")
    );
    graph
        .insert("world:new".into(), state(&"字".repeat(120), None))
        .unwrap();
    graph.rollback().unwrap();
    assert_eq!(graph.snapshot(), before);
    compare_reference(&graph);
}
#[test]
fn native_object_graph_deep_chain_is_iterative_and_incremental_matches_reference() {
    let objects = (0..4096)
        .rev()
        .map(|i| {
            (
                format!("world:n{i}"),
                state("Node", if i == 0 { None } else { Some("") }),
            )
        })
        .collect::<Vec<_>>();
    let objects = objects
        .into_iter()
        .enumerate()
        .map(|(index, (id, mut local))| {
            let i = 4095 - index;
            local.parent = (i > 0).then(|| format!("world:n{}", i - 1));
            (id, local)
        })
        .collect();
    let mut graph = ObjectGraph::open(objects).unwrap();
    graph.begin().unwrap();
    let mut root = graph.get("world:n0").unwrap().local.clone();
    root.enabled = false;
    graph.update("world:n0", root).unwrap();
    assert_eq!(graph.propagation_visits(), 4096);
    assert_eq!(graph.undo_nodes(), 4096);
    assert!(!graph.get("world:n4095").unwrap().effective.enabled);
    graph.rollback().unwrap();
    assert!(graph.get("world:n4095").unwrap().effective.enabled);
    let objects = (0..128)
        .map(|i| (format!("world:n{i}"), state("Node", None)))
        .collect();
    let mut graph = ObjectGraph::open(objects).unwrap();
    for i in 1..128 {
        graph.begin().unwrap();
        let mut local = graph.get(&format!("world:n{i}")).unwrap().local.clone();
        local.parent = Some(format!("world:n{}", (i - 1) / 2));
        graph.update(&format!("world:n{i}"), local).unwrap();
        graph.commit().unwrap();
    }
    let baseline = graph.snapshot();
    graph.begin().unwrap();
    for i in 0..128 {
        let id = format!("world:n{}", (i * 53) % 128);
        let mut local = graph.get(&id).unwrap().local.clone();
        local.enabled = i % 3 != 0;
        local.visible = i % 5 != 0;
        graph.update(&id, local).unwrap();
        compare_reference(&graph);
    }
    graph.rollback().unwrap();
    assert_eq!(graph.snapshot(), baseline);
    compare_reference(&graph);
}
