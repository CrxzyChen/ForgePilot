/** Full actual readback validation. Bounds belong to an unpublished candidate;
 * this kernel retains no array or result and preserves original failure order. */
export function validateSkinOutputSegment(output:Float32Array,start:number,end:number,morph:boolean,
  min:[number,number,number],max:[number,number,number]):void{
  for(let i=start;i<end;i+=16){
    if(output[i+7]!==1)throw Error('动画变形产生退化切线框架。');
    const px=output[i],py=output[i+1],pz=output[i+2];
    if(morph){
      const pw=output[i+3],nx=output[i+4],ny=output[i+5],nz=output[i+6],nw=output[i+7],
        tx=output[i+8],ty=output[i+9],tz=output[i+10],tw=output[i+11],
        ox=output[i+12],oy=output[i+13],oz=output[i+14],ow=output[i+15];
      // Float32 lanes sum in binary64: even 16 maximum finite lanes cannot
      // overflow. Every NaN or infinity still makes the sum nonfinite.
      if(!Number.isFinite(px+py+pz+pw+nx+ny+nz+nw+tx+ty+tz+tw+ox+oy+oz+ow))
        throw Error('动画变形方向无效。');
      if(Math.abs(nx*nx+ny*ny+nz*nz-1)>1e-3)throw Error('动画变形方向无效。');
      if(Math.abs(tx*tx+ty*ty+tz*tz-1)>1e-3)throw Error('动画变形方向无效。');
      if(Math.abs(ox*ox+oy*oy+oz*oz-1)>1e-3)throw Error('动画变形方向无效。');
      if(Math.abs(nx*tx+ny*ty+nz*tz)>1e-3||Math.abs(tw)!==1)
        throw Error('动画变形方向无效。');
    }
    if(!Number.isFinite(px))throw Error('动画变形坐标无效。');
    min[0]=Math.min(min[0],px);max[0]=Math.max(max[0],px);
    if(!Number.isFinite(py))throw Error('动画变形坐标无效。');
    min[1]=Math.min(min[1],py);max[1]=Math.max(max[1],py);
    if(!Number.isFinite(pz))throw Error('动画变形坐标无效。');
    min[2]=Math.min(min[2],pz);max[2]=Math.max(max[2],pz);
  }
}
