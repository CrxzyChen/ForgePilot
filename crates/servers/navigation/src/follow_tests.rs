use super::*;
#[path = "blocked_follow_tests.rs"]
mod blocked_follow_tests;
#[path = "obstacle_tests.rs"]
mod obstacle_tests;
#[path = "persistence_tests.rs"]
mod persistence_tests;
use ai_game_physics::{Body, CharacterSettings, Command, Motion, Shape, three};

fn settings() -> FollowSettings {
    FollowSettings {
        speed: 2.,
        arrival_distance: 0.15,
    }
}
fn body(id: &str, position: [f32; 3], shape: Shape<3>, motion: Motion) -> Body<3> {
    Body {
        id: id.into(),
        motion,
        position,
        shape,
        density: 1.,
        restitution: 0.,
        friction: 0.5,
        sensor: false,
        memberships: 1,
        filter: 1,
    }
}
fn physics() -> three::World {
    let mut p = three::World::new([0.; 3], 3).unwrap();
    p.apply(&[
        Command::Insert(body(
            "fixture:floor",
            [6., -0.1, 5.],
            Shape::Box {
                half_extents: [6., 0.1, 5.],
            },
            Motion::Fixed,
        )),
        Command::Insert(body(
            "fixture:wall",
            [6., 1., 4.5],
            Shape::Box {
                half_extents: [1., 1., 2.5],
            },
            Motion::Fixed,
        )),
        Command::Insert(body(
            "actor:a",
            [1.5, 0.76, 4.],
            Shape::Capsule {
                half_height: 0.5,
                radius: 0.25,
            },
            Motion::Kinematic,
        )),
    ])
    .unwrap();
    p
}
fn anchor(p: &three::World) -> [f32; 3] {
    let mut position = p.read("actor:a").unwrap().position;
    position[1] -= 0.66;
    position
}
fn tick(w: &mut World, p: &mut three::World, t: &Token) -> Follow {
    w.advance(8).unwrap();
    let result = w.follow(t, anchor(p), settings()).unwrap();
    assert!(glam::Vec3::from_array(result.translation).length() <= 2. / 60. + 0.000001);
    if result.translation != [0.; 3] {
        p.move_character_body("actor:a", result.translation, CharacterSettings::default())
            .unwrap();
    }
    p.step(p.tick()).unwrap();
    result
}
fn begin(w: &mut World, p: &three::World, target: [f32; 3]) -> Token {
    w.request("actor:a", anchor(p), target, Filter::default())
        .unwrap()
}

#[test]
fn real_character_follows_obstacle_route_and_repeats_exactly() {
    let mut runs = Vec::new();
    for _ in 0..3 {
        let mut w = world("hole");
        let mut p = physics();
        let t = begin(&mut w, &p, [10.5, 0.1, 4.]);
        let mut trace = Vec::new();
        let mut arrived = false;
        for _ in 0..1200 {
            let result = tick(&mut w, &mut p, &t);
            let position = anchor(&p);
            assert!(
                !(position[0] > 5. && position[0] < 7. && position[2] > 2. && position[2] < 7.)
            );
            trace.push((position, result.state.clone()));
            if result.state == FollowState::Arrived {
                assert_eq!(result.translation, [0.; 3]);
                assert!(
                    glam::Vec3::from_array(position).distance(glam::vec3(10.5, 0.1, 4.)) <= 0.15
                );
                arrived = true;
                break;
            }
        }
        assert!(
            arrived,
            "physical character did not arrive: {:?}",
            anchor(&p)
        );
        assert_eq!(w.work().cooks, 1);
        assert_eq!(w.work().query_starts, 1);
        assert_eq!(p.work().checkpoint_captures, 0);
        runs.push(trace);
    }
    assert_eq!(runs[0], runs[1]);
    assert_eq!(runs[1], runs[2]);
}

#[test]
fn real_character_crosses_corners_with_quantized_height_error() {
    let mut w = world("hole");
    let mut p = physics();
    let t = begin(&mut w, &p, [10.5, 0.1, 4.]);
    let mut arrived = false;
    for step in 0..1200 {
        w.advance(8).unwrap();
        let mut actual = anchor(&p);
        // The collider surface and rasterized navigation surface differ by half a cell.
        actual[1] += 0.05;
        let follow = w.follow_step(&t, actual, settings(), step).unwrap();
        assert!(!(actual[0] > 5. && actual[0] < 7. && actual[2] > 2. && actual[2] < 7.));
        if follow.state == FollowState::Arrived {
            assert!(glam::Vec3::from_array(actual).distance(glam::vec3(10.5, 0.1, 4.)) <= 0.15);
            arrived = true;
            break;
        }
        if follow.translation != [0.; 3] {
            p.move_character_body("actor:a", follow.translation, CharacterSettings::default())
                .unwrap();
        }
        p.step(p.tick()).unwrap();
    }
    assert!(arrived, "quantized corner blocked at {:?}", anchor(&p));
    assert_eq!(w.work().follow_terminal_failures, 0);
}

#[test]
fn corner_height_tolerance_cannot_skip_another_floor_or_relax_destination() {
    let mut w = world("hole");
    let t = w
        .request(
            "actor:a",
            [1.5, 0.1, 4.],
            [10.5, 0.1, 4.],
            Filter::default(),
        )
        .unwrap();
    for _ in 0..64 {
        w.advance(8).unwrap();
    }
    let State::Ready { points } = w.observe(&t).unwrap().state else {
        panic!("route")
    };
    assert!(points.len() > 2);
    let mut below = points[1];
    below[1] -= w.config.cell_height + 0.02;
    let f = w.follow(&t, below, settings()).unwrap();
    assert_eq!(f.state, FollowState::Moving);
    assert_eq!(w.task(&t).unwrap().corner, 1);
    assert!(f.translation[1] > 0.);
    assert!(f.translation[0].abs() < 0.00001 && f.translation[2].abs() < 0.00001);
    let task = w.agents.get_mut("actor:a").unwrap().task.as_mut().unwrap();
    task.corner = points.len() - 1;
    let mut destination = *points.last().unwrap();
    destination[1] += settings().arrival_distance + 0.01;
    assert_eq!(
        w.follow(&t, destination, settings()).unwrap().state,
        FollowState::Moving
    );
}

#[test]
fn cancellation_and_retarget_use_actual_body_without_old_motion() {
    let mut w = world("hole");
    let mut p = physics();
    let t = begin(&mut w, &p, [10.5, 0.1, 4.]);
    assert_eq!(
        w.follow(&t, anchor(&p), settings()).unwrap().state,
        FollowState::Waiting
    );
    for _ in 0..40 {
        tick(&mut w, &mut p, &t);
    }
    let stopped = p.read("actor:a").unwrap();
    w.cancel(&t).unwrap();
    for _ in 0..10 {
        let result = tick(&mut w, &mut p, &t);
        assert_eq!(
            result,
            Follow {
                state: FollowState::Stopped,
                translation: [0.; 3]
            }
        );
    }
    assert_eq!(p.read("actor:a").unwrap(), stopped);
    let next = begin(&mut w, &p, [1.5, 0.1, 4.]);
    assert_eq!(
        w.follow(&t, anchor(&p), settings()).unwrap_err().code,
        "NAV_STALE_REQUEST"
    );
    let mut arrived = false;
    for _ in 0..1200 {
        if tick(&mut w, &mut p, &next).state == FollowState::Arrived {
            arrived = true;
            break;
        }
    }
    assert!(arrived);
    assert!(glam::Vec3::from_array(anchor(&p)).distance(glam::vec3(1.5, 0.1, 4.)) <= 0.15);
    w.replace_geometry(&geometry("barrier"), Config::default())
        .unwrap();
    assert_eq!(
        w.follow(&next, anchor(&p), settings()).unwrap_err().code,
        "NAV_STALE_REQUEST"
    );
}

#[test]
fn physical_blockage_never_reports_planned_arrival_and_invalid_input_is_atomic() {
    let mut w = world("open");
    let mut p = physics();
    let t = begin(&mut w, &p, [10.5, 0.1, 4.]);
    finish(&mut w, &t);
    let cursor = w.agents["actor:a"].task.as_ref().unwrap().corner;
    for (position, speed, tolerance) in [
        ([f32::NAN, 0., 0.], 2., 0.15),
        (anchor(&p), f32::INFINITY, 0.15),
        (anchor(&p), 2., 0.),
        (anchor(&p), -1., 0.15),
    ] {
        assert_eq!(
            w.follow(
                &t,
                position,
                FollowSettings {
                    speed,
                    arrival_distance: tolerance
                }
            )
            .unwrap_err()
            .code,
            "NAV_FOLLOW_INVALID"
        );
        assert_eq!(w.agents["actor:a"].task.as_ref().unwrap().corner, cursor);
    }
    for _ in 0..1200 {
        assert_ne!(tick(&mut w, &mut p, &t).state, FollowState::Arrived);
    }
    let position = anchor(&p);
    assert!(position[0] > 4. && position[0] < 4.76);
    assert_eq!(w.work().query_starts, 1);
}
