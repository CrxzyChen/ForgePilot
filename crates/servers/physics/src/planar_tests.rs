use super::tests::body;
use super::*;
#[test]
fn planar_sweep_slides_without_tunneling_and_restores_exactly() {
    let mut w = two::World::new([0.; 2], 2).unwrap();
    let mut a = body("actor:a", Motion::Kinematic, [0., 0.]);
    a.shape = Shape::Ball { radius: 0.25 };
    let mut wall = body("wall:a", Motion::Fixed, [1., 0.]);
    wall.shape = Shape::Box {
        half_extents: [0.1, 5.],
    };
    w.apply(&[Command::Insert(a), Command::Insert(wall)])
        .unwrap();
    let before = w.query_work();
    let move_ = w.move_planar_body("actor:a", [5., 1.]).unwrap();
    assert!(move_.translation[0] < 0.65);
    assert!(move_.translation[1] > 0.99);
    assert_eq!(move_.collisions, vec!["wall:a"]);
    assert!(!move_.saturated);
    assert!(w.query_work().requests - before.requests <= 3);
    assert_eq!(w.tick(), 0);
    let mut copy = two::World::restore(&w.checkpoint().unwrap()).unwrap();
    for tick in 0..20 {
        assert_eq!(
            w.move_planar_body("actor:a", [1., 0.1]).unwrap(),
            copy.move_planar_body("actor:a", [1., 0.1]).unwrap()
        );
        assert_eq!(w.step(tick).unwrap(), copy.step(tick).unwrap());
        assert_eq!(w.read("actor:a").unwrap(), copy.read("actor:a").unwrap());
    }
}
#[test]
fn planar_sweep_rejects_unsupported_body_and_bad_motion_before_mutating() {
    let mut w = two::World::new([0.; 2], 1).unwrap();
    let a = body("actor:a", Motion::Dynamic, [0., 0.]);
    w.apply(&[Command::Insert(a)]).unwrap();
    let before = w.read("actor:a").unwrap();
    assert!(w.move_planar_body("actor:a", [1., 0.]).is_err());
    assert_eq!(w.read("actor:a").unwrap(), before);
    assert!(w.validate_planar_motion("actor:a", [f32::NAN, 0.]).is_err());
}
