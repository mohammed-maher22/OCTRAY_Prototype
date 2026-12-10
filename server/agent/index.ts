import express, { type Express } from 'express';
import { requireAdmin, requireUser } from './auth.ts';
import { registerDiagnostics } from './diagnostics.ts';
import { registerStudyDebug } from './debug.ts';
import { registerAnalysisDebug } from './analysisRoute.ts';

// A failed background request must never take the whole server down.
process.on('unhandledRejection', (reason) => console.error('[agent] unhandled rejection', reason));

/** Mount with: registerAgentRoutes(app). Every route needs a signed-in user. */
export function registerAgentRoutes(app: Express) {
  const router = express.Router();
  router.use(express.json({ limit: '1mb' }));
  router.use(requireUser);
  router.use(['/diagnostics', '/debug'], requireAdmin);
  registerDiagnostics(router);
  registerStudyDebug(router);
  registerAnalysisDebug(router);
  app.use('/api/agent', router);
}