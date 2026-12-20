import { useWorkspaceStore } from '../store/workspaceStore';

/** Global variables plus the environment selected in the workspace UI. */
export function activeWorkspaceEnvVars(): Record<string, string> {
  const envs = useWorkspaceStore.getState().environments;
  const globalVars = envs.find((e) => e.isGlobal)?.variables || {};
  const selected = envs.find((e) => !e.isGlobal && e.selected)?.variables || {};
  return { ...globalVars, ...selected };
}
