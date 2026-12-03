//! Facts for conditional ports, never a license grant or a device implementation.
use serde::{Deserialize, Serialize};

pub const REQUEST_VERSION: &str = "restricted-platform-request/1";
pub const REPORT_VERSION: &str = "restricted-platform-report/1";
pub const MAX_REQUEST_BYTES: usize = 4096;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Kind { Console, Embedded }

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Mode { Interactive, Headless }

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Request {
    pub version: String,
    pub kind: Kind,
    pub port: String,
    pub mode: Mode,
}

impl Request {
    pub fn validate(&self) -> Result<(), &'static str> {
        if self.version != REQUEST_VERSION { return Err("RESTRICTED_PLATFORM_VERSION"); }
        let bytes = self.port.as_bytes();
        if bytes.is_empty() || bytes.len() > 64 || !bytes[0].is_ascii_lowercase()
            || !bytes.iter().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || *b == b'-' || *b == b'.') {
            return Err("RESTRICTED_PLATFORM_PORT");
        }
        Ok(())
    }
}

#[derive(Debug, Serialize)]
pub struct CompiledHost { pub os: &'static str, pub arch: &'static str }

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Prerequisites {
    pub port: &'static str,
    pub sdk_license: &'static str,
    pub toolchain: &'static str,
    pub device: &'static str,
}

#[derive(Debug, Serialize)]
pub struct Qualification {
    pub ordinary: &'static str,
    pub performance: &'static str,
    pub devices: &'static str,
    pub certification: &'static str,
    pub distribution: &'static str,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Report {
    pub version: &'static str,
    pub request: Request,
    pub compiled_host: CompiledHost,
    pub admission: &'static str,
    pub reason: &'static str,
    pub prerequisites: Prerequisites,
    pub qualification: Qualification,
    pub runtime_created: bool,
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn bounded_port_identity_and_version_are_independent_of_device_claims() {
        let mut r = Request { version: REQUEST_VERSION.into(), kind: Kind::Console, port: "vendor-target".into(), mode: Mode::Interactive };
        assert_eq!(r.validate(), Ok(()));
        for port in ["", "../sdk", "Vendor", "a/b", "设备", &"a".repeat(65)] {
            r.port = port.into();
            assert_eq!(r.validate(), Err("RESTRICTED_PLATFORM_PORT"));
        }
        r.port = "a".repeat(64);
        assert_eq!(r.validate(), Ok(()));
        r.version = "restricted-platform-request/2".into();
        assert_eq!(r.validate(), Err("RESTRICTED_PLATFORM_VERSION"));
    }
}
