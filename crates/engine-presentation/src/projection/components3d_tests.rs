use super::*;

const IDENTITY: Affine3D = [1., 0., 0., 0., 1., 0., 0., 0., 1., 0., 0., 0.];
fn row(key: &str, kind: Option<&str>, enabled: bool, value: Value) -> (String, ComponentData) {
    (
        key.into(),
        ComponentData {
            enabled,
            component_type: kind.map(str::to_owned),
            value,
        },
    )
}
fn mesh(value: Value) -> (String, ComponentData) {
    row("component:mesh", Some("render:mesh3d"), true, value)
}
fn material(value: Value) -> (String, ComponentData) {
    row("component:material", Some("render:material"), true, value)
}
fn camera(value: Value) -> (String, ComponentData) {
    row("component:camera", Some("render:camera3d"), true, value)
}
fn converted(
    rows: &[(String, ComponentData)],
    matrix: Option<&Affine3D>,
) -> Result<(Vec<Value>, Vec<Value>), String> {
    convert(
        "object:neutral",
        &json!({}),
        rows.iter().map(|(k, c)| (k, c)),
        matrix,
        &BTreeMap::new(),
    )
}

#[test]
fn fixed_selection_preserves_input_order_activation_and_validation_precedence() {
    let cases = vec![
        (
            vec![
                row(
                    "component:unknown",
                    Some("render:unknown"),
                    false,
                    json!({}),
                ),
                row("component:missing", None, false, json!({})),
            ],
            "NATIVE_PLAYER_RENDER_UNSUPPORTED: render:unknown",
        ),
        (
            vec![
                row("component:missing", None, false, json!({})),
                row(
                    "component:unknown",
                    Some("render:unknown"),
                    false,
                    json!({}),
                ),
            ],
            "NATIVE_PLAYER_COMPONENT_TYPE_MISSING",
        ),
        (
            vec![
                mesh(json!({})),
                row("component:another", Some("render:mesh3d"), true, json!({})),
                row("component:missing", None, true, json!({})),
            ],
            "NATIVE_PLAYER_RENDER_UNSUPPORTED: duplicate render:mesh3d",
        ),
        (
            vec![material(json!({"roughness":-1}))],
            "NATIVE_PLAYER_RENDER_INVALID: roughness",
        ),
        (
            vec![
                mesh(json!({"primitive":"unsupported"})),
                material(json!({"roughness":-1})),
            ],
            "NATIVE_PLAYER_RENDER_UNSUPPORTED: mesh resources or non-cube primitive",
        ),
        (
            vec![
                mesh(json!({"mesh":"asset:missing"})),
                material(json!({"texture":"asset:missing","roughness":-1})),
            ],
            "NATIVE_PLAYER_RENDER_UNSUPPORTED: undeclared mesh resource",
        ),
        (
            vec![
                mesh(json!({})),
                material(json!({"texture":17,"roughness":-1})),
            ],
            "NATIVE_PLAYER_RENDER_INVALID: texture id",
        ),
        (
            vec![
                mesh(json!({})),
                material(json!({"roughness":-1,"color":"invalid"})),
            ],
            "NATIVE_PLAYER_RENDER_INVALID: roughness",
        ),
        (
            vec![mesh(json!({})), material(json!({"color":"#ff000080"}))],
            "NATIVE_PLAYER_RENDER_UNSUPPORTED: transparent primitive material",
        ),
        (
            vec![camera(json!({"fieldOfView":0,"clearColor":"invalid"}))],
            "NATIVE_PLAYER_RENDER_INVALID: camera projection",
        ),
        (
            vec![camera(json!({"clearColor":"invalid"}))],
            "NATIVE_PLAYER_RENDER_INVALID: color",
        ),
    ];
    for (rows, expected) in cases {
        assert_eq!(converted(&rows, Some(&IDENTITY)).unwrap_err(), expected);
    }
    assert_eq!(
        converted(
            &[camera(json!({"fieldOfView":0,"clearColor":"invalid"}))],
            None
        )
        .unwrap_err(),
        "NATIVE_PLAYER_TRANSFORM_MISSING"
    );
    assert_eq!(
        converted(&[material(json!({"roughness":-1}))], None).unwrap_err(),
        "NATIVE_PLAYER_RENDER_INVALID: roughness"
    );
    let disabled = row(
        "component:disabled",
        Some("render:mesh3d"),
        false,
        json!({"primitive":"unsupported"}),
    );
    let ignored_material = row(
        "component:material",
        Some("render:material"),
        false,
        json!({"roughness":-1}),
    );
    assert_eq!(
        converted(&[ignored_material.clone()], None).unwrap(),
        (vec![], vec![])
    );
    let (_, draws) = converted(
        &[disabled, mesh(json!({})), ignored_material],
        Some(&IDENTITY),
    )
    .unwrap();
    assert_eq!(draws.len(), 1);
    assert_eq!(draws[0]["roughness"], 0.7);
}

#[test]
fn typed_affine_preserves_json_values_and_exact_rejection_classes() {
    let m: Affine3D = [-2., -0.0, 0., 1., 3., 0., 0.5, 0.25, 4., 5., -2., 8.];
    let expected = json!([
        -2., -0.0, 0., 0., 1., 3., 0., 0., 0.5, 0.25, 4., 0., 5., -2., 8., 1.
    ]);
    let (world, transform) = affine_fields(Some(&m)).unwrap();
    assert_eq!(
        serde_json::to_vec(&world).unwrap(),
        serde_json::to_vec(&expected).unwrap()
    );
    assert_eq!(world[1].as_f64().unwrap().to_bits(), (-0.0f64).to_bits());
    assert_eq!(
        transform,
        json!({"position":[5.,-2.,8.],"rotation":[0,0,0,1],"scale":[1,1,1]})
    );
    let (view, eye) = ai_game_rendering::affine_camera3d::from_value(&world).unwrap();
    assert!(view.is_finite());
    assert_eq!(eye.to_array(), [5., -2., 8.]);
    for value in [f64::NAN, f64::INFINITY, f64::NEG_INFINITY] {
        let mut bad = IDENTITY;
        bad[9] = value;
        assert_eq!(
            affine_fields(Some(&bad)).unwrap_err(),
            "Invalid 3D camera world matrix"
        );
    }
    for (index, value) in [(0, 0.), (0, 1e-100), (9, 1e100)] {
        let mut bad = IDENTITY;
        bad[index] = value;
        assert_eq!(
            affine_fields(Some(&bad)).unwrap_err(),
            "Invalid or GPU-unrepresentable affine 3D camera"
        );
    }
    assert_eq!(
        affine_fields(None).unwrap_err(),
        "NATIVE_PLAYER_TRANSFORM_MISSING"
    );
}

#[test]
fn owned_rows_preserve_dual_output_and_resource_independence() {
    let rows = vec![
        camera(
            json!({"fieldOfView":90,"primary":false,"near":0.25,"far":500,"clearColor":"#000000"}),
        ),
        mesh(json!({"primitive":"cube","mesh":"asset:mesh","material":""})),
        material(json!({"texture":"asset:image","roughness":0.4,"color":"#ffffff"})),
    ];
    let resources:BTreeMap<String,Value>=[
        ("asset:mesh".into(),json!({"id":"asset:mesh","kind":"mesh","payload":{"labels":["original"],"positions":[1,2,3]}})),
        ("asset:image".into(),json!({"id":"asset:image","kind":"image","payload":{"label":"original"}})),
    ].into();
    let metadata = json!({"visible":false,"order":7});
    let m: Affine3D = [-2., 0., 0., 1., 3., 0., 0.5, 0.25, 4., 5., -2., 8.];
    let (mut cameras, mut draws) = convert(
        "object:neutral",
        &metadata,
        rows.iter().map(|(k, c)| (k, c)),
        Some(&m),
        &resources,
    )
    .unwrap();
    assert_eq!((cameras.len(), draws.len()), (1, 1));
    assert_eq!(cameras[0]["worldMatrix"], draws[0]["worldMatrix"]);
    assert_eq!(cameras[0]["transform3d"], draws[0]["transform3d"]);
    assert_eq!(cameras[0]["verticalFovRadians"], 1.570796326795);
    assert_eq!(cameras[0]["primary"], false);
    assert_eq!(cameras[0]["clearColor"], json!([0., 0., 0., 1.]));
    assert_eq!(draws[0]["visible"], false);
    assert_eq!(draws[0]["layer"], 7.);
    assert_eq!(draws[0]["tint"], json!([1., 1., 1., 1.]));
    assert_ne!(cameras[0]["id"], draws[0]["id"]);
    let camera_only = convert(
        "object:neutral",
        &metadata,
        rows.iter()
            .filter(|(_, c)| c.component_type.as_deref() != Some("render:mesh3d"))
            .map(|(k, c)| (k, c)),
        Some(&m),
        &resources,
    )
    .unwrap();
    let mesh_only = convert(
        "object:neutral",
        &metadata,
        rows.iter()
            .filter(|(_, c)| c.component_type.as_deref() != Some("render:camera3d"))
            .map(|(k, c)| (k, c)),
        Some(&m),
        &resources,
    )
    .unwrap();
    assert_eq!(camera_only, (cameras.clone(), vec![]));
    assert_eq!(mesh_only, (vec![], draws.clone()));
    cameras[0]["worldMatrix"][12] = json!(999);
    cameras[0]["transform3d"]["position"][0] = json!(999);
    assert_eq!(draws[0]["worldMatrix"][12], 5.);
    assert_eq!(draws[0]["transform3d"]["position"][0], 5.);
    draws[0]["asset"]["payload"]["labels"][0] = json!("changed");
    draws[0]["texture"]["payload"]["label"] = json!("changed");
    assert_eq!(resources["asset:mesh"]["payload"]["labels"][0], "original");
    assert_eq!(resources["asset:image"]["payload"]["label"], "original");
    assert_eq!(rows[2].1.value["color"], "#ffffff");
}
