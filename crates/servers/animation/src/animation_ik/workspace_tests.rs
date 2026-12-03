use super::*;
use crate::animation_hierarchy::{AdmittedHierarchy, LOCAL_MATRIX_EVALUATIONS};

fn bones() -> Vec<Node> {
    (0..16)
        .map(|i| Node {
            id: format!("bone:{i}"),
            parent_id: match i {
                0 => None,
                1 => Some("bone:0".into()),
                2 => Some("bone:1".into()),
                _ => Some("bone:0".into()),
            },
            pose: Pose {
                translation: [0.0, 1.0, -0.0],
                rotation: [0.0, 0.0, 0.0, 1.0],
                scale: [1.0; 3],
            },
        })
        .collect()
}
fn constraint() -> Constraint {
    Constraint {
        root_bone_id: "bone:0".into(),
        joint_bone_id: "bone:1".into(),
        tip_bone_id: "bone:2".into(),
        target: [1.0, 2.0, 0.0],
        pole: [0.0, 0.0, 1.0],
        min_bend: 0.0,
        max_bend: std::f64::consts::PI,
        weight: 0.75,
    }
}
fn bits(poses: &BTreeMap<String, Pose>) -> Vec<(&str, Vec<u64>)> {
    poses
        .iter()
        .map(|(id, p)| {
            (
                id.as_str(),
                p.translation
                    .iter()
                    .chain(&p.rotation)
                    .chain(&p.scale)
                    .map(|v| v.to_bits())
                    .collect(),
            )
        })
        .collect()
}
#[test]
fn admitted_ik_local_matrix_work_is_initial_skeleton_plus_two_changes() {
    let n = bones();
    let plan = AdmittedHierarchy::new(n.clone()).unwrap();
    let c = constraint();
    LOCAL_MATRIX_EVALUATIONS.with(|n| n.set(0));
    let original = solve_pose(&n, &BTreeMap::new(), &c).unwrap();
    let original_work = LOCAL_MATRIX_EVALUATIONS.with(|n| n.replace(0));
    let actual = solve_pose_admitted(&plan, &BTreeMap::new(), &c).unwrap();
    let actual_work = LOCAL_MATRIX_EVALUATIONS.with(|n| n.replace(0));
    assert_eq!(bits(&actual), bits(&original));
    assert_eq!(original_work, 48);
    eprintln!("IK_MATRIX_WORK original={original_work} admitted={actual_work}");
    assert_eq!(actual_work, 18);
}

fn full_admitted(
    plan: &AdmittedHierarchy,
    sampled: &BTreeMap<String, Pose>,
    c: &Constraint,
) -> Result<BTreeMap<String, Pose>, String> {
    solve_pose_with_matrices(
        plan.nodes(),
        sampled,
        c,
        IkMatrices::FullAdmitted {
            hierarchy: plan,
            world: BTreeMap::new(),
        },
    )
}
#[test]
fn admitted_ik_all_pose_bits_partial_reordered_nonroot_and_unrelated_samples() {
    let mut compared = 0;
    for reversed in [false, true] {
        for nonroot in [false, true] {
            let mut n = bones();
            if nonroot {
                n[0].parent_id = Some("bone:15".into());
                n[15].parent_id = None;
                n[15].pose.rotation = DQuat::from_rotation_y(0.3).to_array();
                n[15].pose.scale = [1.2; 3];
            }
            if reversed {
                n.reverse();
            }
            let plan = AdmittedHierarchy::new(n.clone()).unwrap();
            for phase in 0..120 {
                let mut sampled = BTreeMap::new();
                for (i, node) in n.iter().enumerate() {
                    if (phase + i) % 3 == 0 {
                        continue;
                    }
                    let mut p = node.pose.clone();
                    p.rotation = (DQuat::from_array(p.rotation)
                        * DQuat::from_rotation_z(phase as f64 * 0.002))
                    .to_array();
                    p.translation[0] = phase as f64 * 0.001;
                    sampled.insert(node.id.clone(), p);
                }
                // The general solver preserves unrelated sampled keys without
                // treating them as skeleton inputs, including their bit patterns.
                let mut foreign = n[0].pose.clone();
                foreign.translation[0] = f64::from_bits(0x7ff8000000000042);
                sampled.insert("node:unrelated".into(), foreign);
                let before = bits(&sampled);
                let mut c = constraint();
                c.target = [(phase as f64 * 0.1).sin() * 3.0, 2.0, 0.5];
                c.pole = if phase % 2 == 0 {
                    [0.0; 3]
                } else {
                    [0.0, 0.0, 1.0]
                };
                c.weight = [0.0, 0.25, 1.0][phase % 3];
                let expected = solve_pose(&n, &sampled, &c).unwrap();
                let old = full_admitted(&plan, &sampled, &c).unwrap();
                let actual = solve_pose_admitted(&plan, &sampled, &c).unwrap();
                assert_eq!(bits(&actual), bits(&expected));
                assert_eq!(bits(&actual), bits(&old));
                assert_eq!(bits(&sampled), before);
                compared += actual.len();
            }
        }
    }
    assert_eq!(compared, 8160);
}
#[test]
fn admitted_ik_dynamic_failure_precedence_and_fresh_recovery() {
    let n = bones();
    let plan = AdmittedHierarchy::new(n.clone()).unwrap();
    for fault in 0..14 {
        let mut sampled: BTreeMap<_, _> =
            n.iter().map(|n| (n.id.clone(), n.pose.clone())).collect();
        let mut c = constraint();
        match fault {
            0 => sampled.get_mut("bone:15").unwrap().translation[0] = f64::NAN,
            1 => sampled.get_mut("bone:15").unwrap().rotation = [0.0; 4],
            2 => sampled.get_mut("bone:0").unwrap().scale = [f64::MAX; 3],
            3 => sampled.get_mut("bone:1").unwrap().scale = [-1.0; 3],
            4 => sampled.get_mut("bone:2").unwrap().scale = [1.0, 2.0, 1.0],
            5 => c.target[0] = f64::INFINITY,
            6 => c.pole[0] = f64::NAN,
            7 => c.weight = -1.0,
            8 => c.max_bend = f64::NAN,
            9 => c.min_bend = 4.0,
            10 => c.tip_bone_id = "bone:14".into(),
            11 => {
                c.weight = f64::NAN;
                sampled.get_mut("bone:15").unwrap().rotation = [0.0; 4];
            }
            12 => {
                c.target[0] = f64::NAN;
                sampled.get_mut("bone:1").unwrap().scale = [0.0; 3];
            }
            _ => {
                sampled.get_mut("bone:0").unwrap().scale = [f64::MAX; 3];
                sampled.get_mut("bone:15").unwrap().rotation = [0.0; 4];
            }
        }
        let expected = solve_pose(&n, &sampled, &c).unwrap_err();
        assert_eq!(
            solve_pose_admitted(&plan, &sampled, &c).unwrap_err(),
            expected,
            "fault {fault}"
        );
        assert_eq!(full_admitted(&plan, &sampled, &c).unwrap_err(), expected);
        let fresh = solve_pose_admitted(&plan, &BTreeMap::new(), &constraint()).unwrap();
        assert_eq!(
            bits(&fresh),
            bits(&solve_pose(&n, &BTreeMap::new(), &constraint()).unwrap())
        );
    }
}
#[test]
fn matrix_workspace_late_first_and_second_update_overflow_and_invalid_rotation() {
    for changed in ["bone:0", "bone:1"] {
        let n = bones();
        let plan = AdmittedHierarchy::new(n.clone()).unwrap();
        let mut poses: BTreeMap<_, _> = n.iter().map(|n| (n.id.clone(), n.pose.clone())).collect();
        let child = if changed == "bone:0" {
            "bone:14"
        } else {
            "bone:2"
        };
        poses.get_mut(child).unwrap().translation = [1.3e308, 1.3e308, 0.0];
        let mut workspace = plan.workspace(&poses).unwrap();
        if changed == "bone:1" {
            workspace.update("bone:0", &poses["bone:0"]).unwrap();
        }
        poses.get_mut(changed).unwrap().rotation =
            DQuat::from_rotation_z(-std::f64::consts::FRAC_PI_4).to_array();
        let expected = world_matrices(&n, &poses).unwrap_err();
        assert_eq!(expected, "Animation matrix overflow");
        assert_eq!(
            workspace.update(changed, &poses[changed]).unwrap_err(),
            expected
        );
        let mut workspace = plan.workspace(&BTreeMap::new()).unwrap();
        let mut bad = n[0].pose.clone();
        bad.rotation = [0.0; 4];
        assert_eq!(
            workspace.update(changed, &bad).unwrap_err(),
            "Invalid animation pose"
        );
    }
}
#[test]
fn admitted_ik_bounded_alternating_timing_diagnostic() {
    use std::{hint::black_box, time::Instant};
    let n = bones();
    let plan = AdmittedHierarchy::new(n).unwrap();
    let sampled = BTreeMap::new();
    let mut rows = Vec::new();
    for repetition in 0..3 {
        for group in 0..144 {
            let mut c = constraint();
            c.target[0] = 0.5 + group as f64 * 0.005;
            let mut times = [0.0; 2];
            let mut results = Vec::new();
            for pass in 0..2 {
                let candidate = (pass + group + repetition) % 2;
                let start = Instant::now();
                let out: Vec<_> = (0..32)
                    .map(|_| {
                        if candidate == 1 {
                            solve_pose_admitted(
                                black_box(&plan),
                                black_box(&sampled),
                                black_box(&c),
                            )
                            .unwrap()
                        } else {
                            full_admitted(black_box(&plan), black_box(&sampled), black_box(&c))
                                .unwrap()
                        }
                    })
                    .collect();
                times[candidate] = start.elapsed().as_secs_f64() * 1000.0;
                results.push(out);
            }
            for (a, b) in results[0].iter().zip(&results[1]) {
                assert_eq!(bits(a), bits(b));
            }
            if group >= 24 {
                rows.push(serde_json::json!({"repetition":repetition,"group":group,"oldAdmittedMs":times[0],"workspaceMs":times[1]}));
            }
        }
    }
    assert_eq!(rows.len(), 360);
    eprintln!(
        "IK_TIMING_DIAGNOSTIC {}",
        serde_json::to_string(&rows).unwrap()
    );
}
