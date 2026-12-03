use super::*;
#[test]
fn borrowed_metadata_matches_owned_canonical_bytes_with_navigation() {
    let mut metadata: Metadata = serde_json::from_value(serde_json::json!({
        "components":{"version":3,"execution_revision":"source:借用","tick":121,"objects":["actor:one"],"components":[],
            "state":{"inputs":{},"random":1801,"systems":{},"pending_events":[]}},
        "driver":{"dimension":3,"revision":"source:借用","source_digest":vec![0;32],"bindings":[],"born":[],"character_results":{}}
    })).unwrap();
    for navigation in [None, Some(serde_json::from_value(serde_json::json!({
        "version":"native-navigation-driver-save/1", "world":"{\"state\":\"line\\n\\\"\"}", "snapshots":{}
    })).unwrap())] {
        metadata.navigation = navigation;
        let owned = serde_json::to_vec(&metadata).unwrap();
        let borrowed = serde_json::to_vec(&MetadataRef { components:&metadata.components,
            driver:&metadata.driver, navigation:metadata.navigation.as_ref(), partitions:None }).unwrap();
        assert_eq!(borrowed, owned);
        let envelope = encode_version(&borrowed, b"untrusted solver", metadata.navigation.is_some()).unwrap();
        assert!(UntrustedNativePhysicsCheckpoint::read(envelope.as_slice()).is_ok());
    }
}
#[test]
fn physics_external_envelope_bounds_and_integrity() {
    let json = br#"{"components":{"version":3,"execution_revision":"x","tick":0,"objects":[],"components":[],"state":{"inputs":{},"random":1,"systems":{},"pending_events":[]}},"driver":{"dimension":2,"revision":"x","source_digest":[0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],"bindings":[],"born":[],"character_results":{}}}"#;
    let metadata: Metadata = serde_json::from_slice(json).unwrap();
    let canonical = serde_json::to_vec(&metadata).unwrap();
    let bytes = encode(&canonical, b"untrusted solver").unwrap();
    // Reading syntax does not admit solver state.
    assert!(UntrustedNativePhysicsCheckpoint::read(bytes.as_slice()).is_ok());
    for case in 0..5 {
        let mut bad = bytes.clone();
        match case {
            0 => bad[0] ^= 1,
            1 => {
                bad.pop();
            }
            2 => bad.push(0),
            3 => bad[HEADER] ^= 1,
            _ => bad[16] ^= 1,
        }
        assert!(UntrustedNativePhysicsCheckpoint::read(bad.as_slice()).is_err());
    }
    for metadata in [
        [b" ".as_slice(), canonical.as_slice()].concat(),
        [b"{\"components\":null,".as_slice(), &canonical[1..]].concat(),
        [b"{\"unexpected\":0,".as_slice(), &canonical[1..]].concat(),
    ] {
        let bad = encode(&metadata, b"untrusted solver").unwrap();
        assert!(UntrustedNativePhysicsCheckpoint::read(bad.as_slice()).is_err());
    }
    struct Endless {
        header: Vec<u8>,
        read: usize,
    }
    impl Read for Endless {
        fn read(&mut self, out: &mut [u8]) -> std::io::Result<usize> {
            for (i, byte) in out.iter_mut().enumerate() {
                *byte = self.header.get(self.read + i).copied().unwrap_or(0);
            }
            self.read += out.len();
            Ok(out.len())
        }
    }
    for (metadata, solver) in [
        (METADATA_LIMIT + 1, 1),
        (1, SOLVER_LIMIT + 1),
        (0, 1),
        (1, 0),
    ] {
        let mut header = bytes[..HEADER].to_vec();
        header[8..12].copy_from_slice(&(metadata as u32).to_le_bytes());
        header[12..16].copy_from_slice(&(solver as u32).to_le_bytes());
        let mut reader = Endless { header, read: 0 };
        assert_eq!(
            UntrustedNativePhysicsCheckpoint::read(&mut reader)
                .unwrap_err()
                .code,
            "SDK_PHYSICS_SAVE_LIMIT"
        );
        assert_eq!(reader.read, HEADER);
    }
    let mut header = bytes[..HEADER].to_vec();
    header[8..12].copy_from_slice(&1u32.to_le_bytes());
    header[12..16].copy_from_slice(&1u32.to_le_bytes());
    let mut reader = Endless { header, read: 0 };
    assert!(UntrustedNativePhysicsCheckpoint::read(&mut reader).is_err());
    assert_eq!(reader.read, HEADER + 3);
}

#[test]
fn physics_external_json_preserves_binary_floats() {
    for value in [
        1.9938688278198242_f64,
        f64::MIN_POSITIVE,
        f64::MAX,
        -0.0,
        0.1,
    ] {
        let bytes = serde_json::to_vec(&value).unwrap();
        let restored: f64 = serde_json::from_slice(&bytes).unwrap();
        assert_eq!(value.to_bits(), restored.to_bits());
    }
}
