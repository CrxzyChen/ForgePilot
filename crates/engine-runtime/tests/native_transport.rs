use serde_json::{Value, json};
#[path = "native_transport/system_cost.rs"]
mod system_cost;
use std::{
    io::{BufRead, BufReader, Write},
    process::{Child, ChildStdin, ChildStdout, Command, Stdio},
};

struct Client {
    child: Child,
    input: Option<ChildStdin>,
    output: BufReader<ChildStdout>,
}
impl Client {
    fn open() -> Self {
        let mut child = Command::new(env!("CARGO_BIN_EXE_game-runtime"))
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .spawn()
            .unwrap();
        let input = child.stdin.take();
        let output = BufReader::new(child.stdout.take().unwrap());
        Self {
            child,
            input,
            output,
        }
    }
    fn raw(&mut self, text: &str) -> Value {
        let input = self.input.as_mut().unwrap();
        writeln!(input, "{text}").unwrap();
        input.flush().unwrap();
        let mut line = String::new();
        self.output.read_line(&mut line).unwrap();
        serde_json::from_str(&line).unwrap()
    }
    fn call(&mut self, command: Value) -> Value {
        self.raw(&json!({"protocol":"native-session/6","command":command}).to_string())
    }
}
impl Drop for Client {
    fn drop(&mut self) {
        self.input.take();
        let _ = self.child.wait();
    }
}
fn program() -> Value {
    json!({"op":"open","input_actions":{},"project_revision":"0".repeat(64),"seed":7,"registry":{"schemaVersion":"2.0.0-alpha.1","components":[{"type":"fixture:counter","label":"Counter","fields":[{"name":"n","type":"number","default":0}]}]},
        "objects":["fixture:object"],"components":[[{"object":"fixture:object","component":"instance:n"},{"component_type":"fixture:counter","value":{"n":0}}]],
        "modules":[{"id":"fixture:module","source":"scripts/main.ts","code":"module.exports.update={onFixedUpdate(ctx){ctx.writeField('fixture:object','instance:n','/n',ctx.tick+1);}};"}],
        "systems":[{"id":"fixture:system","module":"fixture:module","export":"update","writable":[{"object":"fixture:object","component":"instance:n"}],"object_namespace":null}]
    })
}
fn advance(identity: &Value, sequence: u64, tick: u64) -> Value {
    json!({"op":"advance","request":{"protocol":"native-session/6","session":identity["session"],"revision":identity["revision"],"sequence":sequence,"expected_tick":tick,"ticks":8,"inputs":[[],[],[],[],[],[],[],[]]}})
}
fn inspect(identity: &Value) -> Value {
    json!({"op":"checkpoint","session":identity["session"],"revision":identity["revision"]})
}

#[test]
fn native_transport_timing_open_restore_and_retry() {
    let mut client = Client::open();
    let mut p = program();
    p["observe_timing"] = json!(true);
    let opened = client.call(p.clone());
    assert_eq!(opened["ok"], true);
    let id = &opened["result"];
    let command = advance(id, 0, 0);
    let receipt = client.call(command.clone());
    assert_eq!(receipt["ok"], true);
    assert_eq!(
        receipt["result"]["timing"]["format"],
        "native-tick-timing/1"
    );
    assert_eq!(
        receipt["result"]["timing"]["records"]
            .as_array()
            .unwrap()
            .len(),
        8
    );
    assert_eq!(client.call(command), receipt);
    let checkpoint = client.call(inspect(id))["result"].clone();
    assert!(checkpoint.get("timing").is_none());
    let restore = json!({"op":"restore","observe_timing":false,"input_actions":{},"project_revision":p["project_revision"],"expected_session":id["session"],"expected_revision":id["revision"],"registry":p["registry"],"modules":p["modules"],"systems":p["systems"],"checkpoint":checkpoint});
    let restored = client.call(restore);
    assert_eq!(restored["ok"], true);
    assert_eq!(
        client.call(inspect(&restored["result"]))["result"],
        checkpoint
    );
    let next = client.call(advance(&restored["result"], 0, 8));
    assert_eq!(next["ok"], true);
    assert!(next["result"].get("timing").is_none());
}

#[test]
fn native_transport_retains_world_and_restores_with_fresh_identity() {
    let mut client = Client::open();
    assert_eq!(client.raw("{")["error"]["code"], "SDK_REQUEST_INVALID");
    assert_eq!(
        client.raw(&json!({"protocol":"native-session/5","command":program()}).to_string())["error"]
            ["code"],
        "SDK_PROTOCOL_INVALID"
    );
    let opened = client.call(program());
    assert_eq!(opened["ok"], true);
    let id = &opened["result"];
    assert_eq!(id["module_compilations"], 1);
    assert_eq!(
        client.call(program())["error"]["code"],
        "SDK_SESSION_EXISTS"
    );
    let first = advance(id, 0, 0);
    let receipt = client.call(first.clone());
    assert_eq!(receipt["result"]["next_tick"], 8);
    assert_eq!(receipt["result"]["protocol"], "native-session/6");
    let world = &receipt["result"]["ticks"][0]["world"];
    assert_eq!(world["component_format"], "component-records/1");
    assert_eq!(
        world["components"][0],
        json!(["fixture:object", "instance:n", "fixture:counter", true, {"n":1}])
    );
    assert!(world.get("types").is_none());
    assert!(world.get("enabled").is_none());
    assert_eq!(client.call(first), receipt);
    let checkpoint = client.call(inspect(id))["result"].clone();
    assert_eq!(checkpoint["components"][0][1]["value"]["n"], 8);
    let p = program();
    let restore = json!({"op":"restore","input_actions":{},"project_revision":p["project_revision"],"expected_session":id["session"],"expected_revision":id["revision"],"registry":p["registry"],"modules":p["modules"],"systems":p["systems"],"checkpoint":checkpoint});
    let mut bad = restore.clone();
    bad["checkpoint"]["execution_revision"] = json!("wrong");
    assert_eq!(client.call(bad)["error"]["code"], "SDK_REVISION_CONFLICT");
    assert_eq!(client.call(inspect(id))["result"], checkpoint);
    let restored = client.call(restore);
    assert_eq!(restored["ok"], true);
    let fresh = &restored["result"];
    assert_ne!(id["session"], fresh["session"]);
    assert_eq!(
        client.call(advance(id, 1, 8))["error"]["code"],
        "SDK_SESSION_IDENTITY_CONFLICT"
    );
    assert_eq!(client.call(advance(fresh, 0, 8))["result"]["next_tick"], 16);
    assert_eq!(
        client.call(inspect(fresh))["result"]["components"][0][1]["value"]["n"],
        16
    );
    assert_eq!(
        client.call(json!({"op":"close","session":fresh["session"],"revision":fresh["revision"]}))
            ["ok"],
        true
    );
    assert_eq!(
        client.call(advance(fresh, 1, 16))["error"]["code"],
        "SDK_SESSION_CLOSED"
    );
    let again = client.call(program());
    assert_ne!(again["result"]["session"], fresh["session"]);
    println!(
        "PASS persistent process {}: open, retry, checkpoint, rejected restore, fresh restore, close, reopen",
        client.child.id()
    );
}
