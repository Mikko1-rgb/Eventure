import './env.js';
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import authRoutes from './routes/auth.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const app = express();

app.use(express.json({ limit: '100kb' }));
app.use(express.static(path.join(here, '..', 'public')));

// Bootstrap is read straight from the installed package: no CDN call, no build
// step, no vendored copy that drifts, and `npm install` is the only setup.
app.use(
  '/vendor/bootstrap',
  express.static(path.join(here, '..', 'node_modules', 'bootstrap', 'dist'), { maxAge: '7d' }),
);

app.use('/api/auth', authRoutes);

// Mount your own routers here, following the same shape as the auth router:
//
//   import thingRoutes from './routes/things.js';
//   app.use('/api/things', thingRoutes);

app.use('/api', (req, res) => res.status(404).json({ error: 'Unknown API endpoint' }));

// Must stay last and must keep all four arguments, or Express treats it as a
// normal middleware and errors fall through to the default handler.
app.use((err, req, res, next) => {
  const status = Number.isInteger(err.status) && err.status >= 400 && err.status < 600 ? err.status : 500;
  if (status >= 500) console.error(err);
  res.status(status).json({
    error: status >= 500 ? 'Something went wrong on the server' : err.message,
  });
});

const port = Number(process.env.PORT ?? 3000);
app.listen(port, '127.0.0.1', () => {
  console.log(`Server running at http://127.0.0.1:${port}`);
});
