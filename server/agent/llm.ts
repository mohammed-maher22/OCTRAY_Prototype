import { OpenRouter } from '@openrouter/sdk';
import { DENY_DATA_COLLECTION, MODELS, type Role } from './config.ts';

let client: OpenRouter | null = null;

export const hasApiKey = () => Boolean(process.env.OPENROUTER_API_KEY?.trim());

function getClient(): OpenRouter {
  const apiKey = process.env.OPENROUTER_API_KEY?.trim();
  if (!apiKey) throw new Error('OPENROUTER_API_KEY is missing. Add it in Settings > Secrets.');
  client ??= new OpenRouter({ apiKey });
  return client;
}

export interface ChatOptions {
  maxTokens?: number;
  temperature?: number;
  timeoutMs?: number;
}
export interface ChatReply { text: string; model: string; ms: number }

const RETRYABLE = new Set([404, 408, 429, 500, 502, 503, 504]);

/** One request to the role's model; on a temporary failure it tries the fallbacks in order. */
export async function chat(
  role: Role,
  messages: { role: 'system' | 'user' | 'assistant'; content: string }[],
  options: ChatOptions = {},
): Promise<ChatReply> {
  const { primary, fallbacks } = MODELS[role];
  let lastError: unknown;
  for (const model of [primary, ...fallbacks]) {
    const started = Date.now();
    try {
      const result = await getClient().chat.send({
        chatRequest: {
          model,
          messages,
          stream: false,
          maxTokens: options.maxTokens ?? 400,
          temperature: options.temperature ?? 0,
          ...(DENY_DATA_COLLECTION ? { provider: { dataCollection: 'deny' as const } } : {}),
        },
      }, { timeoutMs: options.timeoutMs ?? 60_000 });
      const content = result.choices[0]?.message.content;
      const text = typeof content === 'string' ? content : '';
      return { text: text.trim(), model, ms: Date.now() - started };
    } catch (error) {
      lastError = error;
      const status = (error as { statusCode?: number }).statusCode;
      if (status === undefined || !RETRYABLE.has(status)) throw error;
    }
  }
  throw lastError;
}