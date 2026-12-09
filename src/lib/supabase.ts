import { createClient } from '@supabase/supabase-js';

export const SUPABASE_URL = 'https://gqwnrdtyolvmivluaynz.supabase.co';
export const SUPABASE_PUBLISHABLE_KEY =
  'sb_publishable_MbmPBd5TW7COLQ-movoPeA_tOehfI23';

export const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
  },
});

export type ProfileRole = 'admin' | 'radiologist';

export interface UserProfile {
  id: string;
  org_id: string;
  full_name: string;
  email: string;
  role: ProfileRole;
  login_id: string | null;
  specialty: string | null;
  is_active: boolean;
}

export interface Organization {
  id: string;
  name: string;
}

export async function extractFunctionError(
  error: unknown,
  data: unknown
): Promise<string> {
  if (data && typeof data === 'object') {
    const record = data as Record<string, unknown>;
    if (typeof record.error === 'string' && record.error.trim()) {
      return record.error;
    }
    if (typeof record.message === 'string' && record.message.trim()) {
      return record.message;
    }
  }

  if (error && typeof error === 'object') {
    const errObj = error as { message?: unknown; context?: unknown };
    if (
      errObj.context &&
      typeof errObj.context === 'object' &&
      'clone' in errObj.context &&
      typeof (errObj.context as Response).clone === 'function'
    ) {
      try {
        const res = (errObj.context as Response).clone();
        const text = await res.text();
        if (text) {
          try {
            const parsed = JSON.parse(text) as Record<string, unknown>;
            if (typeof parsed.error === 'string' && parsed.error.trim()) {
              return parsed.error;
            }
            if (typeof parsed.message === 'string' && parsed.message.trim()) {
              return parsed.message;
            }
          } catch {
            return text;
          }
        }
      } catch {
        // Fall through to error.message
      }
    }

    if (typeof errObj.message === 'string' && errObj.message.trim()) {
      return errObj.message;
    }
  }

  return 'An unexpected error occurred while communicating with the server.';
}
