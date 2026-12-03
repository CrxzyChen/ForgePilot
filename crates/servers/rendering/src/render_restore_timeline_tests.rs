use super::*;

#[test]
fn restore_mode_keeps_handoff_when_resource_polling_exceeds_capacity() {
    const CHILD: &str = "AIGAME_RESTORE_TIMELINE_TEST_CHILD";
    const TEST: &str = "render_timeline::restore_tests::restore_mode_keeps_handoff_when_resource_polling_exceeds_capacity";
    if std::env::var_os(CHILD).is_none() {
        // Selection is process-global OnceLock state: never mutate it beneath
        // other tests or depend on the order in which their probes ran.
        let output = std::process::Command::new(std::env::current_exe().unwrap())
            .args(["--exact", TEST, "--nocapture"])
            .env(CHILD, "1")
            .env("AI_GAME_PLAYER_RENDER_TIMELINE", "restore")
            .output()
            .unwrap();
        assert!(
            output.status.success(),
            "isolated restore diagnostic check: {} {}",
            String::from_utf8_lossy(&output.stdout),
            String::from_utf8_lossy(&output.stderr)
        );
        let stdout = String::from_utf8_lossy(&output.stdout);
        assert!(
            stdout.contains(TEST) && stdout.contains("1 passed; 0 failed"),
            "child did not execute the exact regression: {stdout}"
        );
        return;
    }
    assert_eq!(
        std::env::var("AI_GAME_PLAYER_RENDER_TIMELINE").unwrap(),
        "restore"
    );
    assert!(enabled() && restore() && !tails() && !scheduling());
    assert_eq!(LIMIT, 131_072);
    assert_eq!(row_limit(scheduling()), LIMIT);
    TRACE.with(|c| {
        *c.borrow_mut() = Trace {
            owner: "render",
            tick: 41,
            ..Trace::default()
        }
    });

    let start = Instant::now();
    for _ in 0..=LIMIT {
        // Exercise the real entry points which previously filled a long trace;
        // checking only the whitelist predicate would miss direct writers.
        count("command.count.group-repeat");
        runtime_interval("runtimeAnimation", start, start);
        assert!(ResourceRead::capture("fixture:texture").is_none());
        dependency_wait("fixture:mesh", "fixture:texture");
        drop(sum_scope("resource.texture-mip-level"));
        drop(resource_scope("animation.readback-poll"));
        drop(scope("static-upload.advance"));
        point("render.wait", 41);
    }
    TRACE.with(|c| {
        let t = c.borrow();
        assert!(t.rows.is_empty() && t.sums.is_empty() && t.frame.is_empty());
        assert!(t.resource_reads.is_empty() && t.dependency_waits.is_empty());
        assert_eq!(
            (
                t.omitted,
                t.resource_reads_omitted,
                t.dependency_waits_omitted
            ),
            (0, 0, 0)
        );
    });

    const HANDOFF: [&str; 6] = [
        "simulation.restore-delivery-ready",
        "window.restore-barrier-queued",
        "render.restore-barrier-start",
        "render.restore-barrier-ready",
        "window.restore-install-start",
        "window.restore-identity-ready",
    ];
    for stage in HANDOFF {
        point(stage, 41);
    }
    at("render.context-queued", 41, Instant::now());
    point("render.context-taken", 41);
    point("render.context-ready", 41);
    point("render.presented", 41);
    TRACE.with(|c| {
        let mut t = c.borrow_mut();
        let stages: Vec<_> = t.rows.iter().map(|r| r.stage).collect();
        let expected: Vec<_> = HANDOFF
            .into_iter()
            .chain([
                "render.context-queued",
                "render.context-taken",
                "render.context-ready",
                "render.presented",
            ])
            .collect();
        assert_eq!(stages, expected);
        assert!(
            t.rows
                .iter()
                .all(|r| r.tick == 41 && r.start_ns <= r.end_ns && r.samples.is_none())
        );
        assert_eq!(t.omitted, 0);
        assert!(t.sums.is_empty());
        *t = Trace::default();
    });
}
