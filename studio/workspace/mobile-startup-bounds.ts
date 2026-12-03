import {composeModelMatrix,multiplyModelMatrices,transformModelPoint} from '../model/model-geometry.ts';

type Node = {matrix?:number[]; translation?:number[]; rotation?:number[]; scale?:number[]; mesh?:number; children?:number[]};
type Header = {
  scene?:number; scenes:{nodes?:number[]}[]; nodes:Node[];
  meshes:{primitives:{attributes:{POSITION:number};material?:number}[]}[]; accessors:{min:number[];max:number[]}[];
  materials?:{extras?:{forgepilotDistanceBand?:{enter:[number,number]|null;exit:[number,number]|null;surface:string}}}[];
};

// Studio has already admitted these models. Index the selected scene, including
// node transforms, so a terrain tile baked far from its origin keeps its true bounds.
export function startupMeshBounds(bytes:Buffer, residency?:{far:number;projected:boolean;shadow:boolean}):number[][] {
  if(bytes.toString('ascii',0,4)!=='glTF'||bytes.readUInt32LE(16)!==0x4e4f534a)throw Error('MOBILE_STARTUP_GLB');
  const glb=JSON.parse(bytes.toString('utf8',20,20+bytes.readUInt32LE(12))) as Header;
  const low=[Infinity,Infinity,Infinity], high=[-Infinity,-Infinity,-Infinity];
  const seen=new Set<number>();
  function visit(index:number,parent:number[]) {
    if(seen.has(index))throw Error('MOBILE_STARTUP_NODE_HIERARCHY');
    seen.add(index);
    const n=glb.nodes[index];
    const world=multiplyModelMatrices(parent,n.matrix??composeModelMatrix(n.translation??[0,0,0],n.rotation??[0,0,0,1],n.scale??[1,1,1]));
    if(n.mesh!==undefined)for(const primitive of glb.meshes[n.mesh].primitives) {
      const {min,max}=glb.accessors[primitive.attributes.POSITION];
      if(residency) {
        const band=primitive.material===undefined?undefined:glb.materials?.[primitive.material]?.extras?.forgepilotDistanceBand;
        residency.far=Math.max(residency.far,band?.exit?.[1]??Infinity);
        residency.projected ||= band?.surface==='triangulated-grid/1' || band?.surface==='triangulated-grid/2';
        // The mobile depth pass admits ordinary materials and the first opaque model band.
        residency.shadow ||= !band || (band.surface==='model' && !band.enter);
      }
      for(const x of [min[0],max[0]])for(const y of [min[1],max[1]])for(const z of [min[2],max[2]]) {
        const p=transformModelPoint(world,[x,y,z]);
        for(let i=0;i<3;i++){low[i]=Math.min(low[i],p[i]);high[i]=Math.max(high[i],p[i]);}
      }
    }
    for(const child of n.children??[])visit(child,world);
  }
  const identity=composeModelMatrix([0,0,0],[0,0,0,1],[1,1,1]);
  for(const node of glb.scenes[glb.scene??0].nodes??[])visit(node,identity);
  if(![...low,...high].every(Number.isFinite))throw Error('MOBILE_STARTUP_MESH_BOUNDS');
  return [low,high];
}
