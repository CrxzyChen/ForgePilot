import { useEffect, useMemo, useState } from 'react';

/** Complete hash-verified text, bounded display pages; never a truncated diff. */
export function PagedChangeText({ before, after, onReady }: { before: string; after: string; onReady: (value: boolean) => void }) {
  const pages = useMemo(() => {
    const result: { side: string; text: string; offset: number; total: number }[] = [];
    for (const [side, text] of [['变更前', before], ['变更后', after]]) {
      for (let offset = 0; offset < text!.length;) {
        let end = Math.min(text!.length, offset + 256 * 1024);
        if (end < text!.length && /[\uDC00-\uDFFF]/u.test(text![end]!)) end--;
        result.push({ side: side!, text: text!.slice(offset, end), offset, total: text!.length }); offset = end;
      }
    }
    return result;
  }, [before, after]);
  const [{ index, seen }, setPosition] = useState(() => ({ index: 0, seen: new Set([0]) }));
  const move = (next: number) => setPosition(previous => ({ index: next, seen: new Set([...previous.seen, next]) }));
  useEffect(() => { onReady(seen.size === pages.length); }, [seen, pages.length, onReady]);
  const page = pages[index];
  return <section className="paged-change-text" aria-label="完整文本分页审阅">
    <header><span>{page?.side} · {index + 1} / {pages.length} 页 · 已显示 {seen.size} 页</span>
      <button disabled={index === 0} onClick={() => move(index - 1)}>上一页</button>
      <button disabled={index + 1 >= pages.length} onClick={() => move(index + 1)}>下一页</button></header>
    <p>完整内容已校验。逐页显示全部内容后才能确认此文件。位置 {page?.offset ?? 0} / {page?.total ?? 0}</p>
    <textarea key={index} aria-label="当前页完整内容" readOnly value={page?.text ?? ''} />
  </section>;
}
