//! Local protocol verifier; not included in game exports.
use ai_game_application::observation::restore as restore_profile;
struct ProbeContext;
impl ai_game_storage::Context for ProbeContext {
    type Root = std::path::Path;
    type OwnedRoot = std::path::PathBuf;
    type Files = ai_game_platform_drivers::files::NativeFiles;
    fn save_mark(stage: ai_game_storage::context::Stage) {
        native_save_profile::mark(stage);
    }
    fn restore_mark(stage: &'static str) {
        restore_profile::mark(stage);
    }
    fn restore_accumulate(stage: &'static str) {
        restore_profile::accumulate(stage);
    }
}
use ai_game_application::observation::save as native_save_profile;
use std::io::{self, Read};
fn main() -> Result<(), Box<dyn std::error::Error>> {
    let mut input = String::new();
    io::stdin().read_to_string(&mut input)?;
    let request: serde_json::Value = serde_json::from_str(&input)?;
    let root = std::path::Path::new(request["root"].as_str().ok_or("missing root")?);
    let result = ai_game_storage::container::execute::<ProbeContext>(
        Some(root),
        request["gameId"].as_str().ok_or("missing gameId")?,
        request["requests"].as_array().ok_or("missing requests")?,
    )?;
    println!("{}", serde_json::to_string(&result)?);
    Ok(())
}

// Preserve the three original probe-target oracle executions after extraction.
#[test]
fn stages_are_exclusive_and_repeated_stages_accumulate() {
    ai_game_application::observation::save::tests::stages_are_exclusive_and_repeated_stages_accumulate();
}
#[test]
fn cold_observation_is_bounded_and_exclusive() {
    ai_game_application::observation::restore::tests::cold_observation_is_bounded_and_exclusive();
}
#[test]
fn repeated_partition_stages_accumulate_exclusive_slices_in_bounded_rows() {
    ai_game_application::observation::restore::tests::repeated_partition_stages_accumulate_exclusive_slices_in_bounded_rows();
}
