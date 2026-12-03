/* eslint-disable @next/next/no-img-element -- Host-validated local image previews. */
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { messageImages, messagePlan, projectImagePath } from './message-images.ts';
import './copilot-message.css';

export const CopilotMessage = memo(function CopilotMessage({
  text,
  root,
  preservePlanText = false,
}: {
  text: string;
  root: string;
  preservePlanText?: boolean;
}) {
  const body = useMemo(
    () => (preservePlanText ? text : messagePlan(text).text),
    [text, preservePlanText],
  );
  const parts = useMemo(() => messageImages(body), [body]);
  return (
    <div className="copilot-message">
      {parts.map((part, index) =>
        part.kind === 'text' ? (
          <pre key={index}>{part.text}</pre>
        ) : (
          <MessageImage
            key={`${index}:${root}:${part.target}`}
            root={root}
            target={part.target}
            label={part.label}
          />
        ),
      )}
    </div>
  );
});

export function CopilotPrompt({ text, root }: { text: string; root: string }) {
  if (text.length <= 180)
    return <CopilotMessage text={text} root={root} preservePlanText />;
  const summary = text.replace(/\s+/g, ' ').slice(0, 80);
  return (
    <details className="copilot-message-prompt">
      <summary>
        <span>任务指令</span> {summary}…
      </summary>
      <CopilotMessage text={text} root={root} preservePlanText />
    </details>
  );
}

function MessageImage({
  root,
  target,
  label,
}: {
  root: string;
  target: string;
  label: string;
}) {
  const container = useRef<HTMLElement>(null);
  const [visible, setVisible] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [source, setSource] = useState('');
  const [error, setError] = useState('');
  const [expanded, setExpanded] = useState(false);
  const path = projectImagePath(target, root);
  useEffect(() => {
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        setVisible(true);
        observer.disconnect();
      }
    });
    if (container.current) observer.observe(container.current);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (!visible || !path) return;
    let alive = true;
    void window.aiGameStudio.workspace
      .assetPreview(path, root)
      .then((result) => {
        if (!alive) return;
        if (!result.ok) setError(result.error.message);
        else if (!result.value.dataUrl.startsWith('data:image/'))
          setError('文件不是可预览的图片。');
        else setSource(result.value.dataUrl);
      })
      .catch((reason) => {
        if (alive) setError(String(reason));
      });
    return () => {
      alive = false;
    };
  }, [visible, path, root, attempt]);
  return (
    <figure className="copilot-message-image" ref={container}>
      {source && !error ? (
        <button
          className="copilot-image-open"
          type="button"
          aria-label={`放大图片：${label}`}
          onClick={() => setExpanded(true)}
        >
          <img
            src={source}
            alt={label}
            onError={() => setError('图片无法解码。')}
          />
          <span>点击放大</span>
        </button>
      ) : (
        <div className="copilot-image-status" role={error ? 'alert' : 'status'}>
          {!path
            ? '此图片不在当前项目内，暂不能内嵌预览。'
            : error || '正在加载图片…'}
          {path && error && (
            <button
              type="button"
              onClick={() => {
                setSource('');
                setError('');
                setAttempt((value) => value + 1);
              }}
            >
              重试加载
            </button>
          )}
        </div>
      )}
      <figcaption>{label}</figcaption>
      <details>
        <summary>图片路径</summary>
        <code>{target}</code>
      </details>
      {expanded && (
        <ImageDialog
          source={source}
          label={label}
          onClose={() => setExpanded(false)}
        />
      )}
    </figure>
  );
}

function ImageDialog({
  source,
  label,
  onClose,
}: {
  source: string;
  label: string;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [actualSize, setActualSize] = useState(false);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    dialog.current?.showModal();
    return () => {
      previous?.focus();
    };
  }, []);
  return createPortal(
    <dialog
      className="copilot-image-dialog"
      ref={dialog}
      aria-label={`图片预览：${label}`}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <header>
        <strong>{label}</strong>
        <button type="button" onClick={() => setActualSize((value) => !value)}>
          {actualSize ? '适应窗口' : '原始尺寸'}
        </button>
        <button type="button" autoFocus onClick={onClose}>
          关闭
        </button>
      </header>
      <div className="copilot-image-canvas" data-actual-size={actualSize}>
        <img src={source} alt={label} />
      </div>
    </dialog>,
    document.body,
  );
}
