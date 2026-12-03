#[test]
fn environment_visibility_versions_bounds_and_projection() {
    ai_game_rendering::inspection::environment_visibility_versions_bounds_and_projection(|bytes| {
        ai_game_runtime::admission::ComponentSchemas::from_json(bytes)
            .map(|_| ())
            .map_err(|_| ())
    });
}
