import './env.js';
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import authRoutes from './routes/auth.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const app = express();

app.use(express.json({ limit: '100kb' }));
app.use(express.static(path.join(here, '..', 'public')));

app.use('/api/auth', authRoutes);

// Mount your own routers here, following the same shape as the auth router:
//
//   import thingRoutes from './routes/things.js';
//   app.use('/api/things', thingRoutes);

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
