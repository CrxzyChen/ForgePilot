import type { PlayerControllerGpuSnapshot } from '../../contracts/native-player-controller-gpu.ts';

export function PlayerControllerGpu({ data, closed, onOpenResource }: { data: PlayerControllerGpuSnapshot; closed: boolean; onOpenResource: (path: string) => void }) {
  return <div data-controller-gpu className="player-diagnostic-resources">
    <strong>控制器计算阶段</strong>
    <p>计算输入 Tick {data.source.tick} · 更新 {data.updatedInstances.length} 个实例 / {data.partDeformations} 个部件 · 设备代际 {data.deviceGeneration} · {data.backend}{closed ? ' · 已退出会话的记录' : ''}</p>
    <p>两段耗时汇总本次更新的实例。输入 Tick 不是显示帧或发布帧；未计入上传、其他动画、排队、渲染、呈现、合成和屏幕扫描，不是整帧耗时或性能验收。</p>
    <dl>{data.passes.map(p => <div className="player-diagnostic-resource-group" key={p.stage}><dt>{p.stage === 'morph-skin' ? '形变 / 蒙皮' : '校验 / 顶点打包'}</dt><dd data-controller-stage={p.stage}>{p.durationMs.toFixed(6)} ms</dd></div>)}</dl>
    <details><summary>计算来源与原始时间戳</summary><dl><dt>运行会话</dt><dd>{data.source.session}</dd><dt>执行修订</dt><dd>{data.source.revision}</dd><dt>场景</dt><dd>{data.source.scene}</dd><dt>周期</dt><dd>{data.timestampPeriodNs} ns</dd>{data.passes.map(p => <div className="player-diagnostic-resource-group" key={p.stage}><dt>{p.stage}</dt><dd>{p.rawStart} → {p.rawEnd}</dd></div>)}</dl><p>执行修订属于准入后的运行时，与上方启动项目修订不同。</p></details>
    <details><summary>本次更新实例</summary><dl>{data.updatedInstances.map(id => <div className="player-diagnostic-resource-group" key={id}><dt>实例</dt><dd>{id}</dd></div>)}</dl></details>
    <section className="player-diagnostic-table" aria-label="控制器计算资源"><table><thead><tr><th>资源来源</th><th>运行时哈希</th></tr></thead><tbody>
      {(['controller','base'] as const).map(name => <tr key={name}><td><button type="button" data-action="open-controller-resource" onClick={() => onOpenResource(data.resources[name].path)}>{data.resources[name].path}</button><code>{name === 'controller' ? '控制器' : '形变基准'}</code></td><td>{data.resources[name].sha256}</td></tr>)}
      {data.resources.parts.map(p => <tr key={p.resource}><td><code>{p.resource}</code><code>{p.skinId}</code><button type="button" data-action="open-controller-resource" onClick={() => onOpenResource(p.animationPath)}>{p.animationPath}</button></td><td><code>{p.sourceHash}</code><code>{p.animationHash}</code></td></tr>)}
    </tbody></table></section><p>资源按钮打开当前项目文件；哈希属于本次运行的资源。</p>
  </div>;
}
