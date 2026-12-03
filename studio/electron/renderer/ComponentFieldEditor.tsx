import { useLayoutEffect, useRef, useState, type FocusEvent, type KeyboardEvent } from 'react';
import type { ComponentField } from '../../contracts/component-definitions.ts';
import type { DocumentSession } from './features/documents/document-session.ts';

function text(value: unknown): string {
  if (value === undefined || value === null) return '';
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return String(value);
  return JSON.stringify(value) ?? '';
}

function number(value: string): number {
  const trimmed = value.trim();
  if (
    !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/iu.test(trimmed) ||
    !Number.isFinite(Number(trimmed))
  ) {
    throw Error('请输入完整的有限数值；Esc 可取消修改。');
  }
  return Number(trimmed);
}

/** The owner keys this editor by scene/object/component/field. Drafts never write source. */
export function ComponentFieldEditor({
  field,
  value,
  disabled,
  onCommit,
  choices,
  choiceError,
  documentSession,
  scenePath,
}: {
  field: ComponentField;
  value: unknown;
  disabled: boolean;
  onCommit: (value: unknown) => Promise<void>;
  choices?: ReadonlyArray<{ value: string; label: string }>;
  choiceError?: string;
  documentSession?: DocumentSession;
  scenePath?: string;
}) {
  const base = JSON.stringify(value ?? null);
  const vector = field.type === 'vec2' || field.type === 'vec3';
  const axes = field.type === 'vec3' ? ['x', 'y', 'z'] : ['x', 'y'];
  const savedVector = value && typeof value === 'object'
    ? value as Record<string, unknown> : {};
  const saved = vector
    ? Object.fromEntries(axes.map(axis => [axis, text(savedVector[axis] ?? 0)]))
    : { value: text(value ?? (field.type === 'number' ? 0 : '')) };
  const [draft, setDraft] = useState<{ base: string; fields: Record<string, string> } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const running = useRef(false);
  const [owner] = useState(() => ({}));
  const element = useRef<HTMLDivElement>(null);
  const focusAfterCommit = useRef<HTMLInputElement | HTMLSelectElement | null>(null);
  const fields = draft?.fields ?? saved;
  const stale = draft !== null && draft.base !== base;
  const locked = disabled || pending;
  useLayoutEffect(() => {
    if (locked) return;
    const focused = focusAfterCommit.current;
    focusAfterCommit.current = null;
    if (focused?.isConnected && !focused.disabled && document.activeElement === document.body)
      focused.focus({ preventScroll: true });
  });
  const message = stale ? '字段已被其他操作修改，请取消草稿后重新编辑。' : error ?? choiceError;
  const reset = () => { documentSession?.setInspectorDraft(owner, null); setDraft(null); setError(null); };
  const edit = (key: string, next: string) => {
    setDraft({ base: draft?.base ?? base, fields: { ...fields, [key]: next } });
    setError(null);
  };
  const submit = async (immediate?: { value: unknown }): Promise<boolean> => {
    if (running.current) return false;
    if (!immediate && !draft) return true;
    if (locked || stale) return false;
    const active = document.activeElement;
    const focused = (active instanceof HTMLInputElement || active instanceof HTMLSelectElement) && element.current?.contains(active)
      ? active : null;
    running.current = true;
    setError(null);
    const commit = async () => {
      try {
        const next = immediate ? immediate.value : vector
          ? { ...savedVector, ...Object.fromEntries(axes.map(axis => [axis, number(fields[axis])])) }
          : field.type === 'number' ? number(fields.value) : fields.value;
        if (JSON.stringify(next) !== JSON.stringify(value)) {
          setPending(true);
          await onCommit(next);
        }
        reset();
        return true;
      } catch (reason) {
        setError(reason instanceof Error ? reason.message : String(reason));
        return false;
      } finally {
        running.current = false;
        focusAfterCommit.current = focused;
        setPending(false);
      }
    };
    const result = commit();
    if (documentSession && scenePath) documentSession.trackInspectorWrite(scenePath, result);
    return result;
  };
  useLayoutEffect(() => {
    if (!documentSession || !scenePath) return;
    documentSession.setInspectorDraft(owner, draft ? {path:scenePath, revision:draft, save:() => submit()} : null);
  });
  useLayoutEffect(() => () => documentSession?.setInspectorDraft(owner,null), [documentSession, owner]);
  const onBlur = (event: FocusEvent<HTMLInputElement>) => {
    const cancel = event.currentTarget.closest('.component-field-editor')?.querySelector('[data-cancel-draft]');
    if (!cancel || event.relatedTarget !== cancel) void submit();
  };
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'Escape') {
      event.preventDefault(); event.stopPropagation(); reset();
    } else if (event.key === 'Enter') {
      event.preventDefault(); event.stopPropagation(); void submit();
    }
  };
  const input = (key: string, label: string, numeric: boolean) => (
    <input
      key={key}
      aria-label={label}
      aria-invalid={!!message}
      inputMode={numeric ? 'decimal' : undefined}
      title="Enter 或保存文档提交，Esc 取消"
      disabled={locked}
      value={fields[key]}
      placeholder={field.type === 'resource' ? '项目资源路径' : ''}
      onChange={event => edit(key, event.target.value)}
      onBlur={onBlur}
      onKeyDown={onKeyDown}
    />
  );
  return (
    <div ref={element} className="component-field-editor" data-component-field={field.name} aria-busy={pending}>
      <label className={`component-field${vector ? ' vector-field' : field.type === 'color' ? ' color-field' : ''}`}>
        <span>{field.name}{field.unit === 'degrees' ? ' (°)' : ''}</span>
        {choices ? <select aria-label={field.name} aria-invalid={!!message} disabled={locked || !!choiceError}
          value={text(value)} onChange={event => { void submit({value:event.target.value}); }}>
          {!choices.some(option=>option.value===text(value)) && <option value={text(value)} disabled>{text(value) || '选择项目资源'}{value ? '（当前不可用）' : ''}</option>}
          {choices.map(option=><option key={option.value} value={option.value}>{option.label}</option>)}
        </select> : field.type === 'boolean' ? (
          <input type="checkbox" aria-label={field.name} checked={Boolean(value)} disabled={locked}
            onChange={event => { void submit({ value: event.target.checked }); }} />
        ) : vector ? <span>{axes.map(axis => input(axis, `${field.name}.${axis}`, true))}</span>
          : field.type === 'color' ? <span>
            <input type="color" aria-label={`${field.name} 颜色`} disabled={locked || !!draft}
              value={typeof value === 'string' && /^#[\da-f]{6}$/iu.test(value) ? value : '#ffffff'}
              onChange={event => { void submit({ value: event.target.value }); }} />
            {input('value', field.name, false)}
          </span> : input('value', field.name, field.type === 'number')}
      </label>
      {message && <div className="component-field-error">
        <span role="alert">{message}</span>
        {(draft || error) && <button data-cancel-draft disabled={locked}
          onPointerDown={event => event.preventDefault()} onClick={reset}>取消草稿</button>}
      </div>}
    </div>
  );
}
