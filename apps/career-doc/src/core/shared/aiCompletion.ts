import {
  formatHeaderProviderLabel,
  loadAiProviderConfig,
} from '../../services/aiProviderConfig';

export interface AiCompletionResult {
  text: string;
  providerLabel: string;
}

export interface ConfiguredAiStatus {
  provider: string;
  model: string;
  label: string;
  configured: boolean;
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

/**
 * Shared non-throwing AI chat completion helper that respects Career Engine's
 * configured provider settings and falls back cleanly (`null`) on timeout,
 * unconfigured provider, or non-OK response.
 */
export async function tryConfiguredAiCompletion(
  systemPrompt: string,
  userPrompt: string,
  timeoutMs = 7000
): Promise<AiCompletionResult | null> {
  if (typeof window === 'undefined' || typeof fetch !== 'function') {
    return null;
  }
  const cfg = loadAiProviderConfig();
  const label = formatHeaderProviderLabel(cfg).fullLabel;
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);

  try {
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
      if (!res.ok) return null;
      const data = (await res.json()) as { message?: { content?: string } };
      const text = data.message?.content?.trim();
      return text ? { text, providerLabel: label } : null;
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
      if (!res.ok) return null;
      const data = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const text = data.choices?.[0]?.message?.content?.trim();
      return text ? { text, providerLabel: label } : null;
    }

    return null;
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}
