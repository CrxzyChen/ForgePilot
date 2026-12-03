import type { PlayerMeshUploadSnapshot } from '../../contracts/native-player-mesh-uploads.ts';
import type { MeshUploadSourceTarget } from '../../contracts/native-player-mesh-upload-source.ts';
const fields: Record<string,string> = {worldMatrix:'最终世界变换',color:'颜色',alphaCutoff:'透明裁切',toon:'卡通明暗',toonShadow:'卡通阴影',outline:'描边',emissive:'自发光',materialFactors:'材质标量'};
const roles = {mesh:'网格依赖',normal:'法线贴图',metallicRoughness:'金属度/粗糙度贴图'};
const outcomes = {PRESENTED_OR_OFFSCREEN_RENDERED:'本次渲染完成',DEFERRED:'本次渲染延后',FAILED:'本次渲染失败'};
export function PlayerMeshUploadEvents({data,closed,busy,canLocate,onLocate}:{data:PlayerMeshUploadSnapshot;closed:boolean;busy:boolean;canLocate:boolean;onLocate:(target:MeshUploadSourceTarget)=>void}) {
  const c=data.context,source='format' in c.source?c.source:null;
  return <section data-player-mesh-uploads className="player-diagnostic-resources" aria-label="网格上传调用记录">
    <strong>网格上传 · {data.events.length} 次调用 · {data.events.reduce((n,e)=>n+e.payloadBytes,0)} 字节</strong>
    <p>记录 CPU 缓冲写入与初始化，不代表 GPU 传输完成或整帧耗时。{closed?'已退出会话的记录。':''}</p>
    <p data-mesh-upload-outcome>{outcomes[data.outcome]}{data.error?` · ${data.error}`:''}{data.errorTruncated?'（错误说明已截断）':''} · {data.complete?'本次记录完整':'本次记录不完整'} · 未记录 {data.droppedEvents} · 归因不完整 {data.unattributedEvents} · 未保留身份 {data.omittedIdentityBindings}</p>
    <p>源快照 Tick {c.sourceTick??'未知'} · 设备代际 {c.deviceGeneration} · 渲染尝试 {c.renderAttempt}</p>
    <details><summary>提交来源与计量范围</summary><dl><dt>执行会话</dt><dd>{c.sourceSession??'未知'}</dd><dt>执行代际</dt><dd>{c.sourceGeneration??'未知'}</dd>{source?<><dt>场景文件</dt><dd>{source.path}</dd><dt>来源哈希</dt><dd>{source.sourceSha256}</dd><dt>场景 / 选择</dt><dd>{source.sceneId} / {source.selection??'入口'}</dd><dt>执行修订</dt><dd>{source.sourceRevision}</dd></>:<><dt>场景来源不可用</dt><dd>{'unavailable' in c.source?c.source.unavailable:'未知'}</dd></>}</dl><p>变化字段描述最终上传输出，不证明哪次编辑触发上传。变换还可能来自父级、约束或挂接；导入部件的材质贡献尚未完全归因。共享绑定的依赖不是唯一引用对象。未计入精灵、静态资源、控制器与动态几何、内部默认资源、UI 及其他上传。</p></details>
    {!canLocate&&<p>此视图暂不支持来源定位。</p>}
    {!data.events.length?<p data-mesh-upload-empty>本次渲染尝试没有记录到网格上传。</p>:<div className="player-diagnostic-table"><table><thead><tr><th>对象 / 依赖</th><th>调用 / 输出</th><th>字节</th></tr></thead><tbody>{data.events.map((e,index)=><tr key={`${c.renderAttempt}:${index}`} data-mesh-upload-event data-mesh-category={e.category} data-object-id={e.category==='mesh-instance'?e.objectId??undefined:undefined}>
      <td>{e.category==='mesh-instance'?<><code>{e.objectId??'对象身份未知'}</code><div className="player-upload-dependencies">{(['mesh','material'] as const).map(kind=>{
        const id=kind==='mesh'?e.meshComponentId:e.materialComponentId;
        const target:MeshUploadSourceTarget|null=source&&e.objectId&&id?{format:'native-player-mesh-upload-source-target/1',kind:'component',source,objectId:e.objectId,componentId:id,componentType:kind==='mesh'?'render:mesh3d':'render:material'}:null;
        return <button key={kind} type="button" data-action={kind==='mesh'?'locate-mesh-component':'locate-mesh-material'} data-component-id={id??undefined} disabled={busy||!canLocate||!target} onClick={()=>{if(target)onLocate(target);}}>{kind==='mesh'?'定位网格组件':'定位材质组件'}</button>;
      })}</div>{e.attribution==='PARTIAL_OR_UNAVAILABLE'&&<p>身份或来源不完整，仅可定位已知组件。</p>}</>:<><code>共享材质设置 · 无唯一引用对象</code>{e.resources.map(r=><div key={r.role}><code>{roles[r.role]}</code><button type="button" data-action="locate-mesh-resource" data-resource-role={r.role} data-resource-path={'path' in r?r.path:undefined} data-resource-hash={'contentSha256' in r?r.contentSha256:undefined} disabled={busy||!canLocate||!('path' in r)} onClick={()=>{if('path' in r)onLocate({format:'native-player-mesh-upload-source-target/1',kind:'resource',role:r.role,resource:{path:r.path,contentSha256:r.contentSha256}});}}>{'path' in r?r.path:'资源身份未知'}</button>{'contentSha256' in r&&<code>{r.contentSha256}</code>}</div>)}</>}</td>
      <td>{e.operation==='buffer-write'?'缓冲写入':'缓冲初始化'}<code>{e.category==='mesh-instance'?e.changedOutputFields.map(f=>fields[f]??f).join('、'):'遮蔽强度 / 卡通方向（完整参数块）'}</code></td><td>{e.payloadBytes}</td>
    </tr>)}</tbody></table></div>}
  </section>;
}
