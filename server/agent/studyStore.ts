import { createClient } from '@supabase/supabase-js';
import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL } from './config.ts';
import { parseNifti, type Volume } from './volume.ts';

const MAX_DOWNLOAD = 60 * 1024 * 1024;
const TTL_MS = 10 * 60 * 1000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const isUuid = (value: unknown): value is string => typeof value === 'string' && UUID.test(value);

interface Entry { key: string; at: number; promise: Promise<Volume> }
let cached: Entry | null = null; // one volume at a time keeps memory low

/** A client that acts as the signed-in user: Row Level Security decides what it can read. */
export function userClient(accessToken: string) {
  return createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
  });
}

async function download(examId: string, accessToken: string): Promise<Volume> {
  const supabase = userClient(accessToken);
  const { data: file, error } = await supabase
    .from('study_files').select('storage_path, size_bytes').eq('exam_id', examId).limit(1).maybeSingle();
  if (error) throw new Error(error.message);
  if (!file) throw new Error('No study file found for this examination.');
  if (file.size_bytes > MAX_DOWNLOAD) throw new Error('The study file is too large.');
  const { data: blob, error: downloadError } = await supabase.storage.from('studies').download(file.storage_path);
  if (downloadError || !blob) throw new Error(downloadError?.message ?? 'Study download failed.');
  return parseNifti(await blob.arrayBuffer());
}

/** Loads, decodes and caches a study for 10 minutes. The cache key includes the user. */
export function loadVolume(examId: string, userId: string, accessToken: string): Promise<Volume> {
  const key = `${userId}:${examId}`;
  if (cached && cached.key === key && Date.now() - cached.at < TTL_MS) return cached.promise;
  const promise = download(examId, accessToken);
  const entry = { key, at: Date.now(), promise };
  cached = entry;
  promise.catch(() => { if (cached === entry) cached = null; });
  return promise;
}
