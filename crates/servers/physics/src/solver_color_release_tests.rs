use crate::checkpoint_storage::{array, field, uint};
use crate::{Command, Motion, UntrustedCheckpoint, tests::body};
use ciborium::Value;
#[test]
fn solver_colors_are_released_over_repeated_collider_removal() {
    macro_rules! run {
        ($module:ident,$n:literal) => {{
            let mut world = crate::$module::World::new([0.; $n], 2).unwrap();
            for tick in 0..160 {
                if tick > 0 {
                    world
                        .apply(&[
                            Command::Remove {
                                id: "color:a".into(),
                            },
                            Command::Remove {
                                id: "color:b".into(),
                            },
                        ])
                        .unwrap();
                }
                let mut p = [0.; $n];
                p[0] = 0.8;
                world
                    .apply(&[
                        Command::Insert(body("color:a", Motion::Dynamic, [0.; $n])),
                        Command::Insert(body("color:b", Motion::Dynamic, p)),
                    ])
                    .unwrap();
                world.step(tick).unwrap();
                let saved = world.checkpoint().unwrap();
                let value: Value = ciborium::from_reader(saved.payload()).unwrap();
                let narrow = field(&array(&value).unwrap()[3], "narrow_phase").unwrap();
                let edges = array(
                    field(
                        field(field(narrow, "contact_graph").unwrap(), "graph").unwrap(),
                        "edges",
                    )
                    .unwrap(),
                )
                .unwrap();
                assert_eq!(edges.len(), 1);
                let rigid = field(
                    field(field(&edges[0], "weight").unwrap(), "contacts").unwrap(),
                    "Rigid",
                )
                .unwrap();
                assert_eq!(
                    uint(field(rigid, "solver_color").unwrap()).unwrap(),
                    0,
                    "{} cycle {} leaked a solver color",
                    stringify!($module),
                    tick
                );
                UntrustedCheckpoint::read(saved.encode_untrusted().unwrap().as_slice())
                    .unwrap()
                    .validate_physical_state()
                    .unwrap();
            }
        }};
    }
    run!(two, 2);
    run!(three, 3);
}
