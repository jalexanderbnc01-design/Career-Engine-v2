import React from 'react';
import { createRoot, Root } from 'react-dom/client';
import { CareerPlanApp, CareerPlanControllerApi } from './CareerPlanApp';
import cssText from './career-plan.css?inline';
import type { CareerEngineCareerPlanBridge, MountedCareerPlanHandle } from './types';
import { hoistCssAtProperties } from '../core/shared/shadowDom';

const HOST_PROPERTY_STYLE_ID = 'ce-career-plan-tw-properties';

export function mountCareerPlanWorkspace(
  hostElement: HTMLElement,
  initialBridge: CareerEngineCareerPlanBridge
): MountedCareerPlanHandle {
  hoistCssAtProperties(cssText, HOST_PROPERTY_STYLE_ID);

  const shadowRoot =
    hostElement.shadowRoot || hostElement.attachShadow({ mode: 'open' });
  shadowRoot.replaceChildren();

  const styleEl = document.createElement('style');
  styleEl.textContent = cssText;
  shadowRoot.appendChild(styleEl);

  const mountNode = document.createElement('div');
  mountNode.style.width = '100%';
  mountNode.style.height = '100%';
  shadowRoot.appendChild(mountNode);

  const bridgeRef: React.MutableRefObject<CareerEngineCareerPlanBridge> = {
    current: initialBridge,
  };
  const controllerRef: React.MutableRefObject<CareerPlanControllerApi | null> = {
    current: null,
  };

  let root: Root | null = createRoot(mountNode);
  root.render(
    React.createElement(CareerPlanApp, {
      bridgeRef,
      controllerRef,
    })
  );

  return {
    updateBridge: (nextBridge) => {
      bridgeRef.current = nextBridge;
    },
    notifyTargetSettings: (payload) => {
      controllerRef.current?.notifyTargetSettings(payload);
    },
    runAction: (actionId) => {
      controllerRef.current?.runAction(actionId);
    },
    getExportSnapshot: (mode) => {
      if (controllerRef.current) {
        return controllerRef.current.getExportSnapshot(mode);
      }
      return {
        title: 'Career Plan',
        markdown: '',
        json: '{}',
        activeRoute: '',
        currentStage: '',
        employerSafe: mode !== 'internal-backup',
      };
    },
    openRoute: (routeId, tab) => {
      controllerRef.current?.openRoute(routeId, tab);
    },
    assignJob: (payload) => {
      controllerRef.current?.assignJob(payload);
    },
    refreshExternalContext: () => {
      controllerRef.current?.refreshExternalContext();
    },
    setActiveVisible: (visible) => {
      controllerRef.current?.setActiveVisible(visible);
    },
    unmount: () => {
      root?.unmount();
      root = null;
      shadowRoot.replaceChildren();
    },
  };
}

declare global {
  interface Window {
    __ceCareerPlanWorkspace?: {
      mount: typeof mountCareerPlanWorkspace;
    };
  }
}

if (typeof window !== 'undefined') {
  window.__ceCareerPlanWorkspace = {
    mount: mountCareerPlanWorkspace,
  };
}

export default mountCareerPlanWorkspace;
