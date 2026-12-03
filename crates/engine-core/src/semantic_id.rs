pub fn canonical_semantic_id(id: &str) -> bool {
    let Some((namespace, local)) = id.split_once(':') else {
        return false;
    };
    id.len() <= 256
        && namespace
            .bytes()
            .next()
            .is_some_and(|c| c.is_ascii_lowercase())
        && namespace
            .bytes()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || b"_-".contains(&c))
        && local
            .bytes()
            .next()
            .is_some_and(|c| c.is_ascii_lowercase() || c.is_ascii_digit())
        && local
            .bytes()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || b"_./-".contains(&c))
}
