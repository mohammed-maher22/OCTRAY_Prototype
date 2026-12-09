import type { Router } from 'express';
import { MODELS, ROLES, type Role } from './config.ts';
import { chat, hasApiKey } from './llm.ts';

interface CatalogModel {
  id: string;
  architecture?: { input_modalities?: string[] };
  pricing?: { prompt?: string; completion?: string };
  supported_parameters?: string[];
}

async function loadCatalog(): Promise<Map<string, CatalogModel>> {
  const catalog = new Map<string, CatalogModel>();
  let url: string | null = 'https://openrouter.ai/api/v1/models';
  for (let page = 0; url && page < 6; page++) {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`OpenRouter model list failed (${response.status})`);
    const body = (await response.json()) as { data: CatalogModel[]; links?: { next?: string | null } };
    body.data.forEach((m) => catalog.set(m.id, m));
    url = body.links?.next ? new URL(body.links.next, 'https://openrouter.ai').toString() : null;
  }
  return catalog;
}

function check(model: string, role: Role, catalog: Map<string, CatalogModel>) {
  const info = catalog.get(model);
  const needs = MODELS[role].needs;
  const problems: string[] = [];
  if (!info) return { model, found: false, problems: ['Model not found on OpenRouter'] };
  const params = info.supported_parameters ?? [];
  const free = Number(info.pricing?.prompt ?? 1) === 0 && Number(info.pricing?.completion ?? 1) === 0;
  const images = info.architecture?.input_modalities?.includes('image') ?? false;
  const tools = params.includes('tools');
  const json = params.includes('structured_outputs') || params.includes('response_format');
  if (!free) problems.push('Not free');
  if (needs.images && !images) problems.push('No image input');
  if (needs.tools && !tools) problems.push('No tool calling');
  if (needs.json && !json) problems.push('No structured output');
  return { model, found: true, free, images, tools, json, problems };
}

export function registerDiagnostics(router: Router) {
  // Reads OpenRouter's public model list only: it costs no free-tier requests.
  router.get('/diagnostics', async (_req, res) => {
    try {
      const catalog = await loadCatalog();
      const roles = ROLES.map((role) => ({
        role,
        primary: check(MODELS[role].primary, role, catalog),
        fallbacks: MODELS[role].fallbacks.map((m) => check(m, role, catalog)),
      }));
      res.json({ keyConfigured: hasApiKey(), roles });
    } catch (e) {
      res.status(502).json({ error: e instanceof Error ? e.message : 'Diagnostics failed' });
    }
  });

  // One tiny real request, so each click uses one of the free daily requests.
  // GET on purpose: it is an admin-only check, and it answers with JSON even when the model fails.
  router.get('/diagnostics/ping', async (req, res) => {
    const role = req.query.role as Role;
    if (!ROLES.includes(role)) return res.status(400).json({ error: 'Unknown role' });
    console.log(`[agent] ping ${role} started`);
    try {
      const reply = await chat(role, [{ role: 'user', content: 'Reply with the single word OK.' }], {
        maxTokens: 300,
        timeoutMs: 45_000,
      });
      console.log(`[agent] ping ${role} ok in ${reply.ms} ms (${reply.model})`);
      res.json({ ok: true, ...reply });
    } catch (e) {
      const status = (e as { statusCode?: number }).statusCode;
      const message = e instanceof Error ? e.message.slice(0, 300) : 'Request failed';
      console.error(`[agent] ping ${role} failed`, status ?? '', message);
      res.json({ ok: false, status, error: message });
    }
  });
}