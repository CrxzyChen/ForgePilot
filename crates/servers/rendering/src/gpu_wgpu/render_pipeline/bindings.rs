//! Common scene binding ownership. Effects contribute resources, never bind peers.
use std::collections::BTreeMap;
#[derive(Clone, Copy, PartialEq)]
pub(super) enum Usage {
    Opaque,
    Transparent,
    Capture,
}
pub(super) struct View<'a> {
    pub id: &'static str,
    pub camera: Option<&'a wgpu::Buffer>,
}
#[derive(Clone, Debug, PartialEq, Eq)]
pub(super) enum Revision {
    Serial(u64),
    Pair(u64, u64),
    Texture(wgpu::Texture),
    ShadowMaps(wgpu::Texture, Option<wgpu::TextureView>),
}
pub(super) trait Source {
    fn identity(&self) -> (&'static str, Revision);
    fn entries<'a>(&'a self, view: &str, out: &mut Vec<wgpu::BindGroupEntry<'a>>);
    fn views<'a>(&'a self, _out: &mut Vec<View<'a>>) {}
    fn reads(&self, usage: Usage) -> &'static [&'static str];
}
pub(super) fn reads(sources: &[&dyn Source], usage: Usage) -> Vec<&'static str> {
    sources
        .iter()
        .flat_map(|s| s.reads(usage).iter().copied())
        .collect()
}
#[derive(Debug)]
pub(super) struct Bindings {
    pub layout: wgpu::BindGroupLayout,
    slots: Vec<u32>,
    scene: wgpu::Buffer,
    lights: wgpu::Buffer,
    generations: Vec<(&'static str, Revision)>,
    groups: BTreeMap<&'static str, wgpu::BindGroup>,
    pub rebuilds: u64,
}
fn validate_slots(slots: &[u32]) -> Result<(), String> {
    if slots.is_empty() || slots.len() > 32 {
        return Err("SCENE_BINDING_CAPACITY".into());
    }
    for (i, n) in slots.iter().enumerate() {
        if slots[..i].contains(n) {
            return Err(format!("SCENE_BINDING_DUPLICATE:{n}"));
        }
    }
    Ok(())
}
impl Bindings {
    pub fn new(
        device: &wgpu::Device,
        scene: &wgpu::Buffer,
        lights: &wgpu::Buffer,
        declarations: impl IntoIterator<Item = wgpu::BindGroupLayoutEntry>,
    ) -> Result<Self, String> {
        let core = [0, 3].map(|binding| wgpu::BindGroupLayoutEntry {
            binding,
            visibility: if binding == 0 {
                wgpu::ShaderStages::VERTEX_FRAGMENT
            } else {
                wgpu::ShaderStages::FRAGMENT
            },
            ty: wgpu::BindingType::Buffer {
                ty: wgpu::BufferBindingType::Uniform,
                has_dynamic_offset: false,
                min_binding_size: None,
            },
            count: None,
        });
        let entries = core.into_iter().chain(declarations).collect::<Vec<_>>();
        let mut slots = entries.iter().map(|e| e.binding).collect::<Vec<_>>();
        validate_slots(&slots)?;
        slots.sort_unstable();
        let layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("scene-contributed-layout"),
            entries: &entries,
        });
        Ok(Self {
            layout,
            slots,
            scene: scene.clone(),
            lights: lights.clone(),
            generations: vec![],
            groups: BTreeMap::new(),
            rebuilds: 0,
        })
    }
    pub fn prepare(
        &mut self,
        device: &wgpu::Device,
        sources: &[&dyn Source],
    ) -> Result<(), String> {
        if !self.groups.is_empty()
            && self.generations.len() == sources.len()
            && sources
                .iter()
                .zip(&self.generations)
                .all(|(s, k)| s.identity() == *k)
        {
            return Ok(());
        }
        let mut views = vec![View {
            id: "main",
            camera: None,
        }];
        for (i, s) in sources.iter().enumerate() {
            if sources[..i]
                .iter()
                .any(|prior| prior.identity().0 == s.identity().0)
            {
                return Err("SCENE_BINDING_SOURCE_DUPLICATE".into());
            }
            s.views(&mut views);
        }
        if views.len() > 8 {
            return Err("SCENE_BINDING_VIEW_CAPACITY".into());
        }
        let mut groups = BTreeMap::new();
        for v in views {
            if groups.contains_key(v.id) {
                return Err("SCENE_BINDING_VIEW_DUPLICATE".into());
            }
            let mut entries = vec![
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: v.camera.unwrap_or(&self.scene).as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 3,
                    resource: self.lights.as_entire_binding(),
                },
            ];
            for s in sources {
                s.entries(v.id, &mut entries);
            }
            let mut slots = entries.iter().map(|e| e.binding).collect::<Vec<_>>();
            validate_slots(&slots)?;
            slots.sort_unstable();
            if slots != self.slots {
                return Err("SCENE_BINDING_RESOURCES_MISMATCH".into());
            }
            groups.insert(
                v.id,
                device.create_bind_group(&wgpu::BindGroupDescriptor {
                    label: Some(v.id),
                    layout: &self.layout,
                    entries: &entries,
                }),
            );
        }
        self.groups = groups;
        self.generations = sources.iter().map(|s| s.identity()).collect();
        self.rebuilds += 1;
        Ok(())
    }
    pub fn get(&self, view: &str) -> Result<&wgpu::BindGroup, String> {
        self.groups
            .get(view)
            .ok_or_else(|| format!("SCENE_BINDING_VIEW_MISSING:{view}"))
    }
    pub fn retire(&mut self) {
        self.groups.clear();
        self.generations.clear();
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn duplicate_and_capacity_reject() {
        assert!(validate_slots(&[0, 1, 1]).is_err());
        assert!(validate_slots(&[]).is_err());
        assert!(validate_slots(&[0; 33]).is_err());
        assert!(validate_slots(&[0, 1, 3, 14]).is_ok());
    }
}

#[cfg(test)]
mod gpu_tests {
    use super::*;
    struct Neutral {
        id: &'static str,
        view: &'static str,
        extra: bool,
    }
    impl Source for Neutral {
        fn identity(&self) -> (&'static str, Revision) {
            (self.id, Revision::Serial(0))
        }
        fn entries<'a>(&'a self, _: &str, out: &mut Vec<wgpu::BindGroupEntry<'a>>) {
            if self.extra {
                out.clear();
            }
        }
        fn views<'a>(&'a self, out: &mut Vec<View<'a>>) {
            out.push(View {
                id: self.view,
                camera: None,
            });
        }
        fn reads(&self, _: Usage) -> &'static [&'static str] {
            &[]
        }
    }
    #[test]
    #[ignore = "real GPU binding validation and version reuse"]
    fn neutral_sources_cache_retire_and_reject_invalid_composition() {
        let r = pollster::block_on(crate::Renderer::offscreen(32, 32)).unwrap();
        let mut b = Bindings::new(
            &r.graphics.device,
            &r.scene3d_buffer,
            &r.point_lighting_buffer,
            [],
        )
        .unwrap();
        b.prepare(&r.graphics.device, &[]).unwrap();
        assert!(b.get("main").is_ok());
        assert!(b.get("absent").is_err());
        let n = Neutral {
            id: "neutral",
            view: "independent-view",
            extra: false,
        };
        b.prepare(&r.graphics.device, &[&n]).unwrap();
        let group = b.get("main").unwrap().clone();
        assert!(b.get("independent-view").is_ok());
        for _ in 0..20 {
            b.prepare(&r.graphics.device, &[&n]).unwrap();
        }
        assert_eq!(b.rebuilds, 2);
        assert_eq!(&group, b.get("main").unwrap());
        assert!(
            b.prepare(&r.graphics.device, &[&n, &n])
                .unwrap_err()
                .contains("SOURCE_DUPLICATE")
        );
        let v = Neutral {
            id: "duplicate-view",
            view: "main",
            extra: false,
        };
        assert!(
            b.prepare(&r.graphics.device, &[&v])
                .unwrap_err()
                .contains("VIEW_DUPLICATE")
        );
        let e = Neutral {
            id: "missing-resource",
            view: "other",
            extra: true,
        };
        assert!(b.prepare(&r.graphics.device, &[&e]).is_err());
        assert_eq!(b.rebuilds, 2);
        assert_eq!(&group, b.get("main").unwrap());
        b.retire();
        assert!(b.get("main").is_err());
        b.prepare(&r.graphics.device, &[&n]).unwrap();
        assert_eq!(b.rebuilds, 3);
        assert_ne!(&group, b.get("main").unwrap());
    }
}
