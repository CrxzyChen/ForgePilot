//! Derived bounds for the admitted level-zero triangulated height survey.
use image::RgbaImage;
const TILE: usize = 8;

#[derive(Debug)]
pub(crate) struct Bounds {
    origin: [f32; 2],
    axes: [Vec<u16>; 2],
    width: usize,
    tiles: Vec<[u32; 2]>,
}

impl Bounds {
    pub(crate) fn from_image(image: &RgbaImage) -> Option<Self> {
        let bytes = image.as_raw();
        let word = |i: usize| u32::from_le_bytes(bytes[4*i..4*i+4].try_into().unwrap());
        if bytes.len() < 16 || word(3) != 1 { return None; }
        let pair = |i| [(word(i) & 65535) as usize, (word(i) >> 16) as usize];
        let [ox, oz] = pair(0);
        let [sx, sz] = pair(1);
        let [nx, nz] = pair(2);
        let data = 4 + sx + sz;
        if sx == 0 || sz == 0 || nx < 2 || nz < 2
            || data.checked_add(nx.checked_mul(nz)?)? > bytes.len()/4 { return None; }
        let axis = |start: usize, count: usize| (start..start+count).map(|i| (word(i) as u16)/(TILE as u16)).collect();
        let width = (nx-1).div_ceil(TILE);
        let depth = (nz-1).div_ceil(TILE);
        let mut tiles = Vec::with_capacity(width*depth);
        for z in 0..depth {
            for x in 0..width {
                let mut bounds = [u32::MAX, 0];
                // Include the far knot shared with the neighbouring tile. Every
                // value inside each triangle is a convex combination of its knots.
                for j in z*TILE..=((z+1)*TILE).min(nz-1) {
                    for i in x*TILE..=((x+1)*TILE).min(nx-1) {
                        let height = word(data + j*nx + i);
                        bounds[0] = bounds[0].min(height);
                        bounds[1] = bounds[1].max(height);
                    }
                }
                tiles.push(bounds);
            }
        }
        Some(Self { origin: [ox as f32-32768.,oz as f32-32768.], axes:[axis(4,sx),axis(4+sx,sz)],width,tiles })
    }

    pub(crate) fn range(&self, low:[f32;2], high:[f32;2]) -> Option<[f32;2]> {
        let tile=|v:f32,k:usize|{
            let coordinate=((v-self.origin[k]).max(0.) as usize).min(self.axes[k].len()-1);
            self.axes[k][coordinate] as usize
        };
        // Allow for roundoff in the GPU model-to-world XZ calculation at a knot.
        let margin=0.02+1e-5*low.into_iter().chain(high).map(f32::abs).fold(0.,f32::max);
        let [x,z]=[tile(low[0]-margin,0),tile(low[1]-margin,1)];
        let [end_x,end_z]=[tile(high[0]+margin,0),tile(high[1]+margin,1)];
        if end_x<x || end_z<z || (end_x-x+1)*(end_z-z+1)>64 {return None;}
        let mut range=[u32::MAX,0];
        for row in z..=end_z {
            for col in x..=end_x {
                let h=*self.tiles.get(row*self.width+col)?;
                range[0]=range[0].min(h[0]);range[1]=range[1].max(h[1]);
            }
        }
        Some(range.map(|h|h as f32*0.001-1000.))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn includes_shared_knots_and_clamped_edges() {
        let (nx,nz)=(18usize,3usize);
        let mut words=vec![32768|(32768<<16),17|(2<<16),18|(3<<16),1];
        for i in 0..17 {words.push(i|(1<<24));}
        for i in 0..2 {words.push(i|(1<<24));}
        for z in 0..nz { for x in 0..nx {words.push(if x==8 && z==1 {1_700_000} else {1_000_000});}}
        let bytes=words.iter().flat_map(|v:&u32|v.to_le_bytes()).collect();
        let im=RgbaImage::from_raw(words.len() as u32,1,bytes).unwrap();let grid=Bounds::from_image(&im).unwrap();
        for x in [0.1,7.99,8.01,15.0] {let [lo,hi]=grid.range([x,0.1],[x,1.6]).unwrap(); assert!(lo<0.01 && hi>=700.);}
        assert!(grid.range([900.,0.1],[901.,2.]).unwrap()[1]<0.01);
    }
}
