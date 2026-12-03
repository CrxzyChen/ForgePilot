import {
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { Volume2 } from 'lucide-react';
import { nativeStudioAudio } from './native-studio-audio.ts';
import './studio-audio-control.css';

export function StudioAudioControl({ nativePreview = false }: { nativePreview?: boolean } = {}) {
  const state = useSyncExternalStore(
    nativeStudioAudio.subscribe,
    nativeStudioAudio.getSnapshot,
  );
  const [open, setOpen] = useState(false);
  const [choice, setChoice] = useState<{ host: string; id: string } | null>(
    null,
  );
  const [localError, setLocalError] = useState('');
  const root = useRef<HTMLDivElement>(null),
    trigger = useRef<HTMLButtonElement>(null);
  const id = useId(),
    device = nativePreview ? null : state.device;
  const busy =
    state.phase === 'starting' ||
    state.phase === 'retiring' ||
    state.activeOperations > 0 ||
    state.queuedOperations > 0;
  const blocked = state.phase === 'blocked';
  const status = nativePreview ? '原生游戏窗口管理音频输出；此处暂不支持切换其设备。' : blocked
    ? '关闭失败，等待重试'
    : busy
      ? '正在处理设备请求…'
      : state.family === 'audio1'
        ? '音频输出已由运行会话管理'
        : device?.status === 'ready'
          ? '输出已就绪'
          : device?.status === 'closed'
            ? '输出已关闭'
            : device?.status === 'failed'
              ? '设备操作失败'
              : device
                ? '音频输出不可用'
                : '运行游戏后可选择音频输出';
  const selected =
    choice?.host === device?.hostSession &&
    (choice?.id === '' ||
      device?.devices.some((d) => d.id === choice?.id && d.available))
      ? choice!.id
      : (device?.selected ??
        device?.devices.find((d) => d.available && d.isDefault)?.id ??
        '');
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    const focus = (event: FocusEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    const key = (event: KeyboardEvent) => {
      if (
        event.key === 'Escape' &&
        root.current?.contains(event.target as Node)
      ) {
        event.stopPropagation();
        setOpen(false);
        trigger.current?.focus();
      }
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('focusin', focus);
    document.addEventListener('keydown', key, true);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('focusin', focus);
      document.removeEventListener('keydown', key, true);
    };
  }, [open]);
  const request = async (
    operation:
      | { op: 'inventory' }
      | { op: 'select' | 'recover'; device: string },
  ) => {
    if (!device) return;
    setLocalError('');
    try {
      await nativeStudioAudio.request({
        protocol: device.protocol,
        requestId: `audio-ui:${crypto.randomUUID()}`,
        hostSession: device.hostSession,
        inventoryRevision: device.inventoryRevision,
        operation,
      });
    } catch {
      setLocalError('设备正在关闭，请等待关闭完成后重试。');
    }
  };
  return (
    <div className="studio-audio-control" ref={root}>
      <button
        ref={trigger}
        type="button"
        className="studio-audio-trigger"
        title="音频输出"
        aria-label="音频输出"
        aria-expanded={open}
        aria-controls={id}
        data-error={!!state.error || blocked || undefined}
        onClick={() => setOpen((value) => !value)}
      >
        <Volume2 />
      </button>
      {open && (
        <section
          className="studio-audio-panel"
          id={id}
          aria-label="音频输出设备"
          aria-busy={busy}
        >
          <strong>音频输出</strong>
          <output className="studio-audio-status">{status}</output>
          {device && (
            <>
              <label htmlFor={`${id}-endpoint`}>输出设备</label>
              <select
                id={`${id}-endpoint`}
                value={selected}
                disabled={busy || blocked || device.status === 'closed'}
                onChange={(event) =>
                  setChoice({
                    host: device.hostSession,
                    id: event.target.value,
                  })
                }
              >
                <option value="">选择输出设备</option>
                {device.devices.map((row) => (
                  <option key={row.id} value={row.id} disabled={!row.available}>
                    {row.label || '未命名设备'}
                    {row.isDefault ? '（默认）' : ''}
                    {!row.available ? '（不可用）' : ''}
                  </option>
                ))}
              </select>
              <div className="studio-audio-actions">
                <button
                  type="button"
                  disabled={busy || blocked || device.status === 'closed'}
                  onClick={() => void request({ op: 'inventory' })}
                >
                  刷新设备
                </button>
                <button
                  type="button"
                  disabled={
                    busy || blocked || !selected || device.status === 'closed'
                  }
                  onClick={() =>
                    void request({
                      op: device.status === 'ready' ? 'select' : 'recover',
                      device: selected,
                    })
                  }
                >
                  {device.status === 'ready' ? '使用此设备' : '恢复输出'}
                </button>
              </div>
            </>
          )}
          {blocked && (
            <button
              type="button"
              className="studio-audio-retry"
              disabled={busy}
              onClick={() => nativeStudioAudio.retryRetirement()}
            >
              重试关闭
            </button>
          )}
          {(localError || state.error) && (
            <p className="studio-audio-error" role="alert">
              {localError || '音频操作未完成。'}
              {state.error && <code>{state.error.code}</code>}
            </p>
          )}
        </section>
      )}
    </div>
  );
}
