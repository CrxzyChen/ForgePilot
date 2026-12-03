import type { SourceChoice, SourceChoicePrompt } from './source-handoff.ts';

export function SourceHandoffDialog({ prompt, choose }: {
  prompt: SourceChoicePrompt;
  choose: (choice: SourceChoice) => void;
}) {
  return <div className="studio-dialog-backdrop">
    <dialog open className="studio-text-dialog" aria-modal="true" aria-labelledby="source-handoff-title"
      onKeyDown={event => {
        if (event.key === 'Escape') { event.preventDefault(); choose('cancel'); }
        if (event.key === 'Tab') {
          const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'));
          const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
          if (event.shiftKey && index <= 0) { event.preventDefault(); buttons.at(-1)?.focus(); }
          else if (!event.shiftKey && index === buttons.length - 1) { event.preventDefault(); buttons[0]?.focus(); }
        }
      }}>
      <form onSubmit={event => { event.preventDefault(); choose('save'); }}>
        <header><strong id="source-handoff-title">{prompt.action}前确认制作来源</strong></header>
        <label><span>{prompt.dirty} 个文档有未保存修改{prompt.pending ? '，另有保存或校验尚未完成' : ''}。</span>
          <span>保存后继续会等待当前校验与保存完成。使用已保存版本会保留草稿，运行磁盘上的内容。</span></label>
        <footer>
          <button type="button" autoFocus onClick={() => choose('cancel')}>取消</button>
          <button type="button" onClick={() => choose('saved')}>使用已保存版本</button>
          <button type="submit">保存后继续</button>
        </footer>
      </form>
    </dialog>
  </div>;
}
