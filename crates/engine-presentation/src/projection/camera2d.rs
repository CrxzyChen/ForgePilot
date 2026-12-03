//! Camera view basis prepared only when native camera parts change.
pub fn validate(value: &serde_json::Value) -> Result<(), String> {
    let invalid=||"NATIVE_RENDER_SPRITE_INVALID".to_owned();
    let object=value.as_object().ok_or_else(invalid)?;
    let zoom=value["zoom"].as_f64().ok_or_else(invalid)?;
    let clear=value["clearColor"].as_str().ok_or_else(invalid)?;
    let valid_color=matches!(clear.len(),7|9)&&clear.starts_with('#')&&clear.as_bytes()[1..].iter().all(u8::is_ascii_hexdigit)
        &&(clear.len()==7||clear.as_bytes()[7..].iter().all(|c|*c==b'f'||*c==b'F'));
    if object.len()!=3||object.keys().any(|k|!["zoom","primary","clearColor"].contains(&k.as_str()))
        ||!zoom.is_finite()||zoom<=0.||!(18./zoom).is_finite()||!((18./zoom)as f32).is_finite()
        ||(18./zoom)as f32<=0.||value["primary"].as_bool().is_none()||!valid_color{return Err(invalid());}
    Ok(())
}
pub fn inverse_basis(matrix: [f64; 6]) -> Result<[f64; 4], String> {
    let valid = |value: &f64| value.is_finite() && value.abs() <= f64::from(f32::MAX);
    if !matrix.iter().all(valid) {
        return Err("NATIVE_CAMERA_MATRIX_INVALID".into());
    }
    let [a, b, c, d, _, _] = matrix;
    let determinant = a * d - b * c;
    if !determinant.is_finite() || determinant == 0. {
        return Err("NATIVE_CAMERA_MATRIX_INVALID".into());
    }
    let inverse = [
        d / determinant,
        -b / determinant,
        -c / determinant,
        a / determinant,
    ];
    if !inverse.iter().all(valid) {
        return Err("NATIVE_CAMERA_MATRIX_INVALID".into());
    }
    Ok(inverse)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn camera_inverse_handles_shear_reflection_and_rejects_invalid() {
        assert_eq!(
            inverse_basis([-2., 1., 0.5, 3., 5., 6.]).unwrap(),
            [-3. / 6.5, 1. / 6.5, 0.5 / 6.5, 2. / 6.5]
        );
        for matrix in [
            [0.; 6],
            [1., 2., 2., 4., 0., 0.],
            [1e-40, 0., 0., 1., 0., 0.],
            [1., 0., 0., 1., f64::INFINITY, 0.],
        ] {
            assert!(
                inverse_basis(matrix)
                    .unwrap_err()
                    .contains("NATIVE_CAMERA_MATRIX_INVALID")
            );
        }
    }
}
