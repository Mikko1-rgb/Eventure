import { Router } from 'express';
import { requireUser } from '../auth.js';
import { analyticsSnapshot } from '../analytics.js';
import { openStream } from '../realtime.js';

const router = Router();

router.get('/', requireUser('admin'), async (req, res) => {
  res.json(await analyticsSnapshot());
});

// The dashboard opens one EventSource here. Cookies ride along on a same-origin
// GET, so the same session guard applies.
router.get('/stream', requireUser('admin'), async (req, res) => {
  openStream(req, res);
  const snapshot = await analyticsSnapshot();
  res.write(`event: analytics\ndata: ${JSON.stringify(snapshot)}\n\n`);
});

export default router;
