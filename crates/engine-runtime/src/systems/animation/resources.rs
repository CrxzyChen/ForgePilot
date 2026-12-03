//! Cold resource bounds are independent of ordinary SDK component charges.
use super::*;
pub(crate) fn profile_bytes(value: &Value, code: &'static str) -> Result<Vec<u8>, ExecutionError> {
    struct Bounded(Vec<u8>);
    impl std::io::Write for Bounded {
        fn write(&mut self, bytes: &[u8]) -> std::io::Result<usize> {
            if self.0.len().saturating_add(bytes.len()) > 256 * 1024 {
                return Err(std::io::Error::new(
                    std::io::ErrorKind::InvalidInput,
                    "Controller resource byte budget",
                ));
            }
            self.0.extend_from_slice(bytes);
            Ok(bytes.len())
        }
        fn flush(&mut self) -> std::io::Result<()> { Ok(()) }
    }
    let mut output = Bounded(Vec::new());
    serde_json::to_writer(&mut output, value).map_err(|e| failure(code, e))?;
    Ok(output.0)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn cold_resource_bounds_do_not_expand_sdk_component_limits() {
        let value = json!({"resource": "x".repeat(40 * 1024)});
        assert_eq!(crate::native_components::value_charge(&value).unwrap_err().code, "SDK_VALUE_LIMIT");
        assert!(profile_bytes(&value, "SDK_ANIMATION_ROOT_INVALID").unwrap().len() < 256 * 1024);
        let excessive = json!({"resource": "x".repeat(256 * 1024)});
        for code in ["SDK_ANIMATION_ROOT_INVALID", "SDK_ANIMATION_DEFORMATION_INVALID"] {
            assert_eq!(profile_bytes(&excessive, code).unwrap_err().code, code);
        }
        assert_eq!(profile_bytes(&json!({"a": 1}), "SDK_ANIMATION_ROOT_INVALID").unwrap(), b"{\"a\":1}");
    }
}
