use serde_json::Value;
use std::mem::size_of;
pub const OUTPUT_BYTES: usize = 8 * 1024 * 1024;
// A native Player binds its validated package policy for the lifetime of each display owner.
// Separate Player sessions and unrelated work on reused threads retain their own limits.
thread_local! {
    static DISPLAY_BYTES: std::cell::Cell<usize> = const { std::cell::Cell::new(OUTPUT_BYTES) };
}
pub fn frame_limit() -> usize {
    DISPLAY_BYTES.get()
}
/// Only a validated native package selects a larger frame. Drop on the installing thread.
#[must_use]
pub fn enter_frame_limit(bytes: usize) -> impl Drop {
    assert!((OUTPUT_BYTES..=32 * 1024 * 1024).contains(&bytes));
    struct Restore(usize, std::marker::PhantomData<std::rc::Rc<()>>);
    impl Drop for Restore {
        fn drop(&mut self) {
            DISPLAY_BYTES.set(self.0);
        }
    }
    Restore(DISPLAY_BYTES.replace(bytes), std::marker::PhantomData)
}
const ERROR: &str = "NATIVE_DELIVERY_MESSAGE_BYTES";
pub struct Charge {
    pub bytes: usize,
    pub limit: usize,
    pub nodes: usize,
}
#[derive(Clone, Copy, Debug)]
pub struct ProjectionCharge {
    pub bytes: usize,
    pub nodes: usize,
}
/// Typed preparation ownership only. An unrequested JSON observer is never
/// allocated by ordinary display; its separate charge remains observer_charge.
pub fn typed_pose_bytes(poses: &Vec<ai_game_core::execution::AnimationPoseSnapshot>) -> usize {
    use ai_game_core::execution::{
        AnimationDeformation, AnimationLocalPose, AnimationPoseSnapshot,
    };
    let mut bytes = poses.capacity() * size_of::<AnimationPoseSnapshot>();
    for p in poses {
        let AnimationPoseSnapshot {
            version,
            instance,
            source_hash,
            committed_tick: _,
            poses,
            bone_worlds,
            node_worlds,
            socket_id,
            socket_world: _,
            deformation,
        } = p;
        bytes += version.capacity()
            + instance.capacity()
            + source_hash.capacity()
            + socket_id.capacity();
        bytes += poses
            .keys()
            .map(|s| s.capacity() + size_of::<String>() + size_of::<AnimationLocalPose>() + 128)
            .sum::<usize>();
        bytes += bone_worlds
            .keys()
            .chain(node_worlds.keys())
            .map(|s| s.capacity() + size_of::<String>() + size_of::<[f64; 16]>() + 128)
            .sum::<usize>();
        if let Some(AnimationDeformation {
            constraint_hash,
            morph_hash,
            morph_base_hash,
            morph_weights,
        }) = deformation
        {
            bytes +=
                constraint_hash.capacity() + morph_hash.capacity() + morph_base_hash.capacity();
            bytes += morph_weights
                .keys()
                .map(|s| s.capacity() + size_of::<String>() + size_of::<f64>() + 128)
                .sum::<usize>();
        }
    }
    bytes
}
pub fn projection_charge(
    cameras: &Vec<Value>,
    drawables: &Vec<Value>,
) -> Result<ProjectionCharge, String> {
    let mut c = Charge::new(OUTPUT_BYTES);
    c.add((cameras.capacity() + drawables.capacity()).saturating_mul(size_of::<Value>()))?;
    for row in cameras.iter().chain(drawables) {
        c.value(row, 3)?;
    }
    Ok(ProjectionCharge {
        bytes: c.bytes,
        nodes: c.nodes,
    })
}
/// Bound both the retained typed owner and the complete observer Value. The
/// exhaustive destructuring below makes schema additions require a budget edit.
/// This fixed schema has depth <= 10 in the public snapshot (limit 128).
pub fn observer_charge(
    session: &String,
    revision: &String,
    poses: &Vec<ai_game_core::execution::AnimationPoseSnapshot>,
    owner: usize,
) -> Result<ProjectionCharge, String> {
    use ai_game_core::execution::{
        AnimationDeformation, AnimationLocalPose, AnimationPoseSnapshot,
    };
    let mut c = Charge::new(OUTPUT_BYTES);
    c.add(owner)?;
    c.string(session)?;
    c.string(revision)?;
    c.add(
        poses
            .capacity()
            .saturating_mul(size_of::<AnimationPoseSnapshot>()),
    )?;
    c.add(
        poses
            .len()
            .next_power_of_two()
            .saturating_mul(size_of::<Value>()),
    )?;
    // Observation fixed keys are <= 32 bytes; values already covered by the
    // light header are conservatively charged again here.
    c.fixed_object(5)?;
    c.add(128 + session.capacity() + revision.capacity())?;
    c.node_count(8)?;
    for p in poses {
        let AnimationPoseSnapshot {
            version,
            instance,
            source_hash,
            committed_tick: _,
            poses,
            bone_worlds,
            node_worlds,
            socket_id,
            socket_world: _,
            deformation,
        } = p;
        c.fixed_object(10)?;
        c.add(16 * size_of::<Value>())?;
        c.node_count(32)?;
        for s in [version, instance, source_hash, socket_id] {
            c.string(s)?;
            c.string(s)?;
        }
        for (key, local) in poses {
            let AnimationLocalPose {
                translation: _,
                rotation: _,
                scale: _,
            } = local;
            c.typed_and_value_entry::<AnimationLocalPose>(key)?;
            c.fixed_object(3)?;
            c.add(10 * size_of::<Value>())?;
            c.node_count(14)?;
        }
        for (key, _) in bone_worlds.iter().chain(node_worlds) {
            c.typed_and_value_entry::<[f64; 16]>(key)?;
            c.add(16 * size_of::<Value>())?;
            c.node_count(17)?;
        }
        if let Some(AnimationDeformation {
            constraint_hash,
            morph_hash,
            morph_base_hash,
            morph_weights,
        }) = deformation
        {
            c.fixed_object(4)?;
            for s in [constraint_hash, morph_hash, morph_base_hash] {
                c.string(s)?;
                c.string(s)?;
            }
            for (key, _) in morph_weights {
                c.typed_and_value_entry::<f64>(key)?;
                c.node_count(1)?;
            }
        }
    }
    Ok(ProjectionCharge {
        bytes: c.bytes,
        nodes: c.nodes,
    })
}
impl Charge {
    pub fn node_count(&mut self, n: usize) -> Result<(), String> {
        self.nodes = self
            .nodes
            .checked_add(n)
            .ok_or("NATIVE_DELIVERY_CHARGE_LIMIT")?;
        if self.nodes > 262144 {
            return Err("NATIVE_DELIVERY_CHARGE_LIMIT".into());
        }
        Ok(())
    }
    pub fn fixed_object(&mut self, n: usize) -> Result<(), String> {
        self.add(n * (size_of::<Value>() + size_of::<String>() + 64 + 32))
    }
    pub fn typed_and_value_entry<T>(&mut self, key: &String) -> Result<(), String> {
        self.add(size_of::<T>() + size_of::<Value>() + 2 * size_of::<String>() + 128)?;
        self.string(key)?;
        self.string(key)
    }
    pub fn new(limit: usize) -> Self {
        Self {
            bytes: 0,
            limit,
            nodes: 0,
        }
    }
    pub fn add(&mut self, n: usize) -> Result<(), String> {
        self.bytes = self.bytes.checked_add(n).ok_or(ERROR)?;
        if self.bytes > self.limit {
            Err(ERROR.into())
        } else {
            Ok(())
        }
    }
    pub fn string(&mut self, s: &String) -> Result<(), String> {
        self.add(s.capacity())
    }
    pub fn value(&mut self, v: &Value, depth: usize) -> Result<(), String> {
        self.nodes += 1;
        if self.nodes > 262144 || depth > 128 {
            return Err("NATIVE_DELIVERY_CHARGE_LIMIT".into());
        }
        match v {
            Value::String(s) => self.string(s),
            Value::Array(a) => {
                self.add(a.capacity().saturating_mul(size_of::<Value>()))?;
                for v in a {
                    self.value(v, depth + 1)?;
                }
                Ok(())
            }
            Value::Object(m) => {
                self.add(
                    m.len()
                        .saturating_mul(size_of::<Value>() + size_of::<String>() + 64),
                )?;
                for (k, v) in m {
                    self.string(k)?;
                    self.value(v, depth + 1)?;
                }
                Ok(())
            }
            _ => Ok(()),
        }
    }
    pub fn optional(&mut self, v: Option<&Value>) -> Result<(), String> {
        if let Some(v) = v {
            self.value(v, 0)?;
        }
        Ok(())
    }
}
pub fn value_bytes(value: &Value, limit: usize) -> Result<usize, String> {
    let mut c = Charge::new(limit);
    c.value(value, 0)?;
    Ok(c.bytes)
}
