import { CareerEngineCoreRuntime } from './core/lifecycle';
import type { ShellStorageBridge } from './shared/mainUiStorage';
import type { CoreSnapshot } from './types';

declare global {
  interface Window {
    __ceCore?: CareerEngineCoreRuntime;
  }
}

let fallbackInstance: CareerEngineCoreRuntime | null = null;

export function getCareerEngineCore(): CareerEngineCoreRuntime {
  if (typeof window !== 'undefined') {
    if (!window.__ceCore) {
      window.__ceCore = new CareerEngineCoreRuntime();
    }
    return window.__ceCore;
  }
  if (!fallbackInstance) {
    fallbackInstance = new CareerEngineCoreRuntime();
  }
  return fallbackInstance;
}

export function bootCareerEngineCore(bridge?: ShellStorageBridge): CoreSnapshot {
  const core = getCareerEngineCore();
  return core.boot(bridge);
}

export type { CareerEngineCoreRuntime };
