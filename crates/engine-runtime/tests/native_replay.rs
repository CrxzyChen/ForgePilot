use ai_game_runtime::native_execution::{
    InputAction, InputPhase, NativeCheckpoint, NativeExecution, NativeModule, NativeSystem,
    TickReceipt,
};
use ai_game_world::native_components::{ComponentKey, ComponentValidator, ResidentComponents};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::{collections::BTreeSet, rc::Rc, time::Duration};

#[derive(Debug)]
struct Schema;
impl ComponentValidator for Schema {
    fn schema_revision(&self) -> &str {
        "replay-counter-v1"
    }
    fn validate(&self, _: &ComponentKey, value: &Value) -> Result<(), String> {
        if value.get("n").and_then(Value::as_u64).is_some() {
            Ok(())
        } else {
            Err("integer n required".into())
        }
    }
}
fn key() -> ComponentKey {
    ComponentKey {
        object: "fixture:object".into(),
        component: "fixture:counter".into(),
    }
}
fn program() -> (Vec<NativeModule>, Vec<NativeSystem>) {
    let sources = [
        r"module.exports.update={onEvent(event,ctx){ctx.writeField('fixture:object','fixture:counter','/n',event.payload.n);},onFixedUpdate(ctx){
            if(ctx.tick===0)ctx.spawn('fixture:empty',{});
            if(ctx.tick===15)ctx.destroy('fixture:empty');
            ctx.setState((ctx.getState()||0)+1);
            ctx.writeField('fixture:object','fixture:counter','/n',ctx.tick);
            ctx.emit('fixture:event',{n:ctx.randomU32()});
        }};",
        r"module.exports.update={onFixedUpdate(ctx){
            const n=ctx.readField('fixture:object','fixture:counter','/n');
            if(n!==ctx.tick)throw Error('write-after-read failed');
            ctx.setState({seen:n,input:ctx.readInput('input:move'),transitions:ctx.inputEvents()});
            ctx.writeField('fixture:object','fixture:counter','/n',n+1);
        }};",
    ];
    let modules = sources
        .iter()
        .enumerate()
        .map(|(i, code)| NativeModule {
            id: format!("fixture:module{i}"),
            source: format!("scripts/system{i}.ts"),
            code: (*code).into(),
        })
        .collect();
    let systems = (0..2)
        .map(|i| NativeSystem {
            id: format!("fixture:system{i}"),
            module: format!("fixture:module{i}"),
            export: "update".into(),
            writable: Rc::new(BTreeSet::from([key()])),
            object_namespace: Some("fixture".into()),
        })
        .collect();
    (modules, systems)
}

#[derive(Debug, Serialize, Deserialize)]
struct Output {
    pid: u32,
    checkpoint: NativeCheckpoint,
    receipts: Vec<TickReceipt>,
    compilations: usize,
}

// Only invoked by the parent integration test, in a distinct OS process.
#[test]
#[ignore = "subprocess helper; exercised by native_process_replay"]
fn native_process_child() {
    let batch: u64 = std::env::var("R10_BATCH").unwrap().parse().unwrap();
    let end: u64 = std::env::var("R10_END").unwrap().parse().unwrap();
    let (modules, systems) = program();
    let mut host = if std::env::var("R10_RESTORE").unwrap() == "1" {
        NativeExecution::open_checkpoint(
            NativeCheckpoint::read_json(std::io::stdin().lock()).unwrap(),
            Schema,
            modules,
            systems,
            Duration::from_millis(100),
        )
        .unwrap()
    } else {
        NativeExecution::open_seeded(
            ResidentComponents::open(vec![(key(), json!({"n":0}))], Schema).unwrap(),
            modules,
            systems,
            Duration::from_millis(100),
            7,
        )
        .unwrap()
    };
    let mut receipts = vec![];
    while host.tick() < end {
        let next = (host.tick() + batch).min(end);
        while host.tick() < next {
            let tick = host.tick();
            let inputs = if tick % 4 == 0 {
                vec![InputAction {
                    action: "input:move".into(),
                    phase: InputPhase::Value,
                    value: json!([tick, 1]),
                }]
            } else {
                vec![]
            };
            receipts.push(host.step_with_input(tick, inputs).unwrap());
        }
    }
    let result = Output {
        pid: std::process::id(),
        checkpoint: host.checkpoint(),
        receipts,
        compilations: host.work().module_compilations,
    };
    println!("R10_RESULT:{}", serde_json::to_string(&result).unwrap());
}

fn run(batch: u64, end: u64, restore: Option<&NativeCheckpoint>) -> Output {
    use std::{
        io::Write,
        process::{Command, Stdio},
    };
    let mut child = Command::new(std::env::current_exe().unwrap())
        .args([
            "--exact",
            "native_process_child",
            "--ignored",
            "--nocapture",
        ])
        .env("R10_BATCH", batch.to_string())
        .env("R10_END", end.to_string())
        .env("R10_RESTORE", if restore.is_some() { "1" } else { "0" })
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .unwrap();
    let mut input = child.stdin.take().unwrap();
    if let Some(checkpoint) = restore {
        input
            .write_all(&serde_json::to_vec(checkpoint).unwrap())
            .unwrap();
    }
    drop(input);
    let output = child.wait_with_output().unwrap();
    assert!(
        output.status.success(),
        "child failed: {} {}",
        String::from_utf8_lossy(&output.stdout),
        String::from_utf8_lossy(&output.stderr)
    );
    let text = String::from_utf8(output.stdout).unwrap();
    let line = text
        .lines()
        .find_map(|line| line.strip_prefix("R10_RESULT:"))
        .unwrap();
    serde_json::from_str(line).unwrap()
}

#[test]
fn native_process_replay() {
    let one = run(1, 24, None);
    let eight = run(8, 24, None);
    let saved = run(8, 8, None);
    let resumed = run(8, 24, Some(&saved.checkpoint));
    for output in [&one, &eight, &saved, &resumed] {
        assert_ne!(output.pid, std::process::id());
        assert_eq!(output.compilations, 2);
    }
    assert_eq!(one.checkpoint, eight.checkpoint);
    assert_eq!(one.receipts, eight.receipts);
    assert_eq!(one.checkpoint, resumed.checkpoint);
    assert_eq!(one.receipts[..8], saved.receipts);
    assert_eq!(one.receipts[8..], resumed.receipts);
    println!(
        "process ids: parent={}, one={}, eight={}, save={}, restore={}",
        std::process::id(),
        one.pid,
        eight.pid,
        saved.pid,
        resumed.pid
    );
    println!(
        "PASS 24 identical receipts and final checkpoint; each process compiled two modules once"
    );
}
