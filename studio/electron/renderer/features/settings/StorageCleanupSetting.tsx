import { useEffect, useRef, useState } from 'react';
import { Trash2 } from 'lucide-react';

export function StorageCleanupSetting({ busy }: { busy: boolean }) {
  const [phase, setPhase] = useState<'idle' | 'confirm' | 'clearing'>('idle');
  const [message, setMessage] = useState('');
  const running = useRef(false);
  const focusButton = useRef(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (phase === 'confirm') cancel.current?.focus();
    if (phase === 'idle' && focusButton.current) {
      focusButton.current = false;
      trigger.current?.focus();
    }
  }, [phase]);

  async function clear() {
    if (running.current || busy) return;
    running.current = true;
    setPhase('clearing');
    setMessage('正在清理临时文件…');
    try {
      const result = await window.aiGameStudio.settings.clearTemporaryFiles();
      if (!result.ok) throw Error(result.error.message);
      setMessage(result.value.cleared ? '临时文件已清理。下次构建会按需重建缓存。' : '临时目录已是空的。');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '清理未完成，请稍后重试。');
    } finally {
      running.current = false;
      focusButton.current = true;
      setPhase('idle');
    }
  }

  return (
    <section className="settings-control storage-cleanup" aria-label="构建与测试临时文件">
      <div>
        构建与测试临时文件
        <small>清理构建缓存和临时工作副本。项目、存档、SDK 和验收记录会保留。</small>
        <output>{phase === 'confirm' ? '请先结束命令行中运行的构建和测试，再确认清理。' : message}</output>
      </div>
      {phase === 'confirm' ? (
        <div className="settings-inline-controls">
          <button ref={cancel} onClick={() => { focusButton.current = true; setPhase('idle'); }}>取消</button>
          <button disabled={busy} onClick={() => void clear()}>确认清理</button>
        </div>
      ) : (
        <button ref={trigger} disabled={busy || phase === 'clearing'} aria-busy={phase === 'clearing'}
          onClick={() => { setMessage(''); setPhase('confirm'); }}>
          <Trash2 aria-hidden="true" />{phase === 'clearing' ? '正在清理…' : '清理空间'}
        </button>
      )}
    </section>
  );
}
