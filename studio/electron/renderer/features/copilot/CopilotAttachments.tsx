/* eslint-disable @next/next/no-img-element -- Electron uses local blob thumbnails, not Next image optimization. */
import {
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type Dispatch,
  type SetStateAction,
} from 'react';
import { Paperclip, FileText, X } from 'lucide-react';

export function CopilotAttachments({
  root,
  paths,
  onChange,
  onBusy,
  children,
}: {
  root: string;
  paths: string[];
  onChange: Dispatch<SetStateAction<string[]>>;
  onBusy: (busy: boolean) => void;
  children: ReactNode;
}) {
  const input = useRef<HTMLInputElement>(null),
    locked = useRef(false),
    alive = useRef(true),
    generation = useRef(0);
  const readers = useRef(new Set<FileReader>());
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [drag, setDrag] = useState(false);
  const [details, setDetails] = useState<
    Record<string, { name: string; preview?: string }>
  >({});
  const urls = useRef(new Map<string, string>());
  useEffect(() => {
    alive.current = true;
    const owner = ++generation.current;
    const previews = urls.current;
    const pendingReaders = readers.current;
    return () => {
      alive.current = false;
      generation.current = owner + 1;
      locked.current = false;
      for (const reader of pendingReaders) reader.abort();
      pendingReaders.clear();
      previews.forEach((url) => URL.revokeObjectURL(url));
      previews.clear();
      onBusy(false);
    };
  }, [root, onBusy]);
  useEffect(() => {
    for (const [path, url] of urls.current)
      if (!paths.includes(path)) {
        URL.revokeObjectURL(url);
        urls.current.delete(path);
      }
  }, [paths]);
  async function add(files: File[]) {
    if (locked.current) return;
    const owner = generation.current;
    const current = () => alive.current && generation.current === owner;
    setError('');
    if (files.length + paths.length > 16) {
      setError('最多附加 16 个文件。');
      return;
    }
    if (
      files.some((file) => !file.size || file.size > 16 * 1024 * 1024) ||
      files.reduce((sum, file) => sum + file.size, 0) > 20 * 1024 * 1024
    ) {
      setError('附件不能为空；单个最多 16 MiB，本次最多 20 MiB。');
      return;
    }
    locked.current = true;
    setBusy(true);
    onBusy(true);
    try {
      for (const file of files) {
        const data = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          readers.current.add(reader);
          reader.onloadend = () => readers.current.delete(reader);
          reader.onload = () =>
            typeof reader.result === 'string'
              ? resolve(reader.result)
              : reject(new Error('读取附件失败。'));
          reader.onerror = () => reject(new Error('读取附件失败。'));
          reader.onabort = () => reject(new Error('附件读取已取消。'));
          reader.readAsDataURL(file);
        });
        if (!current()) return;
        const result = await window.aiGameStudio.codex.importAttachment(root, {
          name: file.name,
          base64: data.slice(data.indexOf(',') + 1),
        });
        if (!current()) return;
        if (!result.ok) throw new Error(result.error.message);
        const item = result.value;
        const preview =
          item.kind === 'image' ? URL.createObjectURL(file) : undefined;
        if (preview) {
          const previous = urls.current.get(item.path);
          if (previous) URL.revokeObjectURL(previous);
          urls.current.set(item.path, preview);
        }
        setDetails((current) => ({
          ...current,
          [item.path]: { name: item.name, preview },
        }));
        onChange((current) => [...current, item.path]);
      }
    } catch (cause) {
      if (current())
        setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      if (current()) {
        locked.current = false;
        setBusy(false);
        onBusy(false);
      }
    }
  }
  return (
    <section
      className="copilot-attachment-input"
      data-dragging={drag}
      aria-busy={busy}
      onDragOver={(event) => {
        if (event.dataTransfer.types.includes('Files')) {
          event.preventDefault();
          setDrag(true);
        }
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node))
          setDrag(false);
      }}
      onDrop={(event) => {
        event.preventDefault();
        setDrag(false);
        void add(Array.from(event.dataTransfer.files));
      }}
      onPaste={(event) => {
        const images = Array.from(event.clipboardData.files).filter((file) =>
          file.type.startsWith('image/'),
        );
        if (images.length) {
          event.preventDefault();
          void add(images);
        }
      }}
    >
      <div className="attachment-chips" aria-label="待发送附件">
        {paths.map((path) => (
          <button
            key={path}
            type="button"
            title={`${path} · 点击移除`}
            aria-label={`移除附件 ${details[path]?.name ?? path}`}
            onClick={() =>
              onChange((current) => current.filter((item) => item !== path))
            }
          >
            {details[path]?.preview ? (
              <img src={details[path].preview} alt="" />
            ) : (
              <FileText />
            )}
            <span>
              {details[path]?.name ?? path.split('/').pop()}
              <small>
                {/\.(png|jpe?g|webp|gif)$/i.test(path) ? '图片' : '文件引用'}
              </small>
            </span>
            <X />
          </button>
        ))}
      </div>
      {children}
      <div className="copilot-attachment-actions">
        <button
          type="button"
          disabled={busy || paths.length >= 16}
          onClick={() => input.current?.click()}
        >
          <Paperclip />
          {busy ? '正在添加…' : '添加附件'}
        </button>
        <span>可拖入文件或粘贴截图</span>
      </div>
      <input
        ref={input}
        type="file"
        multiple
        hidden
        aria-label="选择附件文件"
        onChange={(event) => {
          void add(Array.from(event.target.files ?? []));
          event.target.value = '';
        }}
      />
      {error && (
        <p role="alert" className="copilot-attachment-error">
          {error}
        </p>
      )}
    </section>
  );
}
