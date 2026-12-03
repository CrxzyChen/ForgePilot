//! Explicit real-device capacity probe; this is not game/window qualification.

#[cfg(not(test))]
fn main() {
    let result = pollster::block_on(ai_game_rendering::diagnostics::window_capacity::run());
    match result {
        Ok(value) => println!("{value}"),
        Err(error) => {
            println!("{}", serde_json::json!({"status":"FAIL","error":error}));
            std::process::exit(1);
        }
    }
}

#[cfg(test)]
fn main() {}
