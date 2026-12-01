import net from 'node:net';

import '../src/env.js';

const port = Number(process.env.PORT ?? 3000);
const timeoutMs = 30000;
const retryIntervalMs = 100;
const deadline = Date.now() + timeoutMs;

if (!Number.isInteger(port) || port < 1 || port > 65535) {
  console.error(`Invalid API port: ${process.env.PORT}`);
  process.exit(1);
}

function waitForApi() {
  const socket = net.createConnection({ host: '127.0.0.1', port });
  let settled = false;

  function retry() {
    if (settled) return;
    settled = true;
    socket.destroy();

    if (Date.now() >= deadline) {
      console.error(`Timed out waiting for the API at 127.0.0.1:${port}`);
      process.exitCode = 1;
      return;
    }

    setTimeout(waitForApi, retryIntervalMs);
  }

  socket.setTimeout(500);
  socket.once('connect', () => {
    settled = true;
    socket.destroy();
    console.log(`API ready at 127.0.0.1:${port}`);
  });
  socket.once('error', retry);
  socket.once('timeout', retry);
}

waitForApi();
