use super::*;
use crate::native_schema::ComponentSchemas;
use serde_json::json;

const PREFAB: &str = "asset:merchant";
const ROOT: &str = "actor:west";

fn catalog() -> ComponentSchemas {
    let state = |name: &str, parent: Option<&str>| json!({"name":name,"parent":parent,"enabled":true,"visible":true,"order":3});
    let data = json!({"component_type":"test:counter","value":{"n":9}});
    let root =
        json!({"id":"local:root","state":state("Merchant",None),"components":{"test:value":data}});
    let child = json!({"id":"local:child","state":state("Hat",Some("local:root")),"components":{"test:value":data}});
    let source = json!({"schemaVersion":"native-registry/2","components":[{"type":"test:counter","label":"Counter",
        "fields":[{"name":"n","type":"number","default":0}]}],"prefabs":{PREFAB:{"root":"local:root","objects":[root,child]}}});
    ComponentSchemas::from_json(&serde_json::to_vec(&source).unwrap()).unwrap()
}
fn empty() -> ResidentComponents<ComponentSchemas> {
    ResidentComponents::open_objects(vec![], vec![], catalog())
        .unwrap()
        .with_object_states(vec![])
        .unwrap()
}
fn install(
    world: &mut ResidentComponents<ComponentSchemas>,
    saved: Option<lifetimes::LifetimeSnapshot>,
) {
    world
        .install_prefab_lifetimes(
            [((PREFAB.into(), "local:root".into()), "test:value".into())].into(),
            saved,
        )
        .unwrap();
}
fn enter(world: &mut ResidentComponents<ComponentSchemas>) {
    world
        .begin_system_access(
            Rc::new(world.records.keys().cloned().collect()),
            Some("actor".into()),
        )
        .unwrap();
}
fn born() -> ResidentComponents<ComponentSchemas> {
    let mut w = empty();
    install(&mut w, None);
    w.begin_tick(0).unwrap();
    enter(&mut w);
    let p = w.prepare_prefab(PREFAB, ROOT).unwrap();
    let child = p.mapping["local:child"].clone();
    w.queue_prefab(p).unwrap();
    w.end_system().unwrap();
    w.take_object_lifetime_changes().unwrap();
    enter(&mut w);
    let key = ComponentKey {
        object: child.clone(),
        component: "test:value".into(),
    };
    w.write_batch(vec![FieldWrite {
        key: key.clone(),
        pointer: "/n".into(),
        value: json!(27),
    }])
    .unwrap();
    w.set_component_enabled(&key, false).unwrap();
    let mut state = w.read_object(&child).unwrap().local;
    state.name = "Edited hat".into();
    state.order = 17;
    w.queue_object_state(child, state).unwrap();
    w.end_system().unwrap();
    w.commit_tick().unwrap();
    w
}

#[test]
fn departures_release_components_and_targets_and_return_preserves_untracked_children() {
    let mut w = born();
    let components = w.typed_snapshot();
    let metadata = w.object_metadata().unwrap();
    let live = w.object_lifetimes().unwrap().clone();
    w.begin_tick(1).unwrap();
    let cold = w
        .swap_resident_prefabs(&[ROOT.into()], &[])
        .unwrap()
        .pop()
        .unwrap();
    assert_eq!(cold.objects.len(), 2);
    assert!(w.records.is_empty() && w.objects.is_empty());
    let facts = w.object_lifetimes().unwrap();
    assert!(facts.targets.is_empty() && facts.live.is_empty() && facts.pending.is_empty());
    enter(&mut w);
    for id in cold.objects.keys() {
        assert_eq!(
            w.queue_structure(vec![StructuralChange::Spawn {
                object: id.clone(),
                components: vec![]
            }])
            .unwrap_err()
            .code,
            "SDK_STRUCTURE_CONFLICT"
        );
    }
    w.end_system().unwrap();
    w.commit_tick().unwrap();
    let mut reopened = empty();
    install(&mut reopened, w.object_lifetimes().cloned());
    let bytes = serde_json::to_vec(&cold).unwrap();
    let loaded: DormantPrefab = serde_json::from_slice(&bytes).unwrap();
    reopened.install_dormant_prefabs([&loaded]).unwrap();
    reopened.begin_tick(0).unwrap();
    reopened.swap_resident_prefabs(&[], &[&loaded]).unwrap();
    assert_eq!(reopened.typed_snapshot(), components);
    assert_eq!(reopened.object_metadata().unwrap(), metadata);
    assert_eq!(reopened.object_lifetimes().unwrap(), &live);
    reopened.rollback_tick().unwrap();
    assert!(reopened.records.is_empty() && reopened.objects.is_empty());
    reopened.begin_tick(0).unwrap();
    reopened.swap_resident_prefabs(&[], &[&loaded]).unwrap();
    reopened.commit_tick().unwrap();
    assert_eq!(reopened.object_lifetimes().unwrap(), &live);
}

#[test]
fn failed_bulk_and_invalid_checkpoint_leave_residency_unchanged() {
    let mut w = born();
    let before = w.object_lifetimes().unwrap().clone();
    w.begin_tick(1).unwrap();
    assert!(
        w.swap_resident_prefabs(&[ROOT.into(), "actor:absent".into()], &[])
            .is_err()
    );
    assert_eq!(w.object_lifetimes().unwrap(), &before);
    assert!(w.objects.contains(ROOT));
    let cold = w
        .swap_resident_prefabs(&[ROOT.into()], &[])
        .unwrap()
        .pop()
        .unwrap();
    let mut bad = cold.clone();
    bad.objects
        .get_mut(ROOT)
        .unwrap()
        .lifetime
        .as_mut()
        .unwrap()
        .generation += 1;
    assert!(w.swap_resident_prefabs(&[], &[&bad]).is_err());
    assert!(w.objects.is_empty());
    let mut candidate = empty();
    install(&mut candidate, w.object_lifetimes().cloned());
    assert!(candidate.install_dormant_prefabs([&cold, &cold]).is_err());
    assert!(candidate.install_dormant_prefabs([&bad]).is_err());
    candidate.install_dormant_prefabs([&cold]).unwrap();
    w.rollback_tick().unwrap();
    assert_eq!(w.object_lifetimes().unwrap(), &before);
    assert!(w.objects.contains(ROOT));
    assert!(!w.lifetimes.as_ref().unwrap().reserved.contains(ROOT));
}

#[test]
fn full_live_set_can_exchange_regions_without_raising_the_lifetime_limit() {
    let mut world = empty();
    install(&mut world, None);
    world.begin_tick(0).unwrap();
    for start in [0, 128] {
        enter(&mut world);
        for i in start..start + 128 {
            let plan = world
                .prepare_prefab(PREFAB, &format!("actor:west-{i}"))
                .unwrap();
            world.queue_prefab(plan).unwrap();
        }
        world.end_system().unwrap();
    }
    world.take_object_lifetime_changes().unwrap();
    let west = world
        .swap_resident_prefabs(&["actor:west-0".into()], &[])
        .unwrap()
        .pop()
        .unwrap();
    enter(&mut world);
    let plan = world.prepare_prefab(PREFAB, "actor:east").unwrap();
    world.queue_prefab(plan).unwrap();
    world.end_system().unwrap();
    world.take_object_lifetime_changes().unwrap();
    let full = world.object_lifetimes().unwrap().clone();
    assert_eq!((full.targets.len(), full.live.len()), (256, 256));
    assert_eq!(
        world.swap_resident_prefabs(&[], &[&west]).unwrap_err().code,
        "SDK_OBJECT_LIFETIME_INVALID"
    );
    assert_eq!(world.object_lifetimes().unwrap(), &full);
    assert!(world.objects.contains("actor:east") && !world.objects.contains("actor:west-0"));
    let east = world
        .swap_resident_prefabs(&["actor:east".into()], &[&west])
        .unwrap()
        .pop()
        .unwrap();
    assert!(world.objects.contains("actor:west-0") && !world.objects.contains("actor:east"));
    assert_eq!(
        world.object_lifetime("actor:west-0"),
        west.objects["actor:west-0"].lifetime.as_ref()
    );
    assert_eq!(
        east.objects["actor:east"].lifetime.as_ref(),
        full.live.get("actor:east")
    );
    assert_eq!(
        world.object_lifetimes().unwrap().next_generation,
        full.next_generation
    );
    world.commit_tick().unwrap();
}

#[test]
fn an_external_attachment_cannot_be_removed_with_a_sleeping_prefab() {
    let mut world = born();
    world.begin_tick(1).unwrap();
    enter(&mut world);
    world
        .queue_structure_with_states(
            vec![StructuralChange::Spawn {
                object: "actor:visitor".into(),
                components: vec![],
            }],
            vec![(
                "actor:visitor".into(),
                ObjectState {
                    name: "Visitor".into(),
                    parent: Some(ROOT.into()),
                    enabled: true,
                    visible: true,
                    order: 0,
                },
            )],
        )
        .unwrap();
    world.end_system().unwrap();
    let before = world.object_metadata().unwrap();
    assert!(world.swap_resident_prefabs(&[ROOT.into()], &[]).is_err());
    assert_eq!(world.object_metadata().unwrap(), before);
    assert_eq!(world.objects.len(), 3);
    assert!(world.object_lifetime(ROOT).is_some());
    world.rollback_tick().unwrap();
}
