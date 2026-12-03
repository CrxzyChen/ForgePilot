import { createElement, lazy, Suspense, type ComponentProps } from 'react';
const Panel = lazy(() =>
  import('./CopilotPanel.tsx').then((module) => ({
    default: module.CopilotPanel,
  })),
);
export function CopilotPanel(
  props: ComponentProps<typeof import('./CopilotPanel.tsx').CopilotPanel>,
) {
  return createElement(
    Suspense,
    { fallback: null },
    createElement(Panel, props),
  );
}
