import type { PlayerStaticUploadEvent, PlayerStaticUploadSnapshot } from '../../contracts/native-player-static-uploads.ts';

const categories = { 'static-texture': '独立纹理', 'static-mesh-texture': '网格内嵌纹理', 'static-mesh-vertices': '网格顶点', 'static-mesh-material-settings': '导入材质参数' };
const outcomes = { PRESENTED_OR_OFFSCREEN_RENDERED: '本次渲染完成', DEFERRED: '本次渲染延后', FAILED: '本次渲染失败' };
export function PlayerStaticUploadEvents({ data, closed, busy, canLocate, onLocate }: {
  data: PlayerStaticUploadSnapshot; closed: boolean; busy: boolean; canLocate: boolean;
  onLocate: (event: PlayerStaticUploadEvent) => void;
}) {
  const c = data.context, source = 'format' in c.source ? c.source : null;
  return <section data-player-static-uploads className="player-diagnostic-resources" aria-label="静态资源上传调用记录">
    <strong>静态上传 · {data.events.length} 次调用 · {data.events.reduce((sum, event) => sum + event.payloadBytes, 0)} 字节</strong>
    <p>记录 CPU 端纹理写入与缓冲初始化调用，不代表 GPU 传输完成或整帧耗时。{closed ? '已退出会话的记录。' : ''}</p>
    <p data-static-upload-outcome>{outcomes[data.outcome]}{data.error ? ` · ${data.error}` : ''}{data.errorTruncated ? '（错误说明已截断）' : ''} · {data.complete ? '本次记录完整' : '本次记录不完整'} · 未记录 {data.droppedEvents} · 资源身份不完整 {data.unavailableResourceEvents}</p>
    <p>源快照 Tick {c.sourceTick ?? '未知'} · 设备代际 {c.deviceGeneration} · 渲染尝试 {c.renderAttempt}</p>
    <details><summary>提交来源与计量范围</summary><dl><dt>执行会话</dt><dd>{c.sourceSession ?? '未知'}</dd><dt>执行代际</dt><dd>{c.sourceGeneration ?? '未知'}</dd>{source ? <><dt>场景文件</dt><dd>{source.path}</dd><dt>场景 / 选择</dt><dd>{source.sceneId} / {source.selection ?? '入口'}</dd><dt>来源哈希</dt><dd>{source.sourceSha256}</dd><dt>执行修订</dt><dd>{source.sourceRevision}</dd></> : <><dt>场景来源不可用</dt><dd>{'unavailable' in c.source ? c.source.unavailable : '未知'}</dd></>}</dl><p>Tick 表示本次使用的提交快照，不是资源导入时刻。资源可能被多个场景对象共享；路径与哈希不证明唯一引用者或上传原因。未计入精灵缓冲、网格实例与动态材质、控制器与动态几何、内部默认资源、UI 及其他上传。</p></details>
    {!canLocate && <p>此视图暂不支持资源定位。</p>}
    {data.events.length === 0 ? <p data-static-upload-empty>本次渲染尝试没有记录到静态资源上传。</p> : <div className="player-diagnostic-table"><table><thead><tr><th>资源 / 类别</th><th>调用</th><th>字节</th></tr></thead><tbody>{data.events.map((event, index) => <tr key={`${c.renderAttempt}:${index}`} data-static-upload-event data-resource-path={event.resource.path ?? undefined} data-resource-hash={event.resource.contentSha256 ?? undefined} data-resource-category={event.category}>
      <td><button type="button" data-action="locate-static-upload-resource" title="校验当前文件后打开资源" disabled={busy || !canLocate || event.resource.unavailable !== null || !event.resource.path || !event.resource.contentSha256} onClick={() => onLocate(event)}>{event.resource.path ?? '资源路径未知'}</button><code>{categories[event.category]}</code><code>{event.resource.contentSha256 ?? '内容哈希未知'}</code>{event.resource.unavailable && <p data-static-resource-unavailable>资源身份不完整，无法定位。</p>}</td>
      <td>{event.operation === 'texture-write' ? '纹理写入' : '缓冲初始化'}{event.texture && <code>{event.texture.width} × {event.texture.height} · mip {event.texture.mipLevel} · {event.texture.colorSpace}</code>}</td><td>{event.payloadBytes}</td>
    </tr>)}</tbody></table></div>}
  </section>;
}
