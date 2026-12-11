import React from 'react';
import { createRoot, Root } from 'react-dom/client';
import { bootCareerEngineCore, getCareerEngineCore } from '../core/runtime';
import { hoistCssAtProperties } from '../core/shared/shadowDom';
import type { CareerEngineStewardBridge, MountedStewardHandle } from '../core/types';
import { DataStewardApp, StewardControllerApi } from './DataStewardApp';
import cssText from './steward.css?inline';

const HOST_PROPERTY_STYLE_ID = 'ce-steward-tw-properties';

export { bootCareerEngineCore, getCareerEngineCore };

export function mountDataStewardWorkspace(
  hostElement: HTMLElement,
  initialBridge: CareerEngineStewardBridge = {}
): MountedStewardHandle {
  hoistCssAtProperties(cssText, HOST_PROPERTY_STYLE_ID);

  const shadowRoot =
    hostElement.shadowRoot || hostElement.attachShadow({ mode: 'open' });
  shadowRoot.replaceChildren();

  const styleEl = document.createElement('style');
  styleEl.textContent = cssText;
  shadowRoot.appendChild(styleEl);

  const mountNode = document.createElement('div');
  mountNode.className = 'w-full h-full';
  shadowRoot.appendChild(mountNode);

  const bridgeRef: React.MutableRefObject<CareerEngineStewardBridge> = {
    current: initialBridge,
  };
  const controllerRef: React.MutableRefObject<StewardControllerApi | null> = {
    current: null,
  };
  const pendingOpenRef: React.MutableRefObject<{
    view: Parameters<MountedStewardHandle['openView']>[0];
    itemId?: string;
  } | null> = {
    current: null,
  };

  let root: Root | null = createRoot(mountNode);
  root.render(
    React.createElement(DataStewardApp, {
      bridgeRef,
      controllerRef,
      pendingOpenRef,
    })
  );

  return {
    updateBridge: (nextBridge) => {
      bridgeRef.current = nextBridge;
      getCareerEngineCore().setBridge(nextBridge);
    },
    openView: (view, itemId) => {
      if (controllerRef.current) {
        controllerRef.current.openView(view, itemId);
      } else {
        pendingOpenRef.current = { view, itemId };
      }
    },
    runInspection: (trigger) => {
      if (controllerRef.current) {
        controllerRef.current.runInspection(trigger);
      } else {
        getCareerEngineCore().runInspection(trigger || 'External scan');
      }
    },
    getExportSnapshot: (kind) => {
      if (controllerRef.current) {
        return controllerRef.current.getExportSnapshot(kind);
      }
      const core = getCareerEngineCore();
      const s = core.getSnapshot();
      return {
        title: 'Data Steward Operations Summary',
        markdown: core.buildOperationsMarkdownReport(),
        json: '{}',
        pendingApprovals: s.counts.pendingApprovals,
        openFindings: s.counts.openFindings,
      };
    },
    setActiveVisible: (visible) => {
      controllerRef.current?.setActiveVisible(visible);
    },
    unmount: () => {
      root?.unmount();
      root = null;
      pendingOpenRef.current = null;
      shadowRoot.replaceChildren();
    },
  };
}

declare global {
  interface Window {
    __ceDataStewardWorkspace?: {
      mount: typeof mountDataStewardWorkspace;
      bootCore: typeof bootCareerEngineCore;
      getCore: typeof getCareerEngineCore;
    };
  }
}

if (typeof window !== 'undefined') {
  window.__ceDataStewardWorkspace = {
    mount: mountDataStewardWorkspace,
    bootCore: bootCareerEngineCore,
    getCore: getCareerEngineCore,
  };
}

export default mountDataStewardWorkspace;
