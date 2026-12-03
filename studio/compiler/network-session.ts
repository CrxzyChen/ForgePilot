import { ProjectError } from '../contracts/project.ts';
import type { NetworkDefinition, NetworkField } from '../contracts/network-session.ts';
const id = (v: unknown) => typeof v === 'string' && v.length <= 64 && /^[A-Za-z0-9_-]+:[A-Za-z0-9_:./-]+$/u.test(v);
export function parseNetworkDefinition(value: unknown, version: unknown, systems: unknown, capabilities: unknown): NetworkDefinition {
  const fail = (code: string): never => { throw new ProjectError(code, 'Explicit bounded network-session/1 required.'); };
  if(version !== 'game-project/10') fail('NETWORK_PROJECT_VERSION');
  if (!value || typeof value !== 'object' || Array.isArray(value) || Buffer.byteLength(JSON.stringify(value),'utf8') > 8192) fail('NETWORK_DEFINITION');
  const v=value as Record<string,unknown>;
  if(Object.keys(v).sort().join() !== ['authority_system','client_system','fields','intents','version'].sort().join() || v.version!=='network-session/1') fail('NETWORK_VERSION');
  for(const writer of [v.authority_system,v.client_system]) {
    if(!id(writer) || !Array.isArray(systems) || !systems.some(s=>s && typeof s==='object' && s.id===writer)) fail('NETWORK_SYSTEM');
  }
  for(const list of [v.fields,v.intents]) {
    if(!Array.isArray(list) || list.length===0 || list.length>16) fail('NETWORK_FIELD_LIMIT');
    const ids=new Set<string>();
    for(const raw of list as unknown[]) {
      if(!raw || typeof raw!=='object' || Array.isArray(raw)) fail('NETWORK_FIELD_INVALID');
      const f=raw as NetworkField;
      if(Object.keys(f).sort().join()!=='id,initial,kind' || !id(f.id) || ids.has(f.id)) fail('NETWORK_FIELD_INVALID');
      ids.add(f.id);
      if(!(f.kind==='number' && typeof f.initial==='number' && Number.isFinite(f.initial) && Math.abs(f.initial)<=1e9 || f.kind==='boolean' && typeof f.initial==='boolean' || f.kind==='text' && typeof f.initial==='string' && Buffer.byteLength(f.initial,'utf8')<=128)) fail('NETWORK_FIELD_INVALID');
    }
  }
  const caps=capabilities as {features?: {id?:string;contract?:number;fallback?:string}[]}|undefined;
  if(!caps?.features?.some(f=>f.id==='server:network-session' && f.contract===1 && f.fallback==='reject')) fail('NETWORK_CAPABILITY_REQUIRED');
  return structuredClone(value) as NetworkDefinition;
}
