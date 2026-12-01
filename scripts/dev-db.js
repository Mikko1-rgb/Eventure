// Real Postgres compiled to WebAssembly, served over TCP so the app connects to
// it with the ordinary `pg` driver. Data lives in .pgdata/ and survives a restart.
//
//   npm run db        # leave this running in its own terminal
//   npm run migrate   # in another one
//   npm run seed

import fs from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';

const dataDir = process.env.PG_DATA_DIR ?? '.pgdata';
const port = Number(process.env.PG_PORT ?? 55432);

if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });

const db = await PGlite.create(dataDir);
const server = new PGLiteSocketServer({ db, host: '127.0.0.1', port, maxConnections: 20 });

try {
  await server.start();
  console.log(`Postgres (PGlite) listening on 127.0.0.1:${port}, data in ${dataDir}/`);
} catch (err) {
  console.error(`Could not listen on port ${port}: ${err.message}`);
  process.exit(1);
}

async function shutdown() {
  console.log('\nStopping the database…');
  await server.stop();
  await db.close();
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
