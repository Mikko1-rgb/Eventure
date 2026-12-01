// Server-sent events hub. Every open dashboard keeps one stream, and any write
// that changes the numbers publishes a fresh frame to all of them, which is what
// makes the analytics live rather than a page you have to refresh.

const clients = new Set();

export function openStream(req, res) {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  res.write('retry: 3000\n\n');

  const client = { res };
  clients.add(client);

  // Proxies and mobile browsers drop an idle stream, so keep it warm.
  const heartbeat = setInterval(() => {
    try {
      res.write(': keep-alive\n\n');
    } catch {
      clients.delete(client);
    }
  }, 25000);

  req.on('close', () => {
    clearInterval(heartbeat);
    clients.delete(client);
  });
}

export function publish(type, payload) {
  const frame = `event: ${type}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const client of clients) {
    try {
      client.res.write(frame);
    } catch {
      clients.delete(client);
    }
  }
}

export const streamCount = () => clients.size;
