import { createElement, lazy, Suspense, type ComponentProps } from 'react';
const Panel = lazy(() =>
  import('./AssetJobsPanel.tsx').then((module) => ({
    default: module.AssetJobsPanel,
  })),
);
export function AssetJobsPanel(
  props: ComponentProps<typeof import('./AssetJobsPanel.tsx').AssetJobsPanel>,
) {
  return createElement(
    Suspense,
    { fallback: null },
    createElement(Panel, props),
  );
}
