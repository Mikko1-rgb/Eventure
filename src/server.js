import './env.js';
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { query } from './db.js';
import authRoutes from './routes/auth.js';
import eventRoutes from './routes/events.js';
import registrationRoutes from './routes/registrations.js';
import venueRoutes from './routes/venues.js';
import analyticsRoutes from './routes/analytics.js';
import notificationRoutes from './routes/notifications.js';
import userRoutes from './routes/users.js';
import assistantRoutes from './routes/assistant.js';
import publicEventRoutes from './routes/public-events.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const app = express();

app.disable('x-powered-by');
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(self), microphone=(), geolocation=(self)');
  next();
});

app.use(express.json({ limit: '100kb' }));
app.use(express.static(path.join(here, '..', 'public')));

app.get('/api/health', async (_req, res) => {
  try {
    await query('select 1');
    res.json({ ok: true, db: 'up', uptime: Math.round(process.uptime()) });
  } catch (err) {
    console.error('Healthcheck failed:', err.message);
    res.status(503).json({ ok: false, db: 'down' });
  }
});

app.use('/api/auth', authRoutes);
app.use('/api/public/events', publicEventRoutes);
app.use('/api/events', eventRoutes);
app.use('/api/registrations', registrationRoutes);
app.use('/api/venues', venueRoutes);
app.use('/api/analytics', analyticsRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/users', userRoutes);
app.use('/api/assistant', assistantRoutes);

app.use('/api', (req, res) => res.status(404).json({ error: 'Unknown API endpoint' }));

// The React app owns the routes: anything that is not a file and not an API
// call gets index.html, and client/src/App.jsx takes it from there. A request
// that looks like a file still 404s honestly instead of returning HTML.
const clientIndex = path.join(here, '..', 'public', 'index.html');
app.use((req, res, next) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') return next();
  if (req.path.includes('.')) return next();
  res.sendFile(clientIndex, (err) => {
    if (!err) return;
    if (err.code === 'ENOENT') {
      return res.status(503).send('Client build not found. Run `npm run build` (or use `npm run dev`).');
    }
    next(err);
  });
});

// Must stay last and must keep all four arguments, or Express treats it as a
// normal middleware and errors fall through to the default handler.
app.use((err, req, res, _next) => {
  if (!err.status && err.code === '22P02') {
    return res.status(400).json({ error: 'Invalid identifier or value format' });
  }
  if (!err.status && err.code === '23503') {
    return res.status(404).json({ error: 'Related record not found' });
  }
  if (!err.status && err.code === '23514') {
    return res.status(400).json({ error: 'Value violates a data rule' });
  }
  const status = Number.isInteger(err.status) && err.status >= 400 && err.status < 600 ? err.status : 500;
  if (status >= 500) console.error(err);
  res.status(status).json({
    error: status >= 500 ? 'Something went wrong on the server' : err.message,
  });
});

const port = Number(process.env.PORT ?? 3000);
app.listen(port, '0.0.0.0', () => {
  console.log(`Server running at http://0.0.0.0:${port}`);
});
