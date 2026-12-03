use super::Shape;

pub const MAX_QUERY_HITS: usize = 256;
#[derive(Clone, Debug)]
pub struct QueryFilter {
    pub memberships: u32,
    pub mask: u32,
    pub include_sensors: bool,
    pub exclude: Option<String>,
    pub max_hits: usize,
}
impl Default for QueryFilter {
    fn default() -> Self {
        Self {
            memberships: u32::MAX,
            mask: u32::MAX,
            include_sensors: false,
            exclude: None,
            max_hits: MAX_QUERY_HITS,
        }
    }
}
#[derive(Clone, Debug, PartialEq)]
pub struct RayHit<const N: usize> {
    pub id: String,
    pub distance: f32,
    pub point: [f32; N],
    pub normal: [f32; N],
}
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct QueryWork {
    pub requests: u64,
    pub returned_hits: u64,
    pub insertion_leaf_updates: u64,
    pub pose_leaf_updates: u64,
}
pub(super) fn valid_shape<const N: usize>(shape: &Shape<N>) -> bool {
    let extent = |v: f32| v.is_finite() && (0.001..=1000.).contains(&v);
    match shape {
        Shape::Compound {parts} => crate::shapes::valid_parts(parts),
        Shape::Ball { radius } => extent(*radius),
        Shape::Box { half_extents } => half_extents.iter().copied().all(extent),
        Shape::Capsule { half_height, radius } => N == 3 && extent(*half_height) && extent(*radius),
        Shape::TriMesh {vertices, triangles} => N==3 && (3..=16641).contains(&vertices.len())
            && (1..=32768).contains(&triangles.len())
            && vertices.iter().all(|v|super::finite(v,1000.))
            && triangles.iter().all(|t| t.iter().all(|i| (*i as usize)<vertices.len()) && t[0]!=t[1] && t[1]!=t[2] && t[0]!=t[2]),
    }
}
macro_rules! impl_queries {
    ($n:literal, $cuboid:expr) => {
        impl World {
            pub(super) fn resident_pipeline(
                &self,
                filter: physics::QueryFilter<'static>,
            ) -> physics::QueryPipeline<'_> {
                self.backend.query_pipeline_with_filter(filter)
            }
            pub fn query_work(&self) -> QueryWork {
                self.query_work.get()
            }
            pub(super) fn query_filter(
                &self,
                filter: &QueryFilter,
            ) -> Result<physics::QueryFilter<'static>> {
                self.ensure_live()?;
                if !(1..=MAX_QUERY_HITS).contains(&filter.max_hits) {
                    return Err(error("PHYSICS_QUERY_LIMIT_INVALID", None));
                }
                let exclude_rigid_body = match &filter.exclude {
                    Some(id) => Some(
                        self.ids
                            .get(id)
                            .ok_or_else(|| error("PHYSICS_BODY_UNKNOWN", Some(id)))?
                            .0,
                    ),
                    None => None,
                };
                Ok(physics::QueryFilter {
                    flags: if filter.include_sensors {
                        physics::QueryFilterFlags::empty()
                    } else {
                        physics::QueryFilterFlags::EXCLUDE_SENSORS
                    },
                    groups: Some(InteractionGroups::new(
                        Group::from_bits_retain(filter.memberships),
                        Group::from_bits_retain(filter.mask),
                        InteractionTestMode::And,
                    )),
                    exclude_rigid_body,
                    ..physics::QueryFilter::default()
                })
            }
            pub(super) fn query_started(&self) {
                let mut work = self.query_work.get();
                work.requests += 1;
                self.query_work.set(work);
            }
            pub(super) fn query_returned(&self, count: usize) {
                let mut work = self.query_work.get();
                work.returned_hits += count as u64;
                self.query_work.set(work);
            }
            pub(super) fn query_id(&self, handle: physics::ColliderHandle) -> Result<&str> {
                self.collider_names
                    .get(&handle.into_raw_parts())
                    .map(String::as_str)
                    .ok_or_else(|| error("PHYSICS_QUERY_IDENTITY", None))
            }
            /// Reuses the resident BVH; returns all hits or an explicit result-budget error.
            pub fn ray_cast(
                &self,
                origin: [f32; $n],
                direction: [f32; $n],
                distance: f32,
                filter: &QueryFilter,
            ) -> Result<Vec<RayHit<$n>>> {
                let backend_filter = self.query_filter(filter)?;
                let direction = Vector::from_array(direction);
                if !finite(&origin, 10000.)
                    || !finite(&direction.to_array(), 10000.)
                    || direction.length_squared() < 1e-12
                    || !distance.is_finite()
                    || !(0.0..=10000.).contains(&distance)
                {
                    return Err(error("PHYSICS_QUERY_INVALID", None));
                }
                let ray = physics::Ray::new(Vector::from_array(origin), direction.normalize());
                let pipeline = self.resident_pipeline(backend_filter);
                self.query_started();
                let mut hits = Vec::new();
                for (handle, _, hit) in pipeline.intersect_ray(ray, distance, true) {
                    if hits.len() == filter.max_hits {
                        return Err(error("PHYSICS_QUERY_HIT_LIMIT", None));
                    }
                    hits.push(RayHit {
                        id: self.query_id(handle)?.to_owned(),
                        distance: hit.time_of_impact,
                        point: (ray.origin + ray.dir * hit.time_of_impact).to_array(),
                        normal: hit.normal.to_array(),
                    });
                }
                hits.sort_by(|a, b| {
                    a.distance
                        .total_cmp(&b.distance)
                        .then_with(|| a.id.cmp(&b.id))
                });
                self.query_returned(hits.len());
                Ok(hits)
            }
            pub fn overlap(
                &self,
                position: [f32; $n],
                shape: Shape<$n>,
                filter: &QueryFilter,
            ) -> Result<Vec<String>> {
                let backend_filter = self.query_filter(filter)?;
                if !finite(&position, 10000.) || !queries::valid_shape(&shape) {
                    return Err(error("PHYSICS_QUERY_INVALID", None));
                }
                let collider = match shape {
                    Shape::Ball { radius } => ColliderBuilder::ball(radius),
                    Shape::Box { half_extents } => ($cuboid)(half_extents),
                    Shape::Capsule { half_height, radius } => ColliderBuilder::capsule_y(half_height, radius),
                    Shape::TriMesh {..}|Shape::Compound{..} => return Err(error("PHYSICS_QUERY_INVALID",None)),
                }
                .translation(Vector::from_array(position))
                .build();
                let pipeline = self.resident_pipeline(backend_filter);
                self.query_started();
                let mut hits = Vec::new();
                for (handle, _) in pipeline.intersect_shape(*collider.position(), collider.shape())
                {
                    if hits.len() == filter.max_hits {
                        return Err(error("PHYSICS_QUERY_HIT_LIMIT", None));
                    }
                    hits.push(self.query_id(handle)?.to_owned());
                }
                hits.sort();
                self.query_returned(hits.len());
                Ok(hits)
            }
        }
    };
}
pub(crate) use impl_queries;
