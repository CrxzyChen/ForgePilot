//! Serialized metadata carries no authority; source validation follows solver admission.
use super::*;

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct SystemMetadata {
    dimension: u8,
    revision: String,
    source_digest: [u8; 32],
    bindings: Vec<(String, ComponentKey)>,
    born: BTreeSet<String>,
    #[serde(default, skip_serializing_if="BTreeSet::is_empty")]
    parked: BTreeSet<String>,
    character_results: BTreeMap<String, CharacterRecord>,
}
#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct CharacterRecord {
    translation: [f32; 3],
    grounded: bool,
    sliding_down_slope: bool,
    collisions: Vec<String>,
}
impl PhysicsCheckpoint {
    pub(crate) fn export_parts(
        &self,
    ) -> Result<(SystemMetadata, Vec<u8>), ExecutionError> {
        macro_rules! export {
            ($saved:expr, $dimension:literal) => {{
                let saved = $saved;
                let metadata = SystemMetadata {
                    dimension: $dimension,
                    revision: saved.revision.clone(),
                    source_digest: saved.source_digest,
                    bindings: saved.bindings.clone(),
                    born: saved.born.clone(),
                    parked: saved.parked.clone(),
                    character_results: saved
                        .character_results
                        .iter()
                        .map(|(id, value)| {
                            (
                                id.clone(),
                                CharacterRecord {
                                    translation: value.translation,
                                    grounded: value.grounded,
                                    sliding_down_slope: value.sliding_down_slope,
                                    collisions: value.collisions.clone(),
                                },
                            )
                        })
                        .collect(),
                };
                Ok((metadata, saved.solver.encode_untrusted().map_err(backend)?))
            }};
        }
        match self {
            Self::Two(saved) => export!(saved, 2),
            Self::Three(saved) => export!(saved, 3),
        }
    }
}
impl PreparedPhysics {
    /// Detached backend admission, still requiring enclosing source and component validation.
    pub(crate) fn admit_parts_observed(
        metadata: SystemMetadata,
        bytes: &[u8],
        observed:&mut dyn FnMut(&'static str),
    ) -> Result<Self, ExecutionError> {
        let external = ai_game_physics::UntrustedCheckpoint::read(bytes).map_err(backend)?;
        if external.dimension() != metadata.dimension {
            return Err(invalid("External dimension mismatch"));
        }
        observed("restore-solver-envelope");
        let characters = metadata
            .character_results
            .into_iter()
            .map(|(id, value)| {
                (
                    id,
                    ai_game_physics::CharacterMovement {
                        translation: value.translation,
                        grounded: value.grounded,
                        sliding_down_slope: value.sliding_down_slope,
                        collisions: value.collisions,
                    },
                )
            })
            .collect();
        macro_rules! admit {
            ($module:ident, $variant:ident) => {{
                let world = ai_game_physics::$module::World::restore_untrusted(&external)
                    .map_err(backend)?;
                observed("restore-solver-untrusted-decode");
                Ok(Self::$variant { world, saved: SystemCheckpoint {
                    solver: (),
                    revision: metadata.revision,
                    source_digest: metadata.source_digest,
                    bindings: metadata.bindings,
                    born: metadata.born,
                    parked: metadata.parked,
                    character_results: characters,
                } })
            }};
        }
        match metadata.dimension {
            2 => admit!(two, Two),
            3 => admit!(three, Three),
            _ => Err(invalid("Invalid dimension")),
        }
    }
}
