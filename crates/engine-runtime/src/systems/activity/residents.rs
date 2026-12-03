//! Residency decisions use committed focus. World performs the structural transfer in its Tick transaction.
use super::*;
use crate::native_components::residency::DormantPrefab;

pub type DormantPrefabs = BTreeMap<String, DormantPrefab>;

struct Transfer {
    departures: Vec<DormantPrefab>,
    arrivals: Vec<String>,
}

pub(super) struct Residency {
    by_cell: BTreeMap<String, Vec<String>>,
    active: BTreeSet<String>,
    // This archive changes only after a successful World and TickState commit.
    dormant: DormantPrefabs,
    staged: Option<Transfer>,
    checked: Option<(u64, usize)>,
}

impl Residency {
    pub(super) fn new(
        homes: &BTreeMap<String, String>,
        cells: &BTreeSet<&str>,
        focus: &str,
        systems: &[NativeSystem],
    ) -> Result<Self, ExecutionError> {
        let mut by_cell: BTreeMap<String, Vec<String>> = BTreeMap::new();
        if homes.is_empty() {
            return Err(failure(
                "SDK_ACTIVITY_SOURCE_INVALID",
                "Residency requires declared prefab instances",
            ));
        }
        for (instance, cell) in homes {
            let namespace = instance.split_once(':').map(|v| v.0);
            if !semantic_id(instance)
                || instance.len() > 256
                || instance == focus
                || !cells.contains(cell.as_str())
                || !systems.iter().any(|s| {
                    s.object_namespace.is_some() && s.object_namespace.as_deref() == namespace
                })
            {
                return Err(failure(
                    "SDK_ACTIVITY_SOURCE_INVALID",
                    "Invalid resident instance, creation namespace or cell",
                ));
            }
            by_cell
                .entry(cell.clone())
                .or_default()
                .push(instance.clone());
        }
        Ok(Self {
            by_cell,
            active: BTreeSet::new(),
            dormant: BTreeMap::new(),
            staged: None,
            checked: None,
        })
    }

    pub(super) fn refresh_cells(&mut self, active: &BTreeSet<&str>) {
        if !self
            .active
            .iter()
            .map(String::as_str)
            .eq(active.iter().copied())
        {
            self.active = active.iter().map(|id| (*id).to_owned()).collect();
            self.checked = None;
        }
    }
}

impl Activity {
    pub(crate) fn dormant_prefabs(&self) -> Option<&DormantPrefabs> {
        self.residency.as_ref().map(|r| &r.dormant)
    }

    pub(crate) fn restore_dormant<V: ComponentValidator>(
        &mut self,
        saved: DormantPrefabs,
        world: &mut ResidentComponents<V>,
    ) -> Result<(), ExecutionError> {
        let residency = self
            .residency
            .as_mut()
            .ok_or_else(|| failure("SDK_ACTIVITY_SOURCE_INVALID", "Unexpected dormant archive"))?;
        let homes = self.source.residents.as_ref().unwrap();
        if saved
            .iter()
            .any(|(id, packet)| id != &packet.instance || !homes.contains_key(id))
        {
            return Err(failure(
                "SDK_ACTIVITY_CHECKPOINT_INVALID",
                "Dormant instance is outside the source residency declaration",
            ));
        }
        world
            .install_dormant_prefabs(saved.values())
            .map_err(|e| failure(e.code, e.detail))?;
        residency.dormant = saved;
        Ok(())
    }

    /// Called after pending lifecycle callbacks and before ordinary rule dispatch.
    /// A freshly generated off-cell prefab first receives its original initialization.
    pub(crate) fn stage_residency<V: ComponentValidator>(
        &mut self,
        world: &mut ResidentComponents<V>,
        state: &mut state::TickState,
    ) -> Result<bool, ExecutionError> {
        let Some(r) = &mut self.residency else {
            return Ok(false);
        };
        let homes = self.source.residents.as_ref().unwrap();
        let facts = world.object_lifetimes().expect("admitted dynamic behavior");
        let signature = (facts.next_batch, facts.pending.len());
        if r.checked == Some(signature) {
            return Ok(false);
        }
        r.checked = Some(signature);
        let mut departures = BTreeSet::new();
        for lifetime in facts.live.values() {
            let origin = lifetime.origin.as_ref().expect("admitted dynamic origin");
            if homes
                .get(&origin.instance)
                .is_some_and(|cell| !r.active.contains(cell))
            {
                departures.insert(origin.instance.clone());
            }
        }
        let arrivals: Vec<_> = r
            .active
            .iter()
            .filter_map(|c| r.by_cell.get(c))
            .flatten()
            .filter_map(|id| r.dormant.get(id))
            .collect();
        if departures.is_empty() && arrivals.is_empty() {
            return Ok(false);
        }
        let departures = world
            .swap_resident_prefabs(&departures.into_iter().collect::<Vec<_>>(), &arrivals)
            .map_err(|e| failure(e.code, e.detail))?;
        let initialized = &mut state
            .behavior_mut()
            .map_err(|e| failure(e.code, e.detail))?
            .initialized;
        for packet in &departures {
            for (id, row) in &packet.objects {
                if let Some(lifetime) = &row.lifetime {
                    if initialized.remove(id).as_ref() != Some(lifetime) {
                        return Err(failure(
                            "SDK_ACTIVITY_LIFECYCLE_INVALID",
                            "Departing generation has undelivered lifecycle",
                        ));
                    }
                }
            }
        }
        for packet in &arrivals {
            for (id, row) in &packet.objects {
                if let Some(lifetime) = &row.lifetime {
                    if initialized.insert(id.clone(), lifetime.clone()).is_some() {
                        return Err(failure(
                            "SDK_ACTIVITY_LIFECYCLE_INVALID",
                            "Returning generation conflicts with a live behavior",
                        ));
                    }
                }
            }
        }
        r.staged = Some(Transfer {
            departures,
            arrivals: arrivals.iter().map(|p| p.instance.clone()).collect(),
        });
        Ok(true)
    }

    pub(crate) fn finish_residency(&mut self, committed: bool) {
        let Some(r) = &mut self.residency else { return };
        if let Some(transfer) = r.staged.take().filter(|_| committed) {
            for id in transfer.arrivals {
                r.dormant.remove(&id);
            }
            for packet in transfer.departures {
                r.dormant.insert(packet.instance.clone(), packet);
            }
        }
    }
}
