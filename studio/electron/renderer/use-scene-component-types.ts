import { useEffect, useMemo, useState } from 'react';
import type { ComponentDescriptor } from '../../capabilities/capability-registry.ts';
import type { WorkspaceSnapshot } from '../../workspace/workspace-types.ts';

export function useSceneComponentTypes(workspace: WorkspaceSnapshot, scene: string | undefined, onError: (message: string) => void) {
  const {root, entryScene, capabilities, files} = workspace;
  const entryTypes = useMemo(() => (capabilities ?? []).flatMap(capability =>
    (capability.components ?? []) as ComponentDescriptor[]), [capabilities]);
  const scoped = scene && (scene !== entryScene || files.some(f => f.path === 'scripts/scenes.json')) ? scene : undefined;
  const [loaded, setLoaded] = useState<{root: string; scene: string; types: ComponentDescriptor[]}>();
  useEffect(() => {
    if (!scoped) return;
    let active = true;
    void window.aiGameStudio.workspace.execute('component.types', {scene: scoped}, root).then(result => {
      if (!active) return;
      if (!result.ok) throw Error(result.error.message);
      setLoaded({root, scene: scoped, types: result.value.data as ComponentDescriptor[]});
    }).catch(error => {
      if (!active) return;
      setLoaded(undefined);
      onError(String(error));
    });
    return () => { active = false; };
  }, [root, scoped, capabilities, onError]);
  if (!scoped) return entryTypes;
  // A metadata refresh for this same scene must preserve mounted field drafts.
  // The mutation independently checks the current declaration on disk.
  return loaded?.root === root && loaded.scene === scoped ? loaded.types : [];
}
