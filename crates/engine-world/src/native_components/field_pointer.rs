//! Internal JSON Pointer selection. Access checks remain at the SDK call sites.
use serde_json::Value;

pub(super) fn read<'a>(value: &'a Value, pointer: &str) -> Option<&'a Value> {
    if pointer.contains('~') {
        #[cfg(test)]
        tests::note_decoder();
        return value.pointer(pointer);
    }
    if pointer.is_empty() {
        return Some(value);
    }
    let mut target = value;
    for token in pointer.strip_prefix('/')?.split('/') {
        target = match target {
            Value::Object(map) => map.get(token)?,
            Value::Array(list) => list.get(index(token)?)?,
            _ => return None,
        };
    }
    Some(target)
}
pub(super) fn write<'a>(value: &'a mut Value, pointer: &str) -> Option<&'a mut Value> {
    if pointer.contains('~') {
        #[cfg(test)]
        tests::note_decoder();
        return value.pointer_mut(pointer);
    }
    if pointer.is_empty() {
        return Some(value);
    }
    let mut target = value;
    for token in pointer.strip_prefix('/')?.split('/') {
        target = match target {
            Value::Object(map) => map.get_mut(token)?,
            Value::Array(list) => list.get_mut(index(token)?)?,
            _ => return None,
        };
    }
    Some(target)
}

// Preserve the pinned serde_json index grammar, including leading-zero rejection.
fn index(token: &str) -> Option<usize> {
    if token.starts_with('+') || (token.starts_with('0') && token.len() != 1) {
        return None;
    }
    token.parse().ok()
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use std::cell::Cell;
    thread_local! { static DECODERS: Cell<usize> = const { Cell::new(0) }; }
    pub(super) fn note_decoder() {
        DECODERS.with(|n| n.set(n.get() + 1));
    }
    #[test]
    fn native_field_pointer_unescaped_work() {
        let mut value = json!({"位置":{"items":[{"x":0}]}});
        DECODERS.with(|n| n.set(0));
        for i in 0..2048 {
            assert_eq!(read(&value, "/位置/items/0/x"), Some(&json!(i)));
            *write(&mut value, "/位置/items/0/x").unwrap() = json!(i + 1);
        }
        assert_eq!(
            DECODERS.with(Cell::get),
            0,
            "unescaped paths must not invoke the allocating escape decoder"
        );
        assert_eq!(value["位置"]["items"][0]["x"], json!(2048));
    }
    #[test]
    fn native_field_pointer_reference_equivalence() {
        let value = json!({"":{"":7},"a":[{"x":1},null,4],"0":{"00":2,"+0":3},"中文":{"🌍":9},"a/b":{"~":6},"~1":8,"~2":10});
        let tokens = [
            "",
            "a",
            "0",
            "1",
            "2",
            "00",
            "01",
            "+0",
            "-0",
            "-",
            "x",
            "中文",
            "🌍",
            "a~1b",
            "~0",
            "~01",
            "~2",
            "184467440737095516160",
            " ",
        ];
        let mut paths = vec![String::new(), "invalid".into(), "#fragment".into()];
        for a in tokens {
            paths.push(format!("/{a}"));
            for b in tokens {
                paths.push(format!("/{a}/{b}"));
                for c in tokens {
                    paths.push(format!("/{a}/{b}/{c}"));
                }
            }
        }
        for pointer in paths {
            assert_eq!(read(&value, &pointer), value.pointer(&pointer), "{pointer}");
            let mut actual = value.clone();
            let mut expected = value.clone();
            let target = write(&mut actual, &pointer);
            let reference = expected.pointer_mut(&pointer);
            assert_eq!(target.is_some(), reference.is_some(), "{pointer}");
            if let Some(target) = target {
                *target = json!("changed");
            }
            if let Some(target) = reference {
                *target = json!("changed");
            }
            assert_eq!(actual, expected, "{pointer}");
        }
    }
    #[test]
    fn native_field_pointer_escaped_compatibility() {
        let mut value = json!({"a/b":{"~":4},"~2":5});
        DECODERS.with(|n| n.set(0));
        assert_eq!(read(&value, "/a~1b/~0"), Some(&json!(4)));
        *write(&mut value, "/a~1b/~0").unwrap() = json!(6);
        assert_eq!(read(&value, "/~2"), Some(&json!(5)));
        assert_eq!(DECODERS.with(Cell::get), 3);
    }
}
