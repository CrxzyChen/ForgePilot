use super::*;

fn two_systems() -> Value {
    let mut p = program();
    let mut second = p["systems"][0].clone();
    second["id"] = json!("fixture:second");
    p["systems"].as_array_mut().unwrap().push(second);
    p
}

#[test]
fn system_cost_default_observed_state_retry_and_restore() {
    let mut plain = Client::open();
    let mut measured = Client::open();
    let p = two_systems();
    let mut selected = p.clone();
    selected["observe_system_cost"] = json!(true);
    let a = plain.call(p.clone());
    let b = measured.call(selected);
    assert_eq!(a["ok"], true);
    assert_eq!(b["ok"], true);
    assert_eq!(a["result"]["revision"], b["result"]["revision"]);
    let ordinary = plain.call(advance(&a["result"], 0, 0));
    let command = advance(&b["result"], 0, 0);
    let observed = measured.call(command.clone());
    assert_eq!(ordinary["ok"], true);
    assert_eq!(observed["ok"], true);
    assert!(ordinary["result"].get("system_cost").is_none());
    assert_eq!(ordinary["result"]["ticks"], observed["result"]["ticks"]);
    assert_eq!(ordinary["result"]["work"], observed["result"]["work"]);
    let cost = &observed["result"]["system_cost"];
    assert_eq!(cost["format"], "native-system-cost/1");
    assert_eq!(cost["complete"], true);
    assert_eq!(cost["dropped_records"], 0);
    let rows = cost["records"].as_array().unwrap();
    assert_eq!(rows.len(), 16);
    for (i, row) in rows.iter().enumerate() {
        assert_eq!(row["tick"], i / 2);
        assert_eq!(
            row["system_id"],
            if i % 2 == 0 {
                "fixture:system"
            } else {
                "fixture:second"
            }
        );
        assert_eq!(row["module_id"], "fixture:module");
        assert_eq!(row["source"], "scripts/main.ts");
        assert_eq!(row["phase"], "update");
        assert_eq!(row["callback_calls"], 1);
        assert_eq!(row["call_succeeded"], true);
        assert!(row["elapsed_ms"].as_f64().unwrap() >= 0.0);
    }
    assert_eq!(measured.call(command), observed);
    let checkpoint = measured.call(inspect(&b["result"]))["result"].clone();
    assert_eq!(plain.call(inspect(&a["result"]))["result"], checkpoint);
    assert!(checkpoint.get("system_cost").is_none());
    let restore = json!({"op":"restore","observe_system_cost":false,"input_actions":{},"project_revision":p["project_revision"],"expected_session":b["result"]["session"],"expected_revision":b["result"]["revision"],"registry":p["registry"],"modules":p["modules"],"systems":p["systems"],"checkpoint":checkpoint});
    let restored = measured.call(restore);
    assert_eq!(restored["ok"], true);
    assert_eq!(
        measured.call(inspect(&restored["result"]))["result"],
        checkpoint
    );
    let next = measured.call(advance(&restored["result"], 0, 8));
    assert_eq!(next["ok"], true);
    assert!(next["result"].get("system_cost").is_none());
}

#[test]
fn system_cost_failure_and_event_without_callback_are_explicit() {
    let mut client = Client::open();
    let mut p = two_systems();
    p["observe_system_cost"] = json!(true);
    p["modules"][0]["code"] = json!(
        "module.exports.update={onFixedUpdate(ctx){if(ctx.tick===0)ctx.emit('fixture:event',{});if(ctx.tick===2)throw Error('COST_FAILURE');ctx.randomU32();}};"
    );
    let opened = client.call(p);
    assert_eq!(opened["ok"], true);
    let result = client.call(advance(&opened["result"], 0, 0));
    assert_eq!(result["ok"], true);
    assert_eq!(result["result"]["next_tick"], 2);
    assert_eq!(result["result"]["failure"]["system"], "fixture:system");
    let rows = result["result"]["system_cost"]["records"]
        .as_array()
        .unwrap();
    assert_eq!(rows.len(), 7);
    for row in &rows[2..4] {
        assert_eq!(row["phase"], "event");
        assert_eq!(row["tick"], 1);
        assert_eq!(row["callback_calls"], 0);
        assert_eq!(row["call_succeeded"], true);
    }
    let failed = rows.last().unwrap();
    assert_eq!(failed["tick"], 2);
    assert_eq!(failed["callback_calls"], 1);
    assert_eq!(failed["call_succeeded"], false);
    assert_eq!(failed["system_id"], "fixture:system");
    assert_eq!(result["result"]["ticks"].as_array().unwrap().len(), 2);
}

#[test]
fn system_cost_capacity_does_not_skip_authoritative_calls() {
    let mut client = Client::open();
    let mut p = program();
    let base = p["systems"][0].clone();
    p["systems"] = Value::Array(
        (0..40)
            .map(|i| {
                let mut system = base.clone();
                system["id"] = json!(format!("fixture:system-{i}"));
                system
            })
            .collect(),
    );
    p["observe_system_cost"] = json!(true);
    let opened = client.call(p);
    assert_eq!(opened["ok"], true);
    let result = client.call(advance(&opened["result"], 0, 0));
    assert_eq!(result["ok"], true);
    assert_eq!(result["result"]["next_tick"], 8);
    assert!(result["result"]["failure"].is_null());
    assert_eq!(result["result"]["work"]["system_calls"], 320);
    let cost = &result["result"]["system_cost"];
    assert_eq!(cost["complete"], false);
    assert_eq!(cost["records"].as_array().unwrap().len(), 256);
    assert_eq!(cost["dropped_records"], 64);
    assert!(serde_json::to_vec(cost).unwrap().len() <= 512 * 1024);
    let next = client.call(advance(&opened["result"], 1, 8));
    assert_eq!(next["result"]["system_cost"]["records"][0]["tick"], 8);
    assert_eq!(next["result"]["system_cost"]["dropped_records"], 64);
}

#[test]
fn system_cost_escaped_metadata_byte_bound_preserves_execution() {
    let mut client = Client::open();
    let mut p = program();
    p["systems"][0]["id"] = json!("\"\\\n".repeat(120_000));
    p["observe_system_cost"] = json!(true);
    let opened = client.call(p);
    assert_eq!(opened["ok"], true);
    let result = client.call(advance(&opened["result"], 0, 0));
    assert_eq!(result["ok"], true);
    assert_eq!(result["result"]["next_tick"], 8);
    assert_eq!(result["result"]["work"]["system_calls"], 8);
    let cost = &result["result"]["system_cost"];
    assert_eq!(cost["complete"], false);
    assert_eq!(cost["dropped_records"], 8);
    assert_eq!(cost["records"], json!([]));
    assert!(serde_json::to_vec(cost).unwrap().len() <= 512 * 1024);
}
