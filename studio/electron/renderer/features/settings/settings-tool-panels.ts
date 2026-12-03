import { createElement, type ComponentProps, type ReactNode } from 'react';
import { SettingsPanel } from './panel-entry.ts';

type SettingsPanelProps = ComponentProps<typeof SettingsPanel>;

/** Local tool documents owned by this slice; the shell only opens and mounts them. */
export type SettingsToolPanel = {
  id: string;
  label: string;
  documentPath: `studio://${string}`;
  documentTitle: string;
  isSelected: (activeDocument: string | null) => boolean;
  activate: () => void;
  render: () => ReactNode;
};

export function createSettingsToolPanels(
  props: SettingsPanelProps,
): SettingsToolPanel[] {
  const scopes = [
    ['studio', 'Studio 设置'],
    ['project', '项目设置'],
    ['agent', 'Agent 设置'],
    ['ai-tools', 'AI 工具'],
  ] as const;
  return scopes.map(([scope, label]) => ({
    id: scope,
    label,
    documentPath: 'studio://settings',
    documentTitle: '设置',
    isSelected: (activeDocument) =>
      activeDocument === 'studio://settings' &&
      props.session.getSnapshot().settingsScope === scope,
    activate: () => props.session.setScope(scope),
    render: () => createElement(SettingsPanel, props),
  }));
}
