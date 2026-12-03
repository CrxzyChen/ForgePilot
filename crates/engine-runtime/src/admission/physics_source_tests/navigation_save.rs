use super::*;
use crate::native_execution::UntrustedNativePhysicsCheckpoint;
use sha2::{Digest, Sha256};

fn source() -> Value {
    let mut source = super::navigation_sdk::selected(
        r#"exports.run={onFixedUpdate(ctx){
 const agent='agent:player', mesh=ctx.readNavigationMesh();
 if(ctx.tick===0||ctx.tick===13)ctx.navigate({agent,target:[3,.6,0]});
 if(ctx.tick===3)ctx.updateNavigationObstacles({expectedRevision:mesh.revision,changes:[{op:'upsert',obstacle:{id:'obstacle:barrier',min:[1,.5,-1],max:[2,2.5,1]}}]});
 if(ctx.tick===6)ctx.cancelNavigation(agent);
 if(ctx.tick===7)ctx.updateNavigationObstacles({expectedRevision:mesh.revision,changes:[{op:'remove',id:'obstacle:barrier'}]});
 if(ctx.tick===9)ctx.navigate({agent,target:[-2,.6,0]});
 if(ctx.tick===16)ctx.destroyPhysicsObject(body);
 ctx.setState({navigation:ctx.readNavigation(agent),mesh:ctx.readNavigationMesh(),random:ctx.randomU32()});
}};"#,
    );
    source["navigation"]["obstacle_writers"] = json!([source["systems"][0]["id"]]);
    source["persistence"] = json!("native-persistence-mailbox/2");
    source
}
#[test]
fn navigation_save_restores_solver_obstacles_cancel_and_removed_agent() {
    let source = source();
    let mut live = open(source.clone()).unwrap();
    for tick in 0..20 {
        let saved = live.capture_physics_checkpoint().unwrap();
        let bytes = saved.encode_untrusted().unwrap();
        assert_eq!(&bytes[..8], b"AIGEXEC2");
        let program: NativeProgram = serde_json::from_value(source.clone()).unwrap();
        let mut restored = program
            .restore_untrusted_physics(
                UntrustedNativePhysicsCheckpoint::read(bytes.as_slice()).unwrap(),
                Duration::from_secs(2),
            )
            .unwrap();
        assert_eq!(
            restored
                .capture_physics_checkpoint()
                .unwrap()
                .encode_untrusted()
                .unwrap(),
            bytes
        );
        let mut reference = open(source.clone()).unwrap();
        for previous in 0..tick {
            reference.step(previous).unwrap();
        }
        for next in tick..tick + 9 {
            assert_eq!(restored.step(next).unwrap(), reference.step(next).unwrap());
            assert_eq!(
                restored
                    .capture_physics_checkpoint()
                    .unwrap()
                    .encode_untrusted()
                    .unwrap(),
                reference
                    .capture_physics_checkpoint()
                    .unwrap()
                    .encode_untrusted()
                    .unwrap()
            );
        }
        live.step(tick).unwrap();
    }
}
fn rehash(bytes: &[u8], metadata: &str) -> Vec<u8> {
    let size = u32::from_le_bytes(bytes[8..12].try_into().unwrap()) as usize;
    let solver = &bytes[48 + size..];
    let mut output = bytes[..48].to_vec();
    output[8..12].copy_from_slice(&(metadata.len() as u32).to_le_bytes());
    let mut hash = Sha256::new();
    hash.update(b"native-physics-execution-save/2");
    hash.update(&output[8..16]);
    hash.update(metadata);
    hash.update(solver);
    output[16..48].copy_from_slice(&hash.finalize());
    output.extend_from_slice(metadata.as_bytes());
    output.extend_from_slice(solver);
    output
}
#[test]
fn navigation_save_rejects_forged_observations_and_source() {
    let source = source();
    let mut live = open(source.clone()).unwrap();
    live.step(0).unwrap();
    let bytes = live
        .capture_physics_checkpoint()
        .unwrap()
        .encode_untrusted()
        .unwrap();
    let size = u32::from_le_bytes(bytes[8..12].try_into().unwrap()) as usize;
    let text = std::str::from_utf8(&bytes[48..48 + size]).unwrap();
    for (from, to) in [
        ("\"destinationVersion\":1", "\"destinationVersion\":2"),
        ("\"following\":\"Moving\"", "\"following\":\"Stopped\""),
        ("\"meshRevision\":1", "\"meshRevision\":99"),
    ] {
        let forged = text.replace(from, to);
        assert_ne!(forged, text);
        let saved =
            UntrustedNativePhysicsCheckpoint::read(rehash(&bytes, &forged).as_slice()).unwrap();
        let program: NativeProgram = serde_json::from_value(source.clone()).unwrap();
        assert_eq!(
            program
                .restore_untrusted_physics(saved, Duration::from_secs(2))
                .unwrap_err()
                .code,
            "SDK_NAVIGATION_SAVE_INVALID"
        );
    }
    let mut changed = source.clone();
    changed["navigation"]["agents"][0]["speed"] = json!(3);
    let program: NativeProgram = serde_json::from_value(changed).unwrap();
    assert_eq!(
        program
            .restore_untrusted_physics(
                UntrustedNativePhysicsCheckpoint::read(bytes.as_slice()).unwrap(),
                Duration::from_secs(2)
            )
            .unwrap_err()
            .code,
        "SDK_REVISION_CONFLICT"
    );
    let mut wrong_version = bytes.clone();
    wrong_version[7] = b'1';
    assert!(UntrustedNativePhysicsCheckpoint::read(wrong_version.as_slice()).is_err());
    assert_eq!(
        live.capture_physics_checkpoint()
            .unwrap()
            .encode_untrusted()
            .unwrap(),
        bytes
    );
}
