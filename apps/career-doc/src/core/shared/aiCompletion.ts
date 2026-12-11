import {
  formatHeaderProviderLabel,
  loadAiProviderConfig,
} from '../../services/aiProviderConfig';
import {
  DEFAULT_AI_BUDGET_CONFIG,
  type AiDiagnosticsStats,
  type AiUsageBudgetConfig,
} from '../types';

export interface AiCompletionResult {
  text: string;
  providerLabel: string;
  latencyMs: number;
}

export interface AiCompletionOptions {
  signal?: AbortSignal;
  roleLabel?: string;
  bypassBudget?: boolean;
}

export interface ConfiguredAiStatus {
  provider: string;
  model: string;
  label: string;
  configured: boolean;
}

let budgetConfig: AiUsageBudgetConfig = { ...DEFAULT_AI_BUDGET_CONFIG };
let callsAttempted = 0;
let callsSucceeded = 0;
let callsFallback = 0;
let callsTimedOut = 0;
let callsCancelled = 0;
let callsBudgetBlocked = 0;
let lastCallAt: string | null = null;
let lastLatencyMs: number | null = null;
let lastError: string | null = null;
let lastProbe: AiDiagnosticsStats['lastProbe'] = null;

export function getAiBudgetConfig(): AiUsageBudgetConfig {
  return { ...budgetConfig };
}

export function setAiBudgetConfig(next: Partial<AiUsageBudgetConfig>): AiUsageBudgetConfig {
  const maxCalls =
    typeof next.maxCallsPerSession === 'number' && Number.isFinite(next.maxCallsPerSession)
      ? Math.max(1, Math.min(50, Math.round(next.maxCallsPerSession)))
      : budgetConfig.maxCallsPerSession;
  const timeoutMs =
    typeof next.timeoutMs === 'number' && Number.isFinite(next.timeoutMs)
      ? Math.max(1000, Math.min(30000, Math.round(next.timeoutMs)))
      : budgetConfig.timeoutMs;
  budgetConfig = { maxCallsPerSession: maxCalls, timeoutMs };
  return { ...budgetConfig };
}

export function resetAiSessionUsage(): void {
  callsAttempted = 0;
  callsSucceeded = 0;
  callsFallback = 0;
  callsTimedOut = 0;
  callsCancelled = 0;
  callsBudgetBlocked = 0;
  lastCallAt = null;
  lastLatencyMs = null;
  lastError = null;
  lastProbe = null;
}

export function getConfiguredAiStatus(): ConfiguredAiStatus {
  const cfg = loadAiProviderConfig();
  const formatted = formatHeaderProviderLabel(cfg);
  const configured =
    (cfg.provider === 'ollama' && Boolean(cfg.ollamaBaseUrl?.trim())) ||
    ((cfg.provider === 'openai' || cfg.provider === 'openrouter' || cfg.provider === 'custom') &&
      Boolean(cfg.ollamaBaseUrl?.trim()) &&
      Boolean(cfg.ollamaApiKey?.trim()));
  return {
    provider: cfg.provider,
    model: cfg.ollamaModel || 'unconfigured',
    label: formatted.fullLabel,
    configured,
  };
}

export function getAiDiagnosticsStats(): AiDiagnosticsStats {
  const status = getConfiguredAiStatus();
  return {
    ...status,
    maxCallsPerSession: budgetConfig.maxCallsPerSession,
    timeoutMs: budgetConfig.timeoutMs,
    callsAttempted,
    callsSucceeded,
    callsFallback,
    callsTimedOut,
    callsCancelled,
    callsBudgetBlocked,
    remainingCalls: Math.max(0, budgetConfig.maxCallsPerSession - callsAttempted),
    lastCallAt,
    lastLatencyMs,
    lastError,
    lastProbe: lastProbe ? { ...lastProbe } : null,
  };
}

/**
 * Shared non-throwing AI chat completion helper reusing Career Engine's single
 * configured provider settings. Enforces session call budgets, timeout bounds,
 * external AbortSignal cancellation, real latency/error tracking, and clean
 * `null` return for deterministic local fallback.
 */
export async function tryConfiguredAiCompletion(
  systemPrompt: string,
  userPrompt: string,
  timeoutMs?: number,
  options?: AiCompletionOptions
): Promise<AiCompletionResult | null> {
  if (typeof window === 'undefined' || typeof fetch !== 'function') {
    return null;
  }
  const status = getConfiguredAiStatus();
  if (!status.configured) {
    return null;
  }

  if (options?.signal?.aborted) {
    callsCancelled += 1;
    lastCallAt = new Date().toISOString();
    lastError = `${options.roleLabel ? `${options.roleLabel}: ` : ''}Cancelled before request started.`;
    return null;
  }

  if (!options?.bypassBudget && callsAttempted >= budgetConfig.maxCallsPerSession) {
    callsBudgetBlocked += 1;
    callsFallback += 1;
    lastCallAt = new Date().toISOString();
    lastError = `Session AI budget reached (${budgetConfig.maxCallsPerSession}/${budgetConfig.maxCallsPerSession} calls). Using deterministic local fallback.`;
    return null;
  }

  const effectiveTimeout = Math.max(
    100,
    Math.min(30000, typeof timeoutMs === 'number' && Number.isFinite(timeoutMs) ? timeoutMs : budgetConfig.timeoutMs)
  );
  const cfg = loadAiProviderConfig();
  const label = formatHeaderProviderLabel(cfg).fullLabel;
  const controller = new AbortController();
  let timedOut = false;
  let externallyAborted = false;

  const onExternalAbort = () => {
    externallyAborted = true;
    controller.abort();
  };
  if (options?.signal) {
    options.signal.addEventListener('abort', onExternalAbort, { once: true });
  }

  const timer = window.setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, effectiveTimeout);

  const startedMs = Date.now();
  if (!options?.bypassBudget) {
    callsAttempted += 1;
  }
  lastCallAt = new Date(startedMs).toISOString();

  try {
    let text: string | undefined;

    if (cfg.provider === 'ollama' && cfg.ollamaBaseUrl) {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (cfg.ollamaApiKey.trim()) {
        headers.Authorization = `Bearer ${cfg.ollamaApiKey.trim()}`;
      }
      const res = await fetch(`${cfg.ollamaBaseUrl}/api/chat`, {
        method: 'POST',
        headers,
        signal: controller.signal,
        body: JSON.stringify({
          model: cfg.ollamaModel || 'gpt-oss:20b',
          stream: false,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt },
          ],
        }),
      });
      const latencyMs = Math.max(1, Date.now() - startedMs);
      lastLatencyMs = latencyMs;
      if (!res.ok) {
        callsFallback += 1;
        lastError = `HTTP ${res.status} from ${cfg.provider} endpoint.`;
        return null;
      }
      const data = (await res.json()) as { message?: { content?: string } };
      text = data.message?.content?.trim();
      if (text) {
        callsSucceeded += 1;
        lastError = null;
        return { text, providerLabel: label, latencyMs };
      }
      callsFallback += 1;
      lastError = `Empty completion returned by ${cfg.provider}.`;
      return null;
    }

    if (
      (cfg.provider === 'openai' || cfg.provider === 'openrouter' || cfg.provider === 'custom') &&
      cfg.ollamaBaseUrl &&
      cfg.ollamaApiKey.trim()
    ) {
      const endpoint = cfg.ollamaBaseUrl.endsWith('/chat/completions')
        ? cfg.ollamaBaseUrl
        : `${cfg.ollamaBaseUrl}/chat/completions`;
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${cfg.ollamaApiKey.trim()}`,
        },
        signal: controller.signal,
        body: JSON.stringify({
          model: cfg.ollamaModel,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt },
          ],
        }),
      });
      const latencyMs = Math.max(1, Date.now() - startedMs);
      lastLatencyMs = latencyMs;
      if (!res.ok) {
        callsFallback += 1;
        lastError = `HTTP ${res.status} from ${cfg.provider} endpoint.`;
        return null;
      }
      const data = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      text = data.choices?.[0]?.message?.content?.trim();
      if (text) {
        callsSucceeded += 1;
        lastError = null;
        return { text, providerLabel: label, latencyMs };
      }
      callsFallback += 1;
      lastError = `Empty completion returned by ${cfg.provider}.`;
      return null;
    }

    return null;
  } catch (err) {
    lastLatencyMs = Math.max(1, Date.now() - startedMs);
    if (externallyAborted || options?.signal?.aborted) {
      callsCancelled += 1;
      lastError = `${options?.roleLabel ? `${options.roleLabel}: ` : ''}Request cancelled by user.`;
    } else if (timedOut) {
      callsTimedOut += 1;
      callsFallback += 1;
      lastError = `Timed out after ${effectiveTimeout}ms (${options?.roleLabel || cfg.provider}).`;
    } else {
      callsFallback += 1;
      lastError = err instanceof Error ? err.message.slice(0, 220) : 'AI provider request failed.';
    }
    return null;
  } finally {
    window.clearTimeout(timer);
    if (options?.signal) {
      options.signal.removeEventListener('abort', onExternalAbort);
    }
  }
}

/**
 * Explicit user-initiated connectivity probe for Diagnostics (P4-05).
 * Never invoked automatically during boot or background inspections.
 */
export async function probeConfiguredAiConnection(
  timeoutMs = 5000
): Promise<NonNullable<AiDiagnosticsStats['lastProbe']>> {
  const checkedAt = new Date().toISOString();
  const status = getConfiguredAiStatus();
  if (!status.configured) {
    lastProbe = {
      checkedAt,
      ok: false,
      latencyMs: 0,
      detail: 'No AI provider URL/credentials configured. Local deterministic fallback is active.',
    };
    return { ...lastProbe };
  }
  const started = Date.now();
  const res = await tryConfiguredAiCompletion(
    'Reply strictly with OK.',
    'Connection check',
    timeoutMs,
    { roleLabel: 'diagnostics-probe', bypassBudget: true }
  );
  const latencyMs = res?.latencyMs ?? Math.max(1, Date.now() - started);
  lastProbe = res
    ? {
        checkedAt,
        ok: true,
        latencyMs,
        detail: `Connected to ${res.providerLabel} (${latencyMs}ms).`,
      }
    : {
        checkedAt,
        ok: false,
        latencyMs,
        detail: lastError || `No valid response from ${status.label}.`,
      };
  return { ...lastProbe };
}
