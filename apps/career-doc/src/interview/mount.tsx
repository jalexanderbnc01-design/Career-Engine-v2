import React from 'react';
import { createRoot, Root } from 'react-dom/client';
import {
  InterviewControllerApi,
  InterviewWorkspaceApp,
} from './InterviewWorkspaceApp';
import {
  CareerEngineInterviewBridge,
  MountedInterviewHandle,
} from './types';
import cssText from './interview.css?inline';
import { hoistCssAtProperties } from '../core/shared/shadowDom';

const HOST_PROPERTY_STYLE_ID = 'ce-interview-tw-properties';

export function mountInterviewWorkspace(
  hostElement: HTMLElement,
  initialBridge: CareerEngineInterviewBridge
): MountedInterviewHandle {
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

  const bridgeRef: React.MutableRefObject<CareerEngineInterviewBridge> = {
    current: initialBridge,
  };
  const controllerRef: React.MutableRefObject<InterviewControllerApi | null> = {
    current: null,
  };

  let root: Root | null = createRoot(mountNode);
  root.render(
    React.createElement(InterviewWorkspaceApp, {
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
        title: 'Interview Workspace',
        markdown: '',
        json: '{}',
        company: initialBridge.getTargetSettings().companyName,
        position: initialBridge.getTargetSettings().jobTitle,
        employerSafe: mode !== 'internal-backup',
      };
    },
    openJobSession: (job) => {
      controllerRef.current?.openJobSession(job);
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
    __ceInterviewWorkspace?: {
      mount: typeof mountInterviewWorkspace;
    };
  }
}

if (typeof window !== 'undefined') {
  window.__ceInterviewWorkspace = {
    mount: mountInterviewWorkspace,
  };
}

export default mountInterviewWorkspace;
