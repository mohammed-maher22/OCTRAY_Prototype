export type Role = 'analyst' | 'router' | 'writer' | 'verifier';

// Text roles return structured data through one forced tool call, which every model here supports.
export interface RoleConfig {
  primary: string;
  fallbacks: string[];
  needs: { images?: boolean; tools?: boolean; json?: boolean };
}

const env = (name: string, fallback: string) => process.env[name]?.trim() || fallback;

// Model IDs live here only. Override any of them with a secret such as MODEL_WRITER.
export const MODELS: Record<Role, RoleConfig> = {
  analyst: {
    primary: env('MODEL_ANALYST', 'nvidia/nemotron-3.5-super-vl:free'),
    fallbacks: ['google/gemma-4-26b-a4b-it:free'],
    needs: { images: true, tools: true },
  },
  router: {
    primary: env('MODEL_ROUTER', 'google/gemma-4-26b-a4b-it:free'),
    fallbacks: ['nvidia/nemotron-3.5-lightning:free'],
    needs: { tools: true },
  },
  writer: {
    primary: env('MODEL_WRITER', 'nvidia/nemotron-3-ultra-550b-a55b:free'),
    fallbacks: ['google/gemma-4-26b-a4b-it:free'],
    needs: { tools: true },
  },
  verifier: {
    primary: env('MODEL_VERIFIER', 'google/gemma-4-26b-a4b-it:free'),
    fallbacks: ['nvidia/nemotron-3.5-lightning:free'],
    needs: { tools: true },
  },
};

export const ROLES = Object.keys(MODELS) as Role[];

// Both values are public by design: access is enforced by Row Level Security.
export const SUPABASE_URL = env('SUPABASE_URL', 'https://gqwnrdtyolvmivluaynz.supabase.co');
export const SUPABASE_PUBLISHABLE_KEY = env(
  'SUPABASE_PUBLISHABLE_KEY',
  'sb_publishable_MbmPBd5TW7COLQ-movoPeA_tOehfI23',
);

// Set OPENROUTER_DENY_DATA_COLLECTION=true to skip providers that may train on prompts.
export const DENY_DATA_COLLECTION = process.env.OPENROUTER_DENY_DATA_COLLECTION === 'true';

/** How much the models may think before answering: none, minimal, low or medium. Lower is faster and cheaper. */
const EFFORTS = ['none', 'minimal', 'low', 'medium'] as const;
const requested = process.env.REASONING_EFFORT?.trim();
export const REASONING_EFFORT: (typeof EFFORTS)[number] =
  (EFFORTS as readonly string[]).includes(requested ?? '') ? (requested as (typeof EFFORTS)[number]) : 'low';