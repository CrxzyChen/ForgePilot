//! compact-room-binaural/1. Fixed memory, no callback allocation or backend calls.
pub(crate) struct Room {
    delay:Box<[[f32;8192];2]>, cursor:[usize;2], length:[usize;2],
    envelope:f32, attack:f32, release:f32, dirty:bool,
}
impl Room {
    pub fn new(rate:u32)->Self {
        // Box a preallocated slice, avoiding a large temporary on a device thread.
        let delay=vec![[0.;8192];2].into_boxed_slice().try_into().ok().unwrap();
        Self{delay,cursor:[0;2],length:[(rate as f32*0.0297) as usize,(rate as f32*0.0411) as usize],envelope:0.,attack:1.-(-1./(0.005*rate as f32)).exp(),release:1.-(-1./(0.100*rate as f32)).exp(),dirty:false}
    }
    pub fn reset(&mut self){if self.dirty{self.delay[0].fill(0.);self.delay[1].fill(0.);self.cursor=[0;2];self.envelope=0.;self.dirty=false;}}
    pub fn frame(&mut self,input:[f32;2])->[f32;2]{
        if input.iter().any(|v|!v.is_finite()){self.reset();return [0.;2];}
        let input=input.map(|v|v.clamp(-128.,128.));
        self.dirty=true;
        let echo=[self.delay[0][self.cursor[0]],self.delay[1][self.cursor[1]]];
        let mut out=[0.;2];
        for c in 0..2 {
            self.delay[c][self.cursor[c]]=input[c]+echo[1-c]*0.55;
            self.cursor[c]=(self.cursor[c]+1)%self.length[c];
            out[c]=input[c]*0.85+echo[c]*0.15;
        }
        let peak=out[0].abs().max(out[1].abs());
        let speed=if peak>self.envelope{self.attack}else{self.release};
        self.envelope+=speed*(peak-self.envelope);
        let gain=if self.envelope>0.25{(0.25/self.envelope).powf(0.75)}else{1.};
        [out[0]*gain,out[1]*gain]
    }
}
#[derive(Clone,Copy,Default,PartialEq)]
pub(crate) struct SpatialPlan { offset:usize, blend:f32, left:f32, right:f32, far_left:bool }
impl SpatialPlan {
    /// Coefficients and sample offsets are prepared by the owner, never per sample.
    pub fn new(rate:u32,pan:f32)->Self {Self{offset:(pan.abs()*rate as f32*0.0006).round() as usize,blend:pan.abs(),left:((1.-pan*0.65)*0.5).sqrt(),right:((1.+pan*0.65)*0.5).sqrt(),far_left:pan>=0.}}
}
pub(crate) struct Binaural {delay:[f32;128],cursor:usize,shadow:f32,alpha:f32,dirty:bool}
impl Binaural {
    pub fn new(rate:u32)->Self{Self{delay:[0.;128],cursor:0,shadow:0.,alpha:1.-(-std::f32::consts::TAU*1800./rate as f32).exp(),dirty:false}}
    pub fn reset(&mut self){if self.dirty{self.delay.fill(0.);self.cursor=0;self.shadow=0.;self.dirty=false;}}
    pub fn frame(&mut self,mono:f32,plan:SpatialPlan)->[f32;2]{
        if !mono.is_finite(){self.reset();return [0.;2];}
        let mono=mono.clamp(-1.,1.);
        self.dirty=true;self.delay[self.cursor]=mono;
        let delayed=self.delay[(self.cursor+128-plan.offset)%128];self.cursor=(self.cursor+1)%128;
        self.shadow+=self.alpha*(delayed-self.shadow);
        let far=delayed+(self.shadow-delayed)*plan.blend;
        if plan.far_left{[far*plan.left,mono*plan.right]}else{[mono*plan.left,far*plan.right]}
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test] fn extreme_pcm_cannot_poison_new_dsp_histories(){
        let mut room=Room::new(8000);for _ in 0..16000{assert!(room.frame([f32::MAX;2]).iter().all(|v|v.is_finite()));}
        assert_eq!(room.frame([f32::INFINITY,0.]),[0.;2]);assert_eq!(room.frame([0.;2]),[0.;2]);
        let mut spatial=Binaural::new(8000);let plan=SpatialPlan::new(8000,1.);for _ in 0..1000{assert!(spatial.frame(f32::MAX,plan).iter().all(|v|v.is_finite()));}assert_eq!(spatial.frame(f32::NAN,plan),[0.;2]);assert_eq!(spatial.frame(0.,plan),[0.;2]);
    }
    #[test] fn room_impulse_tail_compression_and_reset_are_bounded(){
        let mut room=Room::new(48000);let dry=room.frame([1.,0.]);assert!(dry[0]>0.&&dry[0]<1.);assert_eq!(dry[1],0.);
        let mut tail=0f32;for _ in 0..20000{let f=room.frame([0.;2]);assert!(f.iter().all(|v|v.is_finite()&&v.abs()<1.));tail+=f[0].abs()+f[1].abs();}assert!(tail>0.1);
        for _ in 0..48000{room.frame([1.;2]);}let compressed=room.frame([1.;2]);assert!(compressed[0]<0.5&&compressed[0]>0.2);
        room.reset();for _ in 0..20000{assert_eq!(room.frame([0.;2]),[0.;2]);}
    }
    #[test] fn binaural_mirrors_time_difference_and_erases_history(){
        for rate in [8000,48000,192000]{let mut a=Binaural::new(rate);let mut b=Binaural::new(rate);let right=SpatialPlan::new(rate,1.);let left=SpatialPlan::new(rate,-1.);let first=a.frame(1.,right);let other=b.frame(1.,left);assert_eq!(first,[other[1],other[0]]);assert_eq!(first[0],0.);assert!(first[1]>0.9);
            let mut far=0.;for _ in 0..127{let x=a.frame(0.,right);let y=b.frame(0.,left);assert_eq!(x,[y[1],y[0]]);far+=x[0].abs();}assert!(far>0.01);a.reset();for _ in 0..128{assert_eq!(a.frame(0.,right),[0.;2]);}}
    }
}
