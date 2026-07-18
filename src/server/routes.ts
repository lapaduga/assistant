import { Router } from 'express';
import { z } from 'zod';
import type { Session } from '../types';

interface OrchestratorLike {
  handleGoal(goal: string): Promise<Session>;
  getAllSessions(): Session[];
  getSession(id: string): Session | undefined;
  deleteSession(id: string): boolean;
  deleteAllSessions(): number;
}

const GoalRequestSchema = z.object({
  goal: z.string().min(1).max(5000),
});

export function createRoutes(orchestrator: OrchestratorLike): Router {
  const router = Router();

  router.post('/api/goal', async (req, res) => {
    try {
      const parsed = GoalRequestSchema.parse(req.body);
      const session = await orchestrator.handleGoal(parsed.goal);
      res.json({ ok: true, session });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error('[API] /api/goal error:', msg);
      res.status(500).json({ ok: false, error: msg });
    }
  });

  router.get('/api/sessions', (_req, res) => {
    const sessions = orchestrator.getAllSessions();
    res.json({ ok: true, sessions });
  });

  router.get('/api/sessions/:id', (req, res) => {
    const session = orchestrator.getSession(req.params['id'] ?? '');
    if (!session) {
      res.status(404).json({ ok: false, error: 'Session not found' });
      return;
    }
    res.json({ ok: true, session });
  });

  router.delete('/api/sessions/:id', (req, res) => {
    const deleted = orchestrator.deleteSession(req.params['id'] ?? '');
    if (!deleted) {
      res.status(404).json({ ok: false, error: 'Session not found' });
      return;
    }
    res.json({ ok: true });
  });

  router.delete('/api/sessions', (_req, res) => {
    const count = orchestrator.deleteAllSessions();
    res.json({ ok: true, deleted: count });
  });

  router.get('/api/health', (_req, res) => {
    const hasKey = !!process.env['DEEPSEEK_API_KEY'];
    const isPlaceholder = process.env['DEEPSEEK_API_KEY'] === 'your_deepseek_api_key_here';
    res.json({
      ok: true,
      apiKey: hasKey ? (isPlaceholder ? 'PLACEHOLDER — replace in .env' : 'configured') : 'missing',
    });
  });

  return router;
}
