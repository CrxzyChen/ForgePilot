import { memo } from 'react';
import { Image } from 'lucide-react';
import type { RuntimeSessionSummary } from '../../workspace/workspace-types.ts';

// These details change independently of the live Tick and capture command.
// Normal shallow comparison keeps new snapshots and preview URLs observable.
export const WorkbenchObservationDetails = memo(function WorkbenchObservationDetails({
  observation, preview,
}: { observation: RuntimeSessionSummary['latestObservation']; preview?: string }) {
      const observationErrors =
        observation?.diagnostics.filter((item) => item.severity === 'error') ??
        [];
      const observationWarnings =
        observation?.diagnostics.filter(
          (item) => item.severity === 'warning',
        ) ?? [];
  return (<>
            {observation ? (
              <div className="runtime-observation-body">
                <div className="runtime-observation-preview">
                  {preview ? (
                    /* oxlint-disable-next-line next/no-img-element */ <img
                      src={preview}
                      alt={`${observation.checkpointId} 运行观察`}
                    />
                  ) : (
                    <Image />
                  )}
                </div>
                <div className="runtime-observation-metrics">
                  <span>
                    <small>检查点</small>
                    <code>{observation.checkpointId}</code>
                  </span>
                  <span>
                    <small>画面</small>
                    <strong>
                      {observation.drawables.length} Drawable ·{' '}
                      {observation.ui.length} UI
                    </strong>
                  </span>
                  <span>
                    <small>声音</small>
                    <strong>{observation.audio.events.length} Event</strong>
                  </span>
                  <span>
                    <small>诊断</small>
                    <strong
                      data-severity={
                        observationErrors.length
                          ? 'error'
                          : observationWarnings.length
                            ? 'warning'
                            : 'ok'
                      }
                    >
                      {observationErrors.length} 错误 ·{' '}
                      {observationWarnings.length} 警告
                    </strong>
                  </span>
                  <span>
                    <small>帧哈希</small>
                    <code>{observation.frameArtifact.sha256.slice(0, 16)}</code>
                  </span>
                </div>
                <div className="runtime-observation-diagnostics">
                  {observation.diagnostics.slice(0, 5).map((diagnostic) => (
                    <code
                      key={`${diagnostic.code}:${diagnostic.objectId ?? diagnostic.assetId ?? diagnostic.tick}`}
                      data-severity={diagnostic.severity}
                      title={diagnostic.message}
                    >
                      {diagnostic.code} ·{' '}
                      {diagnostic.objectId ??
                        diagnostic.componentId ??
                        diagnostic.assetId ??
                        `Tick ${diagnostic.tick}`}
                    </code>
                  ))}
                  {observation.diagnostics.length === 0 && (
                    <p>该检查点未发现资源、布局或音频诊断。</p>
                  )}
                </div>
              </div>
            ) : (
              <p className="runtime-observation-empty">
                捕获后可在 Studio 与 Copilot 中按稳定 ID 查看同一份证据。
              </p>
            )}
  </>);
});

export const WorkbenchRuntimeDebug = memo(function WorkbenchRuntimeDebug({
  systemTrace,
}: Pick<RuntimeSessionSummary, 'pausedAt' | 'watches' | 'systemTrace'>) {
  return (<>
          <section className="runtime-watch-grid">
            <div>
              <strong>原生调试边界</strong>
              <p>底部「调试」提供单Tick、语义输入记录与独立回放；显式「源码断点」模式提供语句断点、步进和只读局部变量。完整调用栈、观察表达式及保状态热更尚未实现。</p>
            </div>
            <div>
              <strong>System trace</strong>
              {(systemTrace ?? [])
                .slice(-20)
                .map((trace, index) => (
                  <code
                    key={`${String(trace.tick)}:${String(trace.systemId)}:${index}`}
                  >
                    T{String(trace.tick)} · {String(trace.phase)} ·{' '}
                    {String(trace.systemId)} · {String(trace.status)}
                  </code>
                ))}
              {(systemTrace ?? []).length === 0 && (
                <p>当前没有可用的逐System轨迹；可在「调试」读取提交观察。空结果不表示项目没有System。</p>
              )}
            </div>
          </section>
  </>);
});
