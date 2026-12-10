import { OpenRouter } from '@openrouter/sdk';
import { DENY_DATA_COLLECTION, MODELS, REASONING_EFFORT, type Role } from './config.ts';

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


// ---- generic client used by the analysis pipeline -----------------------------------

import type { ChatRequest } from '@openrouter/sdk/models';

export type Part = { type: 'text'; text: string } | { type: 'image_url'; imageUrl: { url: string } };
export interface ToolCall { id: string; name: string; arguments: string }
export type Msg =
  | { role: 'system' | 'user'; content: string | Part[] }
  | { role: 'assistant'; content: string | null; toolCalls?: { id: string; type: 'function'; function: { name: string; arguments: string } }[] }
  | { role: 'tool'; toolCallId: string; content: string };
export interface ToolDef { name: string; description: string; parameters: Record<string, unknown> }

export interface LlmRequest {
  role: Role;
  messages: Msg[];
  tools?: ToolDef[];
  /** 'auto', or the name of a tool the model must call. */
  toolChoice?: 'auto' | string;
  maxTokens?: number;
  timeoutMs?: number;
  signal?: AbortSignal;
}
export interface LlmReply {
  text: string;
  toolCalls: ToolCall[];
  model: string;
  ms: number;
  /** Why the model stopped: "stop", "tool_calls", or "length" when it ran out of tokens. */
  finishReason?: string;
  completionTokens?: number;
  reasoningTokens?: number;
}
export interface LlmClient { complete(request: LlmRequest): Promise<LlmReply> }

export const openRouterClient: LlmClient = {
  async complete(request) {
    const { primary, fallbacks } = MODELS[request.role];
    let lastError: unknown;
    for (const model of [primary, ...fallbacks]) {
      const started = Date.now();
      try {
        const chatRequest = {
          model,
          messages: request.messages,
          stream: false,
          maxTokens: request.maxTokens ?? 4000,
          // Reasoning models spend their token budget on thinking first. Keep it short so the answer fits.
          reasoning: { effort: REASONING_EFFORT },
          ...(request.tools ? {
            tools: request.tools.map((t) => ({ type: 'function' as const, function: t })),
            toolChoice: request.toolChoice && request.toolChoice !== 'auto'
              ? { type: 'function' as const, function: { name: request.toolChoice } }
              : ('auto' as const),
          } : {}),
          ...(DENY_DATA_COLLECTION ? { provider: { dataCollection: 'deny' as const } } : {}),
        } as unknown as ChatRequest & { stream: false };
        const result = await getClient().chat.send(
          { chatRequest },
          { timeoutMs: request.timeoutMs ?? 120_000, ...(request.signal ? { fetchOptions: { signal: request.signal } } : {}) },
        );
        const choice = result.choices[0];
        const message = choice?.message;
        const content = message?.content;
        return {
          finishReason: choice?.finishReason ?? undefined,
          completionTokens: result.usage?.completionTokens,
          reasoningTokens: result.usage?.completionTokensDetails?.reasoningTokens ?? undefined,
          text: typeof content === 'string' ? content.trim() : '',
          toolCalls: (message?.toolCalls ?? []).map((c) => ({ id: c.id, name: c.function.name, arguments: c.function.arguments })),
          model,
          ms: Date.now() - started,
        };
      } catch (error) {
        if (request.signal?.aborted) throw error;
        lastError = error;
        const status = (error as { statusCode?: number }).statusCode;
        if (status === undefined || !RETRYABLE.has(status)) throw error;
      }
    }
    throw lastError;
  },
};