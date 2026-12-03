import type { PlayerUploadEvent, PlayerUploadSnapshot } from '../../contracts/native-player-uploads.ts';

const outcomes = { PRESENTED_OR_OFFSCREEN_RENDERED: '本次渲染完成', DEFERRED: '本次渲染延后', FAILED: '本次渲染失败' };
export function PlayerUploadEvents({ data, closed, busy, canLocate, onLocate }: {
  data: PlayerUploadSnapshot; closed: boolean; busy: boolean; canLocate: boolean;
  onLocate: (event: PlayerUploadEvent, field: string | null) => void;
}) {
  const c = data.context, source = 'format' in c.source ? c.source : null;
  return <section data-player-uploads className="player-diagnostic-resources" aria-label="精灵上传调用记录">
    <strong>精灵上传 · {data.events.length} 次调用 · {data.events.reduce((sum, e) => sum + e.payloadBytes, 0)} 字节</strong>
    <p>记录 CPU 端缓冲初始化与写入调用，不代表 GPU 传输完成或整帧耗时。{closed ? '已退出会话的记录。' : ''}</p>
    <p data-upload-outcome>{outcomes[data.outcome]}{data.error ? ` · ${data.error}` : ''} · {data.complete ? '本次记录完整' : '本次记录不完整'} · 未记录 {data.droppedEvents} · 来源不完整 {data.unattributedEvents}</p>
    <p>源快照 Tick {c.sourceTick ?? '未知'} · 设备代际 {c.deviceGeneration} · 渲染尝试 {c.renderAttempt}</p>
    <details><summary>提交来源与计量范围</summary><dl><dt>执行会话</dt><dd>{c.sourceSession ?? '未知'}</dd><dt>执行代际</dt><dd>{c.sourceGeneration ?? '未知'}</dd>{source ? <><dt>场景文件</dt><dd>{source.path}</dd><dt>场景 / 选择</dt><dd>{source.sceneId} / {source.selection ?? '入口'}</dd><dt>来源哈希</dt><dd>{source.sourceSha256}</dd><dt>执行修订</dt><dd>{source.sourceRevision}</dd></> : <><dt>来源不可用</dt><dd>{'unavailable' in c.source ? c.source.unavailable : '未知'}</dd></>}</dl><p>此处为编译时的来源声明。点击定位时重新校验当前文件；已知字段依赖不证明哪个编辑导致了上传。未计入静态纹理与网格、网格实例与材质、控制器与动态几何及其他上传。</p></details>
    {!source && <p data-upload-source-unavailable>来源不可用，无法定位到项目文件。</p>}
    {data.events.length === 0 ? <p data-upload-empty>本次渲染尝试没有记录到精灵缓冲写入。</p> : <div className="player-diagnostic-table"><table><thead><tr><th>对象 / 派生输出</th><th>调用</th><th>字节</th></tr></thead><tbody>{data.events.map((event, index) => <tr key={`${c.renderAttempt}:${index}`} data-upload-event>
      <td><button type="button" data-action="locate-upload-component" disabled={busy || !canLocate || !source || !event.objectId || !event.componentId} onClick={() => onLocate(event, null)}>{event.objectId ?? '对象未知'} / {event.componentId ?? '组件未知'}</button><code>派生输出：{event.changedOutputFields.join('、')}</code><details><summary>已知依赖与语义身份</summary><code>{event.renderId ?? '渲染身份未知'}</code><div className="player-upload-dependencies">{event.sourceDependencies.map(dependency => <button type="button" key={dependency.field} data-action="locate-upload-field" data-upload-field={dependency.field} disabled={busy || !canLocate || !source || !event.objectId || !event.componentId} onClick={() => onLocate(event, dependency.field)}>定位 {dependency.field}</button>)}</div>{event.unresolvedDependencies.length > 0 && <p>世界变换的祖先、约束与附着贡献尚未逐项定位。</p>}{event.attribution === 'PARTIAL_OR_UNAVAILABLE' && <p>此调用来源不完整。</p>}</details></td>
      <td>{event.operation === 'buffer-initialize' ? '初始化' : '写入'}<code>{event.category === 'sprite-instance' ? '实例' : '仿射'}</code></td><td>{event.payloadBytes}</td>
    </tr>)}</tbody></table></div>}
  </section>;
}
