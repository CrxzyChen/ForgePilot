//! Read-only Application preparation for a new source-debug session.
//! Uses the ordinary evolution candidate; never edits a save or serializes a VM stack.
use super::{Identity, Transfer};
use crate::persistence::candidate::{Measurements, PreparedReplacement, Source};
use serde::Serialize;
use serde_json::{Value, json};

pub const VERSION: &str = "native-save-evolution-debug-load/1";
pub const WORLD_PROGRESS_VERSION:&str="native-save-evolution-debug-load/3";
pub const PROGRESS_VERSION: &str = "native-save-evolution-debug-load/2";
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Candidate {
    version: &'static str,
    slot: String,
    from: Identity,
    to: Identity,
    program_revision: String,
    transfer: Transfer,
    mode: &'static str,
    original_slot: &'static str,
}
pub fn prepare_load<C: ai_game_storage::Context>(
    native: &Value,
    scene: &Value,
    root: &ai_game_storage::Root<C>,
    game: &str,
    slot: &str,
) -> Result<Candidate, String> {
    prepare_selected::<C>(native,scene,root,game,slot,VERSION)
}
pub fn prepare_selected<C: ai_game_storage::Context>(native:&Value,scene:&Value,root:&ai_game_storage::Root<C>,game:&str,slot:&str,version:&str)->Result<Candidate,String>{
    if version!=VERSION&&version!=PROGRESS_VERSION&&version!=WORLD_PROGRESS_VERSION{return Err("SCRIPT_DEBUG_LOAD_SELECTION".into());}
    let admitted = crate::source::admit_source(native, scene, None, None)?;
    admitted.save_evolution().ok_or("NATIVE_SAVE_EVOLUTION_REQUIRED")?;
    let source = Source {source_revision: admitted.revision().to_owned(), admitted, source_scene_key: None, tick: 0};
    let mut receipts = ai_game_storage::container::execute::<C>(Some(root), game, &[
        json!({"requestId":"debug-progress","operation":"read","slot":slot,"tick":0})
    ])?;
    let mut receipt = receipts.remove(0);
    if receipt["dataVersion"]==9&&version==WORLD_PROGRESS_VERSION{receipt=super::debug_world::unwrap(receipt)?;}
    if receipt["status"] != "loaded" {
        return Err(receipt["code"].as_str().unwrap_or("SCRIPT_DEBUG_SAVE_UNAVAILABLE").to_owned());
    }
    let replacement = if receipt["dataVersion"]==8&&(version==PROGRESS_VERSION||version==WORLD_PROGRESS_VERSION){source.load_progress_saved(receipt,None)?}else{
        if receipt["dataVersion"] != 7 { return Err("SCRIPT_DEBUG_SAVE_VERSION".into()); }
        source.load_evolved(receipt, None, &mut Measurements::default())?
    };
    let PreparedReplacement::Candidate {prepared, checkpoint, progress_upgrade, key, ..} = replacement else {
        return Err("SCRIPT_DEBUG_PROGRESS_CANDIDATE".into());
    };
    let (transfer, from, to) = if let Some(upgrade) = progress_upgrade {
        (upgrade.transfer, upgrade.from, upgrade.target)
    } else {
        // Same release still crosses the original exact identity and checkpoint/progress checks.
        let checkpoint = checkpoint.ok_or("SCRIPT_DEBUG_PROGRESS_CANDIDATE")?;
        let progress = checkpoint.game_progress().ok_or("NATIVE_SAVE_EVOLUTION_SCHEMA")?;
        let target = prepared.admitted.save_evolution().ok_or("NATIVE_SAVE_EVOLUTION_REQUIRED")?.identity(
            prepared.admitted.revision(), prepared.scene_id.as_str(), key,
        );
        let transfer = progress.definition.progress_transfer(progress.values.clone()).map_err(|e|e.code.to_owned())?;
        (transfer, target.clone(), target)
    };
    let program_revision = prepared.admitted.value()["program"]["project_revision"].as_str()
        .filter(|s|s.len()==64&&s.bytes().all(|b|b.is_ascii_hexdigit()&&!b.is_ascii_uppercase()))
        .ok_or("SCRIPT_DEBUG_PROGRESS_CANDIDATE")?.to_owned();
    Ok(Candidate {version: if version==VERSION{VERSION}else if version==PROGRESS_VERSION{PROGRESS_VERSION}else{WORLD_PROGRESS_VERSION}, slot: slot.to_owned(), from, to, program_revision, transfer, mode:"progress-only", original_slot:"unchanged"})
}
