import { useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties, KeyboardEvent, ReactNode } from 'react';
import { flushSync } from 'react-dom';

export function VirtualAssetList<T>({
  items,
  showOrigin,
  rowKey,
  children,
}: {
  items: T[];
  showOrigin: boolean;
  rowKey: (item: T) => string;
  children: (
    item: T,
    navigate: (event: KeyboardEvent<HTMLButtonElement>) => void,
  ) => ReactNode;
}) {
  const list = useRef<HTMLUListElement>(null);
  const [scroll, setScroll] = useState<{ items: T[]; top: number } | null>(
    null,
  );
  const top = scroll?.items === items ? scroll.top : 0;
  const setTop = (y: number) => setScroll(y ? { items, top: y } : null);
  const [viewport, setViewport] = useState({ height: 0, row: 1 });
  useLayoutEffect(() => {
    const node = list.current!;
    const measure = () => {
      const height = node.clientHeight;
      const row = parseFloat(
        getComputedStyle(node).getPropertyValue('--asset-row-height'),
      );
      setViewport((old) =>
        old.height === height && old.row === row ? old : { height, row },
      );
    };
    measure();
    const resize = new ResizeObserver(measure);
    resize.observe(node);
    return () => resize.disconnect();
  }, [showOrigin]);
  useLayoutEffect(() => {
    list.current!.scrollTop = 0;
  }, [items, showOrigin]);

  const first = Math.min(
    items.length,
    Math.max(0, Math.floor(top / viewport.row) - 1),
  );
  const end = Math.min(
    items.length,
    Math.ceil((top + viewport.height) / viewport.row) + 1,
  );
  function navigate(event: KeyboardEvent<HTMLButtonElement>) {
    const target = (event.target as HTMLElement).closest('li[data-index]');
    if (!target || event.ctrlKey || event.altKey || event.metaKey) return;
    const current = Number(target.getAttribute('data-index'));
    const page = Math.max(1, Math.floor(viewport.height / viewport.row));
    const offsets: Record<string, number> = {
      ArrowDown: 1,
      ArrowUp: -1,
      PageDown: page,
      PageUp: -page,
      Home: -current,
      End: items.length - 1 - current,
      Tab: event.shiftKey ? -1 : 1,
    };
    if (!Object.hasOwn(offsets, event.key)) return;
    const next = Math.max(
      0,
      Math.min(items.length - 1, current + offsets[event.key]),
    );
    if (next === current && event.key === 'Tab') return;
    event.preventDefault();
    const node = event.currentTarget.closest<HTMLUListElement>('ul')!;
    const y = next * viewport.row;
    node.scrollTop = Math.max(
      y + viewport.row - node.clientHeight,
      Math.min(node.scrollTop, y),
    );
    flushSync(() => setTop(node.scrollTop));
    node
      .querySelector<HTMLButtonElement>(`li[data-index="${next}"] button`)
      ?.focus({ preventScroll: true });
  }
  return (
    <ul
      ref={list}
      className="shared-asset-list"
      data-origin={showOrigin}
      style={
        {
          '--asset-before': first * viewport.row + 'px',
          '--asset-after': (items.length - end) * viewport.row + 'px',
        } as CSSProperties
      }
      onScroll={(event) => setTop(event.currentTarget.scrollTop)}
    >
      {items.slice(first, end).map((item, offset) => (
        <li
          key={rowKey(item)}
          data-index={first + offset}
          aria-posinset={first + offset + 1}
          aria-setsize={items.length}
        >
          {children(item, navigate)}
        </li>
      ))}
    </ul>
  );
}
