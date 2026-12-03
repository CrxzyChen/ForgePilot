//! Bounded committed View. Reuses the ordinary read model and Rendering schema.
//! No DOM, live World, VM or browser device access.
use crate::read_model::ReadModel;
use ai_game_rendering::browser::{Canvas, Rectangle, MAX_RECTS};
#[path="projection/camera2d.rs"]
mod camera2d;
#[derive(Default)]
pub struct View { canvas: Canvas }
impl View {
    pub fn refresh(&mut self, model: &ReadModel, width:u32, height:u32) -> Result<(), String> {
        model.ensure_ready()?;
        let mut camera=None;
        for (object,components) in &model.components {
            if model.metadata.get(object).is_some_and(|v|v["enabled"]==false){continue;}
            for c in components.values().filter(|c|c.enabled&&c.component_type.as_deref()==Some("render:camera2d")){
                camera2d::validate(&c.value)?;if c.value["primary"]!=true{continue;}
                if camera.is_some(){return Err("NATIVE_RENDER_CAMERA_INVALID".into());}
                let matrix=model.transforms.as_ref().and_then(|v|v.get(object)).copied().ok_or("WEB_TRANSFORM_REQUIRED")?;
                camera=Some((matrix,camera2d::inverse_basis(matrix)?,c.value["zoom"].as_f64().unwrap(),Rectangle::color(c.value["clearColor"].as_str().unwrap())?));
            }
        }
        let (origin,basis,zoom,clear)=camera.ok_or("NATIVE_RENDER_CAMERA_INVALID")?;
        let scale=f64::from(height)/(18./zoom).max(0.01);
        let mut rows = Vec::new();
        for (object, components) in &model.components {
            if model.metadata.get(object).is_some_and(|v| v["visible"] == false) { continue; }
            for (id, c) in components {
                if !c.enabled || c.component_type.as_deref() != Some("render:shape2d") { continue; }
                if rows.len() == MAX_RECTS { return Err("WEB_RENDER_CAPACITY".into()); }
                let transform = model.transforms.as_ref().and_then(|v| v.get(object)).copied().ok_or("WEB_TRANSFORM_REQUIRED")?;
                let [a,b,cx,d,x,y]=transform;let [ia,ib,ic,idy]=basis;
                let matrix=[scale*(ia*a+ic*b),-scale*(ib*a+idy*b),scale*(ia*cx+ic*d),-scale*(ib*cx+idy*d),f64::from(width)/2.+scale*(ia*(x-origin[4])+ic*(y-origin[5])),f64::from(height)/2.-scale*(ib*(x-origin[4])+idy*(y-origin[5]))];
                let rectangle = Rectangle::admit(matrix, &c.value)?;
                rows.push((c.value["layer"].as_f64().unwrap(), object, id, rectangle));
            }
        }
        rows.sort_by(|a,b| a.0.total_cmp(&b.0).then(a.1.cmp(b.1)).then(a.2.cmp(b.2)));
        self.canvas.replace(&rows.into_iter().map(|v| v.3).collect::<Vec<_>>(),clear)
    }
    pub fn packet(&self) -> &[f64] { self.canvas.packet() }
    pub fn generation(&self) -> u64 { self.canvas.generation() }
    pub fn close(&mut self) { self.canvas.close(); }
}
