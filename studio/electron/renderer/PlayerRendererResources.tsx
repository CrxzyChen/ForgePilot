import type { PlayerRendererObservation } from '../../contracts/native-player-renderer.ts';

const bytes = (value: number) => value < 1024 ? `${value} B` : value < 1048576 ? `${(value / 1024).toFixed(2)} KiB` : `${(value / 1048576).toFixed(2)} MiB`;
const groups = { meshInstances: '网格实例', primitiveInstances: '图元实例', materialBindings: '材质绑定', selectedAnimationOutputs: '动画输出', controller: '控制器共享资源' } as const;
export function PlayerRendererResources({ data, closed, onOpenResource }: { data: PlayerRendererObservation; closed: boolean; onOpenResource: (path: string) => void }) {
  return <div data-renderer-resources className="player-diagnostic-resources">
    <strong>资源载荷（已计量范围）</strong>
    <p>观察 Tick {data.tick} · 源快照 Tick {data.sourceTick ?? '未知'} · 帧 {data.frame} · 设备代际 {data.deviceGeneration} · {data.backend}{closed ? ' · 已退出会话的记录' : ''}</p>
    <p>{data.format === 'native-player-renderer-resources/3' ? '资源载荷' : '已计量合计'} {bytes(data.ownedResourcePayloadBytes)} · 静态部分 {bytes(data.staticAssetPayloadBytes)}。这不是物理显存或 GPU 耗时；观察 Tick 不等于上传 Tick。</p>
    <p>静态加载累计：网格上传 {data.meshWork.gpu_uploads} / 命中 {data.meshWork.cache_hits}，独立纹理上传 {data.textureWork.gpu_uploads} / 命中 {data.textureWork.cache_hits}。不含控制器、动画和内部上传。</p>
    {data.format !== 'native-player-renderer-resources/1' && <p data-sprite-resources>精灵实例驻留 {bytes(data.dynamicPayloadBytes.spriteInstances)} · 本设备代际累计：分配 {data.spriteWork.bufferAllocations} / 释放 {data.spriteWork.bufferReleases} 个缓冲 · 上传 {data.spriteWork.outputUploads} 次 / {bytes(data.spriteWork.outputBytes)}</p>}
    {data.format === 'native-player-renderer-resources/3' && <div data-frame-target-resources className="player-diagnostic-frame-targets">
      <p>持久帧目标 {bytes(data.frameTargetPayloadBytes)} · 资源与帧目标合计 {bytes(data.observedResourceAndTargetPayloadBytes)}。均为逻辑载荷，资源预算单独计算。</p>
      <details><summary>帧目标尺寸与采样</summary><dl>{data.frameTargets.map(target => <div className="player-diagnostic-resource-group" data-frame-target={target.role} key={target.role}><dt>{({ 'multisample-color': '多重采样颜色', 'multisample-depth': '多重采样深度', 'shadow-depth': '阴影深度' })[target.role]}<code>{target.width} × {target.height} · {target.samples} 样本 · {target.format}</code></dt><dd>{bytes(target.payloadBytes)}</dd></div>)}</dl><p>阴影关闭后仍可能保留纹理；这里显示分配量，不代表阴影已绘制。</p></details>
    </div>}
    <details><summary>动态资源分组合计</summary><dl>{Object.entries(groups).map(([key,label]) => <div className="player-diagnostic-resource-group" key={key}><dt>{label}</dt><dd>{bytes(data.dynamicPayloadBytes[key as keyof typeof groups])}</dd></div>)}</dl><p>共享动态载荷未拆分到单个资源或角色，不能与下表逐行相加。</p></details>
    <p>{data.complete ? '本次快照未截断' : '本次快照已截断'} · 未关联来源 {data.unattributedRecords} 项 · 未记录 {data.droppedRecords} 项 · 未检查绘制引用 {data.drawItemsTruncated}{data.sourceAliasesTruncated ? ' · 来源别名已截断' : ''}</p>
    <section className="player-diagnostic-table" aria-label="资源静态载荷"><table><thead><tr><th>资源来源</th><th>静态部分</th></tr></thead><tbody>{data.records.map((r,i) => <tr data-renderer-row key={i}><td>{r.sources.length ? r.sources.map(source => <div key={`${source.path}:${source.sha256}`}><button type="button" data-action="open-renderer-resource" title={source.path} onClick={() => onOpenResource(source.path)}>{source.path}</button><code title={source.sha256}>{source.sha256.slice(0,16)}</code></div>) : '生成资源或未关联来源'}<code>{r.kind === 'mesh-static-payload' ? '网格静态载荷' : '独立纹理载荷'}</code></td><td>{bytes(r.payloadBytes)}{r.payloadBytes === 0 && <span>（不代表资源总成本为 0）</span>}</td></tr>)}</tbody></table></section>
    <p>未计量：{data.format === 'native-player-renderer-resources/1' ? 'Sprite 实例缓冲、' : ''}其他字形缓存、临时蒙皮、{data.format === 'native-player-renderer-resources/3' ? '交换链与合成器、临时捕获目标与传输缓冲、' : '帧目标、'}管线和驱动开销。来源按钮打开当前项目文件；这里不是完整归因或性能验收。</p>
  </div>;
}
