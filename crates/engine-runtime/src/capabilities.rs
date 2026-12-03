//! Declarations of the simulation providers actually linked into this Runtime.
pub fn declarations() -> [ai_game_core::capabilities::Declaration; 7] {
    [ai_game_navigation::regional_graph_capability_declaration(),ai_game_physics::assembly_capability_declaration(),ai_game_navigation::planar_avoidance_capability_declaration(),ai_game_physics::compound_joint_capability_declaration(),ai_game_physics::capability_declaration(), ai_game_navigation::capability_declaration(),
        ai_game_animation::capability_declaration()]
}
