//! Disposable, bounded source-raster reuse. Never caches filtered areas or paths.
use crate::{Error, Result};
use glam::Vec3A;
use rerecast::{Config, Heightfield, HeightfieldBuilder, TriMesh};

const CACHE_BYTES: usize = 8 * 1024 * 1024;

#[derive(Debug)]
pub(crate) struct Cache {
    field: Heightfield,
    source: TriMesh,
    climb: u16,
}

pub(crate) struct Rasterized {
    pub field: Heightfield,
    pub triangles: usize,
    pub partial: bool,
    pub dirty: Option<Rect>,
}

impl Cache {
    pub fn retain(field: &Heightfield, source: TriMesh, climb: u16) -> Option<Self> {
        // Pinned slotmap stores a Span/free-u32 union plus a u32 generation.
        // Twice Span's size conservatively covers that metadata and alignment;
        // count capacity (including vacant slots), not only occupied spans.
        // Two bounded generations may coexist during atomic admission.
        let capacity = |capacity: usize, size: usize| capacity * size;
        let bytes =
            capacity(
                field.spans.capacity(),
                std::mem::size_of_val(&field.spans[0]),
            ) + field.allocated_spans.capacity() * 2 * std::mem::size_of::<rerecast::Span>()
                + capacity(
                    source.vertices.capacity(),
                    std::mem::size_of::<glam::Vec3A>(),
                )
                + capacity(
                    source.indices.capacity(),
                    std::mem::size_of::<glam::UVec3>(),
                )
                + source.area_types.capacity() * std::mem::size_of::<rerecast::AreaType>()
                + 1024;
        (bytes <= CACHE_BYTES).then(|| Self {
            field: field.clone(),
            source,
            climb,
        })
    }
}

#[derive(Clone, Copy, Debug)]
pub(crate) struct Rect {
    pub x0: usize,
    pub x1: usize,
    pub z0: usize,
    pub z1: usize,
}
impl Rect {
    pub fn expanded(self, n: usize, width: u16, height: u16) -> Self {
        Self {
            x0: self.x0.saturating_sub(n),
            z0: self.z0.saturating_sub(n),
            x1: (self.x1 + n).min(usize::from(width) - 1),
            z1: (self.z1 + n).min(usize::from(height) - 1),
        }
    }
    pub fn contains(self, x: usize, z: usize) -> bool {
        (self.x0..=self.x1).contains(&x) && (self.z0..=self.z1).contains(&z)
    }
    fn triangle(triangle: [Vec3A; 3], field: &Heightfield) -> Self {
        let lo = triangle[0].min(triangle[1]).min(triangle[2]);
        let hi = triangle[0].max(triangle[1]).max(triangle[2]);
        let inverse = 1.0 / field.cell_size;
        let bound = |v: f32, origin: f32, limit: u16, padding: i32| {
            (((v - origin) * inverse) as i32 + padding).clamp(0, i32::from(limit) - 1) as usize
        };
        // One cell conservatively covers floating point clipping at grid edges.
        Self {
            x0: bound(lo.x, field.aabb.min.x, field.width, -1),
            x1: bound(hi.x, field.aabb.min.x, field.width, 1),
            z0: bound(lo.z, field.aabb.min.z, field.height, -1),
            z1: bound(hi.z, field.aabb.min.z, field.height, 1),
        }
    }
    fn union(self, other: Self) -> Self {
        Self {
            x0: self.x0.min(other.x0),
            x1: self.x1.max(other.x1),
            z0: self.z0.min(other.z0),
            z1: self.z1.max(other.z1),
        }
    }
    fn intersects(self, other: Self) -> bool {
        self.x0 <= other.x1 && other.x0 <= self.x1 && self.z0 <= other.z1 && other.z0 <= self.z1
    }
    pub fn cells(self) -> usize {
        (self.x1 - self.x0 + 1) * (self.z1 - self.z0 + 1)
    }
}

fn triangle(source: &TriMesh, index: usize) -> [Vec3A; 3] {
    source.indices[index]
        .to_array()
        .map(|i| source.vertices[i as usize])
}

pub(crate) fn build(
    source: &TriMesh,
    config: &Config,
    previous: Option<&Cache>,
) -> Result<Rasterized> {
    let mut field = HeightfieldBuilder {
        aabb: config.aabb,
        cell_size: config.cell_size,
        cell_height: config.cell_height,
    }
    .build()
    .map_err(|_| Error::new("NAV_BUILD_FAILED"))?;
    if let Some(old) = previous.filter(|old| {
        old.field.aabb == config.aabb
            && old.field.cell_size == config.cell_size
            && old.field.cell_height == config.cell_height
            && old.climb == config.walkable_climb
            && old.source.indices.len() == source.indices.len()
            && old.source.vertices.len() == source.vertices.len()
    }) {
        let mut dirty: Option<Rect> = None;
        for i in 0..source.indices.len() {
            let before = triangle(&old.source, i);
            let after = triangle(source, i);
            if before != after || old.source.area_types[i] != source.area_types[i] {
                let rect = Rect::triangle(before, &field).union(Rect::triangle(after, &field));
                dirty = Some(dirty.map_or(rect, |bounds| bounds.union(rect)));
            }
        }
        let Some(dirty) = dirty else {
            return Ok(Rasterized {
                field: old.field.clone(),
                triangles: 0,
                partial: true,
                dirty: None,
            });
        };
        if dirty.cells() <= field.spans.len() / 4 {
            let mut selected = Vec::new();
            let mut selected_work = 0;
            let mut total_work = 0;
            for i in 0..source.indices.len() {
                let rect = Rect::triangle(triangle(source, i), &field);
                total_work += rect.cells();
                if rect.intersects(dirty) {
                    selected.push(i);
                    selected_work += rect.cells();
                }
            }
            if selected_work <= total_work / 2 {
                // Same global grid and source ordering as full rasterization.
                // Replaying neighbours matters: a changed triangle can uncover
                // or merge with another floor in the same column.
                for &i in &selected {
                    field
                        .rasterize_triangle(
                            triangle(source, i),
                            source.area_types[i],
                            config.walkable_climb,
                        )
                        .map_err(|_| Error::new("NAV_BUILD_FAILED"))?;
                }
                let mut next = old.field.clone();
                for z in dirty.z0..=dirty.z1 {
                    for x in dirty.x0..=dirty.x1 {
                        let cell = z * usize::from(field.width) + x;
                        let mut key = next.spans[cell].take();
                        while let Some(k) = key {
                            key = next
                                .allocated_spans
                                .remove(k)
                                .expect("owned source span")
                                .next;
                        }
                        let mut source_key = field.spans[cell];
                        let mut tail = None;
                        while let Some(k) = source_key {
                            let mut span = field.allocated_spans[k].clone();
                            source_key = span.next.take();
                            let inserted = next.allocated_spans.insert(span);
                            if let Some(tail) = tail {
                                next.allocated_spans[tail].next = Some(inserted);
                            } else {
                                next.spans[cell] = Some(inserted);
                            }
                            tail = Some(inserted);
                        }
                    }
                }
                return Ok(Rasterized {
                    field: next,
                    triangles: selected.len(),
                    partial: true,
                    dirty: Some(dirty),
                });
            }
        }
    }
    field
        .rasterize_triangles(source, config.walkable_climb)
        .map_err(|_| Error::new("NAV_BUILD_FAILED"))?;
    Ok(Rasterized {
        field,
        triangles: source.indices.len(),
        partial: false,
        dirty: None,
    })
}

#[cfg(test)]
#[path = "raster_tests.rs"]
mod tests;
