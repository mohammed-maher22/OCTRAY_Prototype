import type { NextFunction, Request, Response } from 'express';
import { createClient } from '@supabase/supabase-js';
import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL } from './config.ts';

const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

/** Accepts only a valid Supabase session token. Stores the user and token in res.locals. */
export async function requireUser(req: Request, res: Response, next: NextFunction) {
  const token = req.headers.authorization?.replace(/^Bearer\s+/i, '') ?? '';
  if (!token) return res.status(401).json({ error: 'Not signed in' });
  const { data, error } = await supabase.auth.getUser(token);
  if (error || !data.user) return res.status(401).json({ error: 'Invalid session' });
  res.locals.user = data.user;
  res.locals.accessToken = token;
  next();
}