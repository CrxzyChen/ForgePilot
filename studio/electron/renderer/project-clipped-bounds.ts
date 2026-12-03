/** Project a transformed AABB after clipping its twelve edges to WebGL depth planes.
 * Corners use x/y/z binary order; clipping is required before perspective division. */
export function projectClippedBoxEdges(
  corners: readonly (readonly number[])[],
  width: number,
  height: number,
) {
  if (
    corners.length !== 8 ||
    corners.some((p) => p.length !== 4 || p.some((v) => !Number.isFinite(v))) ||
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    width <= 0 ||
    height <= 0
  )
    return [];
  const edges: number[][][] = [];
  for (let index = 0; index < 8; index++)
    for (const bit of [1, 2, 4]) {
      const other = index ^ bit;
      if (other < index) continue;
      const a = corners[index],
        b = corners[other];
      let low = 0,
        high = 1;
      for (const sign of [1, -1]) {
        const da = a[3] + sign * a[2],
          db = b[3] + sign * b[2];
        if (da < 0 && db < 0) {
          high = -1;
          break;
        }
        if (da < 0) low = Math.max(low, da / (da - db));
        else if (db < 0) high = Math.min(high, da / (da - db));
      }
      if (low > high) continue;
      const points: number[][] = [];
      for (const t of [low, high]) {
        const p = a.map((v, i) => v + (b[i] - v) * t);
        if (p[3] > 1e-12)
          points.push([
            ((p[0] / p[3]) * 0.5 + 0.5) * width,
            (0.5 - (p[1] / p[3]) * 0.5) * height,
          ]);
      }
      if (points.length === 2) edges.push(points);
    }
  return edges;
}

export function projectClippedBounds(
  corners: readonly (readonly number[])[],
  width: number,
  height: number,
) {
  if(corners.length!==8||corners.some(p=>p.length!==4||p.some(v=>!Number.isFinite(v)))
    ||!Number.isFinite(width)||!Number.isFinite(height)||width<=0||height<=0)return null;
  let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity,points=0;
  for(let index=0;index<8;index++)for(let bit=1;bit<=4;bit*=2){
    const other=index^bit;if(other<index)continue;
    const a=corners[index],b=corners[other];let low=0,high=1;
    for(let sign=1;sign>=-1;sign-=2){
      const da=a[3]+sign*a[2],db=b[3]+sign*b[2];
      if(da<0&&db<0){high=-1;break;}
      if(da<0)low=Math.max(low,da/(da-db));else if(db<0)high=Math.min(high,da/(da-db));
    }
    if(low>high)continue;
    const lowW=a[3]+(b[3]-a[3])*low,highW=a[3]+(b[3]-a[3])*high;
    // The original edge contributes only when both endpoints survive w clipping.
    if(!(lowW>1e-12&&highW>1e-12))continue;
    const x0=(((a[0]+(b[0]-a[0])*low)/lowW)*.5+.5)*width,
      y0=(.5-((a[1]+(b[1]-a[1])*low)/lowW)*.5)*height,
      x1=(((a[0]+(b[0]-a[0])*high)/highW)*.5+.5)*width,
      y1=(.5-((a[1]+(b[1]-a[1])*high)/highW)*.5)*height;
    minX=Math.min(minX,x0,x1);minY=Math.min(minY,y0,y1);
    maxX=Math.max(maxX,x0,x1);maxY=Math.max(maxY,y0,y1);points+=2;
  }
  if(!points)return null;
  const result = {
    left: Math.max(0, minX),
    top: Math.max(0, minY),
    right: Math.min(width, maxX),
    bottom: Math.min(height, maxY),
  };
  return result.left < result.right && result.top < result.bottom
    ? result
    : null;
}
