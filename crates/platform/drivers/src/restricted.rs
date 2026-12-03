//! The current build has no licensed console/embedded adapter. Report that fact
//! without probing devices, loading libraries, or impersonating a target port.
use ai_game_platform_api::restricted::{CompiledHost, Prerequisites, Qualification, Report, Request, REPORT_VERSION};

pub fn preflight(request: Request) -> Result<Report, &'static str> {
    request.validate()?;
    Ok(Report {
        version: REPORT_VERSION,
        request,
        compiled_host: CompiledHost { os: std::env::consts::OS, arch: std::env::consts::ARCH },
        admission: "REJECTED",
        reason: "RESTRICTED_PORT_NOT_IMPLEMENTED",
        prerequisites: Prerequisites { port: "NOT_IMPLEMENTED", sdk_license: "NOT_PROVIDED", toolchain: "NOT_PROVIDED", device: "NOT_PROVIDED" },
        qualification: Qualification { ordinary: "NOT_RUN", performance: "NOT_QUALIFIED", devices: "NOT_QUALIFIED", certification: "NOT_RUN", distribution: "NOT_RUN" },
        runtime_created: false,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use ai_game_platform_api::restricted::{Kind, Mode, REQUEST_VERSION};
    #[test]
    fn interactive_and_headless_never_fall_back_to_desktop() {
        for kind in [Kind::Console, Kind::Embedded] {
            for mode in [Mode::Interactive, Mode::Headless] {
                let request = Request { version: REQUEST_VERSION.into(), kind: kind.clone(), port: "unavailable-target".into(), mode };
                let report = preflight(request.clone()).unwrap();
                assert_eq!(report.request, request);
                assert_eq!(report.admission, "REJECTED");
                assert_eq!(report.prerequisites.port, "NOT_IMPLEMENTED");
                assert_eq!(report.prerequisites.sdk_license, "NOT_PROVIDED");
                assert_eq!(report.qualification.ordinary, "NOT_RUN");
                assert!(!report.runtime_created);
            }
        }
    }
    #[test]
    fn requests_cannot_supply_sdk_paths_or_fake_registration() {
        let text = r#"{"version":"restricted-platform-request/1","kind":"console","port":"target","mode":"interactive","sdk":"/tmp/sdk"}"#;
        assert!(serde_json::from_str::<Request>(text).is_err());
        let request = Request { version: "bad".into(), kind: Kind::Console, port: "target".into(), mode: Mode::Headless };
        assert_eq!(preflight(request).unwrap_err(), "RESTRICTED_PLATFORM_VERSION");
    }
}
