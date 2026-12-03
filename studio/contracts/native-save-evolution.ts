/** Immutable authored compatibility. Live progress belongs exclusively to Runtime. */
export type NativeSaveIdentity = {
  version: 'native-save-identity/1'; release: string; source_revision: string;
  scene_id: string; scene_key: string | null; schema_hash: string; resources: string;
};
export type NativeSaveExpression =
  | { op: 'old' | 'item'; path: string[] }
  | { op: 'literal'; value: unknown }
  | { op: 'record'; fields: Record<string, NativeSaveExpression> }
  | { op: 'array'; from: string[]; item: NativeSaveExpression };
export type NativeSaveEvolution = {
  version: 'native-save-evolution/1'; release: string; mode: 'progress-resume/1';
  accepts: Array<{ from: NativeSaveIdentity; target_scene: string | null; value: NativeSaveExpression }>;
};
const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const keys = (v: object, names: string) => Object.keys(v).sort().join(',') === names;
const utf8 = (s: string) => {let n=0;for(const c of s){const p=c.codePointAt(0)!;n+=p<=0x7f?1:p<=0x7ff?2:p<=0xffff?3:4;}return n;};
const bytes = (v: unknown) => utf8(JSON.stringify(v));
const semantic = (v: unknown): v is string => typeof v === 'string' && bytes(v) - 2 <= 256 && /^[a-zA-Z0-9_./-]+:[a-zA-Z0-9_:./-]+$/.test(v);
const hash = (v: unknown) => typeof v === 'string' && /^[a-f0-9]{64}$/.test(v);
const field = (v: unknown): v is string => typeof v === 'string' && /^[a-zA-Z0-9_]{1,128}$/.test(v) && !['__proto__','constructor','prototype'].includes(v);
const path = (v: unknown) => Array.isArray(v) && v.length <= 8 && v.every(field);
export function validNativeSaveIdentity(v: unknown): v is NativeSaveIdentity {
  return record(v) && keys(v,'release,resources,scene_id,scene_key,schema_hash,source_revision,version')
    && v.version === 'native-save-identity/1' && semantic(v.release) && semantic(v.scene_id)
    && (v.scene_key === null || semantic(v.scene_key)) && hash(v.source_revision) && hash(v.schema_hash) && hash(v.resources);
}
function literal(v: unknown): boolean {
  let nodes=0, elements=0, text=0;
  const visit=(v: unknown, depth: number): boolean => {
    if (++nodes>4096 || depth>9) return false;
    if (Array.isArray(v)) { elements+=v.length; return v.length<=256 && elements<=1024 && v.every(c=>visit(c,depth+1)); }
    if (record(v)) return Object.entries(v).every(([k,c])=> {text+=bytes(k)-2;return field(k)&&visit(c,depth+1);});
    if (typeof v==='string') { const size=utf8(v);text+=size;return size<=8192; }
    return typeof v==='boolean' || typeof v==='number'&&Number.isFinite(v);
  };
  return visit(v,1) && text<=32768 && bytes(v)<=65536;
}
function expression(v: unknown): boolean {
  let nodes=0;
  const visit=(v:unknown,depth:number,inArray:boolean):boolean=> {
    if (++nodes>256 || depth>8 || !record(v)) return false;
    switch(v.op) {
      case 'old': case 'item': return keys(v,'op,path') && path(v.path) && (v.op==='old'||inArray);
      case 'literal': return keys(v,'op,value') && literal(v.value);
      case 'record': return keys(v,'fields,op') && record(v.fields) && Object.keys(v.fields).length>0 && Object.keys(v.fields).length<=256
        && Object.entries(v.fields).every(([k,c])=>field(k)&&visit(c,depth+1,inArray));
      case 'array': return keys(v,'from,item,op') && path(v.from) && visit(v.item,depth+1,true);
      default: return false;
    }
  };
  return visit(v,1,false);
}
export function validNativeSaveEvolution(v: unknown): v is NativeSaveEvolution {
  if (!record(v) || !keys(v,'accepts,mode,release,version') || v.version!=='native-save-evolution/1' || v.mode!=='progress-resume/1'
      || !semantic(v.release) || !Array.isArray(v.accepts) || v.accepts.length>256 || bytes(v)>1048576) return false;
  const identities=new Set<string>();
  return v.accepts.every(r=> {
    if (!record(r)||!keys(r,'from,target_scene,value')||!validNativeSaveIdentity(r.from)||r.from.release===v.release
        || !(r.target_scene===null||semantic(r.target_scene))||!expression(r.value)) return false;
    const identity=JSON.stringify(Object.entries(r.from).sort(([a],[b])=>a<b?-1:a>b?1:0));
    if (identities.has(identity)) return false;
    identities.add(identity);return true;
  });
}
