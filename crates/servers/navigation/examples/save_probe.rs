use ai_game_navigation::*;
use std::io::Read;
#[derive(serde::Serialize)]
struct Original {
    saved: String,
    trace: Vec<Vec<Observation>>,
}

fn geometry() -> Geometry {
    let mut g = Geometry {
        vertices: vec![],
        triangles: vec![],
        areas: vec![],
    };
    for z in 0..=10 {
        for x in 0..=12 {
            g.vertices.push([x as f32, 0., z as f32]);
        }
    }
    for z in 0..10 {
        for x in 0..12 {
            let a = z * 13 + x;
            g.triangles
                .extend([[a, a + 13, a + 1], [a + 1, a + 13, a + 14]]);
        }
    }
    g
}
fn agents() -> Vec<String> {
    vec!["actor:a".into(), "actor:b".into()]
}
fn trace(world: &mut World, tokens: &[Token]) -> Vec<Vec<Observation>> {
    let mut result: Vec<Vec<Observation>> = Vec::new();
    for _ in 0..40 {
        world.advance(1).unwrap();
        result.push(tokens.iter().map(|t| world.observe(t).unwrap()).collect());
    }
    assert!(
        result
            .last()
            .unwrap()
            .iter()
            .all(|o| matches!(o.state, State::Ready { .. }))
    );
    result
}
fn main() {
    let ids = agents();
    if std::env::args().nth(1).as_deref() == Some("continue") {
        let mut bytes = Vec::new();
        std::io::stdin()
            .take(524_289)
            .read_to_end(&mut bytes)
            .unwrap();
        let mut world = World::restore(
            "navigation:save-probe",
            &geometry(),
            Config::default(),
            ids.clone(),
            &bytes,
        )
        .unwrap();
        let tokens: Vec<_> = ids
            .into_iter()
            .map(|agent| Token {
                agent,
                version: 1,
                mesh_revision: 2,
            })
            .collect();
        println!(
            "{}",
            serde_json::to_string(&trace(&mut world, &tokens)).unwrap()
        );
    } else {
        let mut world = World::new(
            "navigation:save-probe".into(),
            &geometry(),
            Config::default(),
            ids.clone(),
        )
        .unwrap();
        for id in &ids {
            world
                .request(id, [1.5, 0.1, 4.], [10.5, 0.1, 4.], Filter::default())
                .unwrap();
        }
        let receipt = world
            .update_obstacles(
                1,
                &[ObstacleChange::Upsert {
                    obstacle: Obstacle {
                        id: "obstacle:wall".into(),
                        min: [5., 0., 2.],
                        max: [7., 2., 7.],
                    },
                }],
                &ids.into_iter()
                    .map(|agent| AgentAnchor {
                        agent,
                        position: [1.5, 0.1, 4.],
                    })
                    .collect::<Vec<_>>(),
            )
            .unwrap();
        world.advance(3).unwrap();
        assert!(
            receipt
                .replanned
                .iter()
                .all(|t| world.observe(t).unwrap().state == State::Searching)
        );
        let saved = String::from_utf8(world.save().unwrap()).unwrap();
        let trace = trace(&mut world, &receipt.replanned);
        println!(
            "{}",
            serde_json::to_string(&Original { saved, trace }).unwrap()
        );
    }
}
