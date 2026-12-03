import { createElement, lazy, Suspense, type ComponentProps } from 'react';
const Panel = lazy(() =>
  import('./SettingsPanel.tsx').then((module) => ({
    default: module.SettingsPanel,
  })),
);
export function SettingsPanel(
  props: ComponentProps<typeof import('./SettingsPanel.tsx').SettingsPanel>,
) {
  return createElement(
    Suspense,
    { fallback: null },
    createElement(Panel, props),
  );
}
