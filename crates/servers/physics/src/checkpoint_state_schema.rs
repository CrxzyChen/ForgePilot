//! Version-pinned field and policy checks, without deserializing a backend world.
use crate::checkpoint_numeric::{real, vector};
use crate::checkpoint_storage::{arena, array, field, fields, text, uint};
use crate::{Result, error};
use ciborium::Value;
fn invalid() -> crate::Error {
    error("PHYSICS_SAVE_STATE_SCHEMA_INVALID", None)
}
fn ensure(ok: bool) -> Result<()> {
    if ok { Ok(()) } else { Err(invalid()) }
}
fn same_keys(value: &Value, expected: &Value) -> Result<()> {
    let names = expected
        .as_map()
        .ok_or_else(invalid)?
        .iter()
        .map(|(k, _)| text(k))
        .collect::<Result<Vec<_>>>()?;
    fields(value, &names)?;
    Ok(())
}
fn u32v(value: &Value) -> Result<()> {
    ensure(uint(value)? <= u32::MAX as u64)
}
fn angular(value: &Value, dimension: usize) -> Result<()> {
    if dimension == 2 {
        real(value)?;
    } else {
        vector(value, 3)?;
    }
    Ok(())
}
fn defaults(dimension: u8) -> Result<(Value, Value, u64, u64)> {
    macro_rules! build {
        ($backend:ident) => {{
            use $backend::prelude::*;
            Ok((
                Value::serialized(&RigidBodyBuilder::dynamic().build()).map_err(|_| invalid())?,
                Value::serialized(
                    &ColliderBuilder::ball(0.5)
                        .active_events(ActiveEvents::COLLISION_EVENTS)
                        .build(),
                )
                .map_err(|_| invalid())?,
                RigidBodyChanges::all().bits() as u64,
                ColliderChanges::all().bits() as u64,
            ))
        }};
    }
    if dimension == 2 {
        build!(rapier2d)
    } else {
        build!(rapier3d)
    }
}
pub(super) fn validate(value: &Value, dimension: u8) -> Result<()> {
    let n = dimension as usize;
    let backend = &array(value)?[3];
    let (body_default, collider_default, body_mask, collider_mask) = defaults(dimension)?;
    let body_set = field(backend, "bodies")?;
    fields(body_set, &["bodies", "modified_bodies"])?;
    for body in arena(field(body_set, "bodies")?)?.values() {
        same_keys(body, &body_default)?;
        fields(
            field(body, "ids")?,
            &[
                "active_island_id",
                "active_set_id",
                "island_id",
                "island_index",
            ],
        )?;
        fields(field(body, "pos")?, &["position", "next_position"])?;
        ensure(uint(field(body, "changes")?)? & !body_mask == 0)?;
        for key in ["vels", "ccd_vels"] {
            fields(field(body, key)?, &["linvel", "angvel"])?;
        }
        let forces = field(body, "forces")?;
        let expected = field(&body_default, "forces")?;
        same_keys(forces, expected)?;
        vector(field(forces, "force")?, n)?;
        angular(field(forces, "torque")?, n)?;
        for key in ["user_force", "user_torque"] {
            ensure(field(forces, key)? == field(expected, key)?)?;
        }
        if n == 3 {
            ensure(
                field(forces, "gyroscopic_forces_enabled")?
                    == field(expected, "gyroscopic_forces_enabled")?,
            )?;
        }
    }
    let collider_set = field(backend, "colliders")?;
    fields(
        collider_set,
        &["colliders", "modified_colliders", "removed_colliders"],
    )?;
    for collider in arena(field(collider_set, "colliders")?)?.values() {
        same_keys(collider, &collider_default)?;
        ensure(matches!(
            text(field(collider, "coll_type")?)?,
            "Solid" | "Sensor"
        ))?;
        ensure(uint(field(collider, "changes")?)? & !collider_mask == 0)?;
        fields(field(collider, "parent")?, &["handle", "pos_wrt_parent"])?;
        same_keys(
            field(collider, "material")?,
            field(&collider_default, "material")?,
        )?;
        for key in ["contact_force_event_threshold", "user_data"] {
            ensure(field(collider, key)? == field(&collider_default, key)?)?;
        }
        let flags = field(collider, "flags")?;
        let expected = field(&collider_default, "flags")?;
        same_keys(flags, expected)?;
        for key in [
            "active_collision_types",
            "solver_groups",
            "active_hooks",
            "active_events",
            "enabled",
        ] {
            ensure(field(flags, key)? == field(expected, key)?)?;
        }
        let groups = fields(
            field(flags, "collision_groups")?,
            &["memberships", "filter", "test_mode"],
        )?;
        u32v(groups[0])?;
        u32v(groups[1])?;
        ensure(text(groups[2])? == "And")?;
    }
    let islands = field(backend, "islands")?;
    fields(
        islands,
        &[
            "active_set_epoch",
            "islands",
            "awake_island",
            "free_islands",
            "persistent",
        ],
    )?;
    u32v(field(islands, "active_set_epoch")?)?;
    for island in array(field(field(islands, "islands")?, "v")?)? {
        if !island.is_null() {
            fields(island, &["bodies"])?;
        }
    }
    let p = field(islands, "persistent")?;
    fields(
        p,
        &[
            "islands",
            "free_islands",
            "contact_link_locs",
            "joint_link_locs",
            "removal_journal",
            "split_island",
            "sleep_scan_stamp",
            "bootstrapped",
        ],
    )?;
    u32v(field(p, "sleep_scan_stamp")?)?;
    let stamp = uint(field(p, "sleep_scan_stamp")?)?;
    let bootstrapped = field(p, "bootstrapped")?.as_bool().ok_or_else(invalid)?;
    if !bootstrapped {
        // The installed backend bootstraps on its first step. Reinitializing
        // existing persistent topology is not a valid saved-world policy.
        ensure(uint(&array(value)?[0])? == 0)?;
        ensure(uint(field(field(islands, "islands")?, "n")?)? == 0)?;
        ensure(uint(field(field(p, "islands")?, "n")?)? == 0)?;
        ensure(
            array(field(
                field(
                    field(field(backend, "narrow_phase")?, "contact_graph")?,
                    "graph",
                )?,
                "edges",
            )?)?
            .is_empty(),
        )?;
    }
    for island in array(field(field(p, "islands")?, "v")?)? {
        if island.is_null() {
            continue;
        }
        fields(
            island,
            &[
                "bodies",
                "contact_links",
                "joint_links",
                "constraint_remove_count",
                "split_denied_until",
                "sleeping",
            ],
        )?;
        for key in ["constraint_remove_count", "split_denied_until"] {
            u32v(field(island, key)?)?;
        }
        // Rapier's locked SPLIT_RETRY_COOLDOWN is 16 scans. Expired deadlines
        // may be arbitrarily old; a future deadline cannot extend that budget.
        ensure(uint(field(island, "split_denied_until")?)?.saturating_sub(stamp) <= 16)?;
        for link in array(field(island, "contact_links")?)? {
            fields(link, &["edge_id", "body1", "body2"])?;
        }
    }
    for removed in array(field(p, "removal_journal")?)? {
        fields(removed, &["body1", "body2"])?;
    }
    let narrow = field(backend, "narrow_phase")?;
    fields(
        narrow,
        &[
            "contact_graph",
            "intersection_graph",
            "graph_indices",
            "body_solver_color_masks",
            "pair_solver_hints",
            "solver_contact_graph",
            "solver_graph_valid",
            "solver_graph_epoch",
            "solver_graph_mb_epoch",
            "force_event_pairs",
            "force_event_pos",
            "force_event_flagged",
            "force_list_valid",
        ],
    )?;
    for key in ["solver_graph_epoch", "solver_graph_mb_epoch"] {
        u32v(field(narrow, key)?)?;
    }
    fields(field(narrow, "graph_indices")?, &["data"])?;
    fields(field(narrow, "solver_contact_graph")?, &["buckets"])?;
    ensure(array(field(narrow, "force_event_pairs")?)?.is_empty())?;
    for key in ["contact_graph", "intersection_graph"] {
        fields(field(narrow, key)?, &["graph"])?;
    }
    for edge in array(field(
        field(field(narrow, "contact_graph")?, "graph")?,
        "edges",
    )?)? {
        let pair = field(edge, "weight")?;
        fields(
            pair,
            &["collider1", "collider2", "event_status", "contacts"],
        )?;
        let rigid = field(field(pair, "contacts")?, "Rigid")?;
        fields(
            rigid,
            &[
                "manifolds",
                "solver_clusters",
                "solver_color",
                "solver_color_bodies",
                "workspace",
                "recycle_state",
            ],
        )?;
        ensure(uint(field(pair, "event_status")?)? <= 1)?;
    }
    Ok(())
}
