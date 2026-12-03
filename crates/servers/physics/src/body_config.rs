//! Single-collider configuration uses the same command preflight as body motion.
macro_rules! impl_config {
    ($n:literal) => {
        impl World {
            // Parameters are authoritative f32 values, not measured quantities.
            // Approximate equality would silently discard legitimate small edits.
            #[allow(clippy::float_cmp)]
            fn configure_collider(&mut self, id: &str, offset: [f32; $n], mass: Option<f32>) {
                let body_handle = self.ids[id].0;
                let body = &self.backend.bodies[body_handle];
                let collider_handle = body.colliders()[0];
                let collider = &self.backend.colliders[collider_handle];
                let offset = Vector::from_array(offset);
                let offset_changed = collider
                    .position_wrt_parent()
                    .expect("attached collider")
                    .translation
                    != offset;
                let mass_changed = mass.is_some_and(|mass| collider.mass() != mass);
                if !offset_changed && !mass_changed {
                    return;
                }
                let collider = &mut self.backend.colliders[collider_handle];
                if mass_changed {
                    collider.set_mass(mass.expect("selected mass"));
                }
                if offset_changed {
                    collider.set_translation_wrt_parent(offset);
                    collider.set_position(
                        *body.position()
                            * *collider.position_wrt_parent().expect("attached collider"),
                    );
                    self.backend.broad_phase.set_aabb(
                        &self.backend.integration_parameters,
                        collider_handle,
                        collider.compute_aabb(),
                    );
                    let mut work = self.query_work.get();
                    work.pose_leaf_updates += 1;
                    self.query_work.set(work);
                }
                let body = &mut self.backend.bodies[body_handle];
                body.recompute_mass_properties_from_colliders(&self.backend.colliders);
                body.wake_up(true);
                self.work.collider_updates += 1;
                self.work.mass_recomputations += 1;
            }
        }
    };
}
pub(super) use impl_config;
