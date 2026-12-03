//! Reuse only pre-erosion columns whose raw geometry and neighbour dependencies
//! are unchanged. Radius erosion, region labels and final topology still rebuild.
use crate::{Error, Result, raster::Rect};
use rerecast::{CompactHeightfield, Config, Heightfield, HeightfieldBuilder};

fn filtered(
    mut field: Heightfield,
    config: &Config,
    observed: &mut dyn FnMut(&'static str),
) -> Result<CompactHeightfield> {
    observed!(observed, "navigationLowHanging", || field
        .filter_low_hanging_walkable_obstacles(config.walkable_climb));
    observed!(observed, "navigationLedges", || field
        .filter_ledge_spans(config.walkable_height, config.walkable_climb));
    observed!(observed, "navigationLowHeight", || field
        .filter_walkable_low_height_spans(config.walkable_height));
    observed!(observed, "navigationCompact", || field
        .into_compact(config.walkable_height, config.walkable_climb))
    .map_err(|_| Error::new("NAV_BUILD_FAILED"))
}

pub(crate) fn build(
    field: Heightfield,
    config: &Config,
    previous: Option<&CompactHeightfield>,
    partial: bool,
    dirty: Option<Rect>,
    observed: &mut dyn FnMut(&'static str),
) -> Result<CompactHeightfield> {
    // `partial` proves unchanged global raw grid and exact source column reuse.
    // Agent height is an additional dependency of filtering and connections.
    let Some(old) = previous.filter(|old| {
        partial
            && old.walkable_height == config.walkable_height
            && old.walkable_climb == config.walkable_climb
    }) else {
        return filtered(field, config, observed);
    };
    let Some(dirty) = dirty else {
        return Ok(observed!(observed, "navigationCompactReuse", || old.clone()));
    };
    // Ledge filtering reads one raw neighbour; compact links read one filtered
    // neighbour. Recompute a two-cell output halo. Its boundary connections need
    // one more filtered neighbour, whose ledge test needs one more raw neighbour.
    let output = dirty.expanded(2, field.width, field.height);
    let input = dirty.expanded(4, field.width, field.height);
    if input.cells() > field.spans.len() / 4 {
        return filtered(field, config, observed);
    }
    let patch = observed!(observed, "navigationCompactPatch", || -> Result<_> {
        // Keep the exact global grid: shrinking the AABB would change edge and
        // floating-point semantics. Empty outside columns carry no retained cache.
        let mut patch = HeightfieldBuilder {
            aabb: field.aabb,
            cell_size: field.cell_size,
            cell_height: field.cell_height,
        }
        .build()
        .map_err(|_| Error::new("NAV_BUILD_FAILED"))?;
        for z in input.z0..=input.z1 {
            for x in input.x0..=input.x1 {
                let i = z * usize::from(field.width) + x;
                let mut key = field.spans[i];
                let mut tail = None;
                while let Some(k) = key {
                    let mut span = field.allocated_spans[k].clone();
                    key = span.next.take();
                    let new = patch.allocated_spans.insert(span);
                    if let Some(tail) = tail {
                        patch.allocated_spans[tail].next = Some(new);
                    } else {
                        patch.spans[i] = Some(new);
                    }
                    tail = Some(new);
                }
            }
        }
        Ok(patch)
    })?;
    let mut patch = filtered(patch, config, observed)?;
    Ok(observed!(observed, "navigationCompactMerge", || {
        let width = usize::from(field.width);
        let count: usize = old
            .cells
            .iter()
            .enumerate()
            .map(|(i, c)| {
                usize::from(if output.contains(i % width, i / width) {
                    patch.cells[i].count()
                } else {
                    c.count()
                })
            })
            .sum();
        let mut spans = Vec::with_capacity(count);
        let mut areas = Vec::with_capacity(count);
        for i in 0..old.cells.len() {
            let source = if output.contains(i % width, i / width) {
                &patch
            } else {
                old
            };
            let mut cell = source.cells[i];
            let range = cell.index_range();
            // Recast leaves index zero only for a column without any raw spans.
            cell.set_index(if field.spans[i].is_some() {
                spans.len() as u32
            } else {
                0
            });
            spans.extend_from_slice(&source.spans[range.clone()]);
            areas.extend_from_slice(&source.areas[range]);
            patch.cells[i] = cell;
        }
        // Connections encode a neighbour's local layer, not its global index.
        // Row-major compaction therefore preserves all unchanged connections.
        patch.spans = spans;
        patch.areas = areas;
        patch
    }))
}
