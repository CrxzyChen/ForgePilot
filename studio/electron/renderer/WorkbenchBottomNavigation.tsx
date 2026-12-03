import { memo, type Dispatch, type SetStateAction } from 'react';
import { X } from 'lucide-react';
import type { StudioWorkspaceState } from '../../workspace/workspace-types.ts';

type BottomPanel = StudioWorkspaceState['bottomPanel'];
const bottomItems: Array<{ id: BottomPanel; label: string }> = [
  { id: 'console', label: '控制台' },
  { id: 'problems', label: '问题' },
  { id: 'tests', label: '测试' },
  { id: 'debug', label: '调试' },
  { id: 'tasks', label: '任务输出' },
  { id: 'profiler', label: '性能' },
  { id: 'event-timeline', label: '事件时间线' },
];


/** Live Tick updates do not change navigation or its native click handlers. */
export const WorkbenchBottomNavigation = memo(function WorkbenchBottomNavigation({
  selected: bottomPanel, problems, onSelect: setBottomPanel, onHeight: setBottomHeight,
}: {
  selected: BottomPanel;
  problems: number;
  onSelect: (panel: BottomPanel) => void;
  onHeight: Dispatch<SetStateAction<number>>;
}) {
  return (
<nav aria-label="底部工具">
            {bottomItems.map((item) => (
              <button
                key={item.id}
                className={bottomPanel === item.id ? 'active' : ''}
                aria-pressed={bottomPanel === item.id}
                onClick={() => {
                  setBottomPanel(item.id);
                  setBottomHeight((current) => Math.max(110, current));
                }}
              >
                {item.label}
                {item.id === 'problems' && (
                  <span>
                    {problems}
                  </span>
                )}
              </button>
            ))}
            <button
              className="bottom-close"
              aria-label="折叠底部工具"
              title="折叠底部工具"
              onClick={() => setBottomHeight(32)}
            >
              <X />
            </button>
          </nav>
  );
});
