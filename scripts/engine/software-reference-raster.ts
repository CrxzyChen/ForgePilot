/** Test-only double precision reference. No production renderer/math imports. */
export type V3 = [number,number,number];
export type V4 = [number,number,number,number];
export type Matrix = number[];
export function finite(values: readonly number[], length?: number) {
  if ((length !== undefined && values.length !== length) || values.some(v=>!Number.isFinite(v)))
    throw Error('SOFTWARE_REFERENCE_NONFINITE_OR_SHAPE');
}
export const dot=(a:V3,b:V3)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
export const cross=(a:V3,b:V3):V3=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
export function unit(a:V3):V3 {finite(a,3);const n=Math.hypot(...a);if(n<1e-12)throw Error('SOFTWARE_REFERENCE_ZERO_DIRECTION');return a.map(v=>v/n) as V3;}
export const identity=():Matrix=>[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1];
export function multiply(a:readonly number[],b:readonly number[]):Matrix {
  finite(a,16);finite(b,16);const out=new Array<number>(16).fill(0);
  for(let c=0;c<4;c++)for(let r=0;r<4;r++)for(let k=0;k<4;k++)out[c*4+r]+=a[k*4+r]!*b[c*4+k]!;
  finite(out);return out;
}
export function inverse(m:readonly number[]):Matrix {
  finite(m,16);const rows=Array.from({length:4},(_,r)=>[...Array.from({length:4},(_,c)=>m[c*4+r]!),...Array.from({length:4},(_,c)=>r===c?1:0)]);
  for(let c=0;c<4;c++){
    let pivot=c;for(let r=c+1;r<4;r++)if(Math.abs(rows[r]![c]!)>Math.abs(rows[pivot]![c]!))pivot=r;
    if(Math.abs(rows[pivot]![c]!)<1e-14)throw Error('SOFTWARE_REFERENCE_SINGULAR_MATRIX');
    [rows[c],rows[pivot]]=[rows[pivot]!,rows[c]!];const scale=rows[c]![c]!;
    for(let j=0;j<8;j++)rows[c]![j]/=scale;
    for(let r=0;r<4;r++)if(r!==c){const factor=rows[r]![c]!;for(let j=0;j<8;j++)rows[r]![j]-=rows[c]![j]!*factor;}
  }
  const out=Array.from({length:16},(_,i)=>rows[i%4]![4+Math.floor(i/4)]!);finite(out);return out;
}
export function transform(m:readonly number[],v:V4):V4 {
  finite(m,16);finite(v,4);const out=Array.from({length:4},(_,r)=>v.reduce((sum,x,c)=>sum+m[c*4+r]!*x,0)) as V4;finite(out);return out;
}
export function point(m:readonly number[],p:V3):V3 {const v=transform(m,[...p,1]);if(Math.abs(v[3])<1e-12)throw Error('SOFTWARE_REFERENCE_ZERO_W');return [v[0]/v[3],v[1]/v[3],v[2]/v[3]];}
export function direction(m:readonly number[],v:V3):V3 {return transform(m,[...v,0]).slice(0,3) as V3;}
export function normal(m:readonly number[],n:V3):V3 {
  const inv=inverse(m);return unit([inv[0]!*n[0]+inv[1]!*n[1]+inv[2]!*n[2],inv[4]!*n[0]+inv[5]!*n[1]+inv[6]!*n[2],inv[8]!*n[0]+inv[9]!*n[1]+inv[10]!*n[2]]);
}
export function trs(position:V3,rotation:V4,scale:V3):Matrix {
  finite(position,3);finite(rotation,4);finite(scale,3);
  if(Math.abs(Math.hypot(...rotation)-1)>1e-5||scale.some(v=>Math.abs(v)<1e-12))throw Error('SOFTWARE_REFERENCE_INVALID_TRS');
  const [x,y,z,w]=rotation,[sx,sy,sz]=scale;
  return [(1-2*(y*y+z*z))*sx,2*(x*y+z*w)*sx,2*(x*z-y*w)*sx,0,
    2*(x*y-z*w)*sy,(1-2*(x*x+z*z))*sy,2*(y*z+x*w)*sy,0,
    2*(x*z+y*w)*sz,2*(y*z-x*w)*sz,(1-2*(x*x+y*y))*sz,0,...position,1];
}
/** Right-handed view, depth0..1, camera forward -Z. */
export function perspective(fov:number,aspect:number,near:number,far:number):Matrix {
  finite([fov,aspect,near,far]);if(fov<=0||fov>=Math.PI||aspect<=0||near<=0||far<=near)throw Error('SOFTWARE_REFERENCE_INVALID_CAMERA');
  const y=1/Math.tan(fov/2);return [y/aspect,0,0,0,0,y,0,0,0,0,far/(near-far),-1,0,0,near*far/(near-far),0];
}
export function orthographic(height:number,aspect:number,near:number,far:number):Matrix {
  finite([height,aspect,near,far]);if(height<=0||aspect<=0||near<=0||far<=near)throw Error('SOFTWARE_REFERENCE_INVALID_CAMERA');
  return [2/(height*aspect),0,0,0,0,2/height,0,0,0,0,1/(near-far),0,0,0,near/(near-far),1];
}
export function shadowProjection(center:V3,radius:number,lightDirection:V3,resolution:number){
  finite(center,3);finite([radius,resolution]);if(radius<=0||!Number.isSafeInteger(resolution)||resolution<4||resolution>2048)throw Error('SOFTWARE_REFERENCE_INVALID_SHADOW');
  const forward=unit(lightDirection),right=unit(cross(forward,Math.abs(forward[1])>.99?[0,0,1]:[0,1,0])),up=cross(right,forward);
  const extent=radius*resolution/(resolution-2),texel=extent*2/resolution;
  const cx=Math.round(dot(center,right)/texel)*texel,cy=Math.round(dot(center,up)/texel)*texel,cz=dot(center,forward);
  const matrix=identity();for(let c=0;c<3;c++){matrix[c*4]=right[c]!/extent;matrix[c*4+1]=up[c]!/extent;matrix[c*4+2]=forward[c]!/(2*extent);}
  matrix[12]=-cx/extent;matrix[13]=-cy/extent;matrix[14]=.5-cz/(2*extent);
  return {matrix,depthSpan:extent*2};
}
export const decode=(v:number)=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4;
export const encode=(v:number)=>v<=.0031308?v*12.92:1.055*Math.max(v,0)**(1/2.4)-.055;

export type Vertex={clip:V4;attributes:number[]};
export type Sample={x:number;y:number;sample:number;depth:number;front:boolean;attributes:number[];dx:number[];dy:number[]};
export type Raster={width:number;height:number;samples:readonly [number,number][];depth:Float64Array;work:{inputTriangles:number;clippedTriangles:number;coveredSamples:number;depthPassedSamples:number}};
export function raster(width:number,height:number,multisample=false):Raster {
  if(!Number.isSafeInteger(width)||!Number.isSafeInteger(height)||width<1||height<1||width>2048||height>2048)throw Error('SOFTWARE_REFERENCE_INVALID_SURFACE');
  const samples:readonly [number,number][]=multisample?[[.375,.125],[.875,.375],[.125,.625],[.625,.875]]:[[.5,.5]];
  const depth=new Float64Array(width*height*samples.length);depth.fill(1);
  return {width,height,samples,depth,work:{inputTriangles:0,clippedTriangles:0,coveredSamples:0,depthPassedSamples:0}};
}
const edge=(a:number[],b:number[],x:number,y:number)=>(b[0]!-a[0]!)*(y-a[1]!)-(b[1]!-a[1]!)*(x-a[0]!);
/** Six homogeneous planes; all varyings interpolate before division. */
function clipTriangle(vertices:Vertex[]):Vertex[]{
  let polygon=vertices;
  for(const plane of [(v:V4)=>v[3]+v[0],(v:V4)=>v[3]-v[0],(v:V4)=>v[3]+v[1],(v:V4)=>v[3]-v[1],(v:V4)=>v[2],(v:V4)=>v[3]-v[2]]){
    const next:Vertex[]=[];
    for(let i=0;i<polygon.length;i++){const a=polygon[i]!,b=polygon[(i+1)%polygon.length]!,da=plane(a.clip),db=plane(b.clip);
      if(da>=0)next.push(a);
      if((da<0)!==(db<0)){const t=da/(da-db);next.push({clip:a.clip.map((v,j)=>v+(b.clip[j]!-v)*t) as V4,attributes:a.attributes.map((v,j)=>v+(b.attributes[j]!-v)*t)});}
    }
    polygon=next;if(polygon.length<3)return [];
  }
  return polygon;
}
/** front-face is counterclockwise in Y-up clip space, screen rows point down. */
export function triangle(target:Raster,vertices:readonly Vertex[],doubleSided:boolean,fragment:(sample:Sample)=>boolean|void){
  if(vertices.length!==3)throw Error('SOFTWARE_REFERENCE_TRIANGLE_ARITY');const fields=vertices[0]!.attributes.length;
  for(const v of vertices){finite(v.clip,4);finite(v.attributes,fields);}
  if(fields>32)throw Error('SOFTWARE_REFERENCE_VARYING_LIMIT');
  target.work.inputTriangles++;const polygon=clipTriangle([...vertices]);
  for(let i=1;i+1<polygon.length;i++){
    target.work.clippedTriangles++;const clipped=[polygon[0]!,polygon[i]!,polygon[i+1]!];
    if(clipped.some(v=>Math.abs(v.clip[3])<1e-12))continue;
    const p=clipped.map(v=>[(v.clip[0]/v.clip[3]+1)*target.width/2,(1-v.clip[1]/v.clip[3])*target.height/2,v.clip[2]/v.clip[3],1/v.clip[3]]);
    const area=edge(p[0]!,p[1]!,p[2]![0]!,p[2]![1]!);if(Math.abs(area)<1e-12)continue;
    const front=area<0;if(!front&&!doubleSided)continue;
    const minX=Math.max(0,Math.floor(Math.min(...p.map(v=>v[0]!)))),maxX=Math.min(target.width-1,Math.floor(Math.max(...p.map(v=>v[0]!))));
    const minY=Math.max(0,Math.floor(Math.min(...p.map(v=>v[1]!)))),maxY=Math.min(target.height-1,Math.floor(Math.max(...p.map(v=>v[1]!))));
    const bx=[(p[1]![1]!-p[2]![1]!)/area,(p[2]![1]!-p[0]![1]!)/area,(p[0]![1]!-p[1]![1]!)/area];
    const by=[(p[2]![0]!-p[1]![0]!)/area,(p[0]![0]!-p[2]![0]!)/area,(p[1]![0]!-p[0]![0]!)/area];
    for(let y=minY;y<=maxY;y++)for(let x=minX;x<=maxX;x++)for(let s=0;s<target.samples.length;s++){
      const sample=target.samples[s]!,xx=x+sample[0],yy=y+sample[1];
      const b=[edge(p[1]!,p[2]!,xx,yy)/area,edge(p[2]!,p[0]!,xx,yy)/area,edge(p[0]!,p[1]!,xx,yy)/area];
      if(b.some(v=>v<0))continue;target.work.coveredSamples++;
      const z=b.reduce((v,n,j)=>v+n*p[j]![2]!,0),index=(y*target.width+x)*target.samples.length+s;
      if(z<0||z>1||z>target.depth[index]!)continue;
      const denominator=b.reduce((v,n,j)=>v+n*p[j]![3]!,0),ddx=bx.reduce((v,n,j)=>v+n*p[j]![3]!,0),ddy=by.reduce((v,n,j)=>v+n*p[j]![3]!,0);
      if(Math.abs(denominator)<1e-12)throw Error('SOFTWARE_REFERENCE_INTERPOLATION_W');
      const attributes=new Array<number>(fields),dx=new Array<number>(fields),dy=new Array<number>(fields);
      for(let f=0;f<fields;f++){
        let numerator=0,nx=0,ny=0;
        for(let j=0;j<3;j++){const v=clipped[j]!.attributes[f]!*p[j]![3]!;numerator+=b[j]!*v;nx+=bx[j]!*v;ny+=by[j]!*v;}
        attributes[f]=numerator/denominator;dx[f]=(nx*denominator-numerator*ddx)/(denominator*denominator);dy[f]=(ny*denominator-numerator*ddy)/(denominator*denominator);
      }
      if(fragment({x,y,sample:s,depth:z,front,attributes,dx,dy})===false)continue;
      target.depth[index]=z;target.work.depthPassedSamples++;
    }
  }
}

/** Independent selected linear-light GGX/Smith/Schlick response. */
export function pbr(base:V3,metal:number,roughness:number,n:V3,v:V3,l:V3):V3 {
  finite([...base,metal,roughness,...n,...v,...l]);if(metal<0||metal>1||roughness<0||roughness>1)throw Error('SOFTWARE_REFERENCE_INVALID_PBR');
  const nl=Math.max(0,dot(n,l)),nv=Math.max(0,dot(n,v));if(!nl||!nv)return [0,0,0];
  const sum=v.map((x,i)=>x+l[i]!) as V3,len=Math.max(Math.hypot(...sum),1e-6),h=sum.map(x=>x/len) as V3;
  const nh=Math.max(0,Math.min(1,dot(n,h))),vh=Math.max(0,Math.min(1,dot(v,h))),alpha=Math.max(.002,roughness**2),a2=alpha**2;
  const distribution=a2/(Math.PI*(1+nh*nh*(a2-1))**2);
  const visibility=.5/Math.max(1e-6,nl*Math.sqrt(nv*nv*(1-a2)+a2)+nv*Math.sqrt(nl*nl*(1-a2)+a2));
  return base.map(c=>{const f0=.04+(c-.04)*metal,f=f0+(1-f0)*(1-vh)**5;return ((1-f)*c*(1-metal)/Math.PI+f*distribution*visibility)*nl;}) as V3;
}
export function shadowVisibility(depth:Float64Array,resolution:number,matrix:Matrix,bias:number,world:V3,worldDx:V3,worldDy:V3){
  if(depth.length!==resolution*resolution||!Number.isFinite(bias)||bias<0)throw Error('SOFTWARE_REFERENCE_SHADOW_SHAPE');
  const pos=point(matrix,world),ddx=direction(matrix,worldDx),ddy=direction(matrix,worldDy),u=(pos[0]+1)/2,v=(pos[1]+1)/2,z=pos[2];
  if(u<0||u>1||v<0||v>1||z<0||z>1)return 1;
  const ax=ddx[0]/2,ay=ddx[1]/2,bx=ddy[0]/2,by=ddy[1]/2,det=ax*by-ay*bx;
  const gx=Math.abs(det)>1e-12?(ddx[2]*by-ddy[2]*ay)/det:0,gy=Math.abs(det)>1e-12?(ddy[2]*ax-ddx[2]*bx)/det:0;
  let lit=0;
  for(let oy=-1;oy<=1;oy++)for(let ox=-1;ox<=1;ox++){
    const su=u+ox/resolution,sv=v+oy/resolution;
    if(su<0||su>1||sv<0||sv>1){lit++;continue;}
    const tx=Math.min(resolution-1,Math.floor(su*resolution)),ty=Math.min(resolution-1,Math.floor(sv*resolution));
    const receiver=z+gx*((tx+.5)/resolution-u)+gy*((ty+.5)/resolution-v);
    // Depth surface screen rows run down, shadow UV V runs up.
    if(receiver-bias<=depth[(resolution-1-ty)*resolution+tx]!)lit++;
  }
  return lit/9;
}
