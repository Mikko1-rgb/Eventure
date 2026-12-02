import { useEffect, useRef, useState } from 'react';

import { api } from './api';

// Reads a guarded endpoint and gives the page a way to refetch it after a write.
export function useApi(path) {
  const [state, setState] = useState({ data: null, error: null, loading: Boolean(path) });
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (!path) return undefined;
    let cancelled = false;
    setState((prev) => ({ ...prev, loading: true }));

    api(path)
      .then((data) => {
        if (!cancelled) setState({ data, error: null, loading: false });
      })
      .catch((error) => {
        if (!cancelled) setState({ data: null, error, loading: false });
      });

    return () => {
      cancelled = true;
    };
  }, [path, tick]);

  return { ...state, reload: () => setTick((value) => value + 1) };
}

// One shared EventSource per browser tab across NotificationBell, Dashboard,
// Door Desk, and Event Detail — reference-counted so it closes cleanly on exit.
const subscribers = new Set();
let sharedSource = null;
let sharedConnected = false;

function readFrame(event) {
  try {
    return JSON.parse(event.data);
  } catch {
    return null;
  }
}

function notifyConnection(next) {
  sharedConnected = next;
  for (const subscriber of subscribers) {
    subscriber.setConnected(next);
  }
}

function ensureSharedStream() {
  if (sharedSource) return;
  const source = new EventSource('/api/analytics/stream');
  sharedSource = source;

  source.addEventListener('analytics', (event) => {
    const payload = readFrame(event);
    if (!payload) return;
    for (const subscriber of subscribers) {
      subscriber.handlers.current.onSnapshot?.(payload);
    }
  });
  source.addEventListener('checkin', (event) => {
    const payload = readFrame(event);
    if (!payload) return;
    for (const subscriber of subscribers) {
      subscriber.handlers.current.onCheckin?.(payload);
    }
  });
  source.addEventListener('notification', (event) => {
    const payload = readFrame(event);
    for (const subscriber of subscribers) {
      subscriber.handlers.current.onNotification?.(payload);
    }
  });
  source.onopen = () => notifyConnection(true);
  source.onerror = () => notifyConnection(false);
}

function releaseSharedStream() {
  if (subscribers.size > 0 || !sharedSource) return;
  sharedSource.close();
  sharedSource = null;
  sharedConnected = false;
}

export function useAnalyticsStream({ onSnapshot, onCheckin, onNotification, enabled = true } = {}) {
  const [connected, setConnected] = useState(sharedConnected);
  const handlers = useRef({ onSnapshot, onCheckin, onNotification });

  // Keep the latest callbacks without re-opening the stream on every render.
  useEffect(() => {
    handlers.current = { onSnapshot, onCheckin, onNotification };
  });

  useEffect(() => {
    if (!enabled) return undefined;
    const subscriber = { handlers, setConnected };
    subscribers.add(subscriber);
    setConnected(sharedConnected);
    ensureSharedStream();

    return () => {
      subscribers.delete(subscriber);
      releaseSharedStream();
    };
  }, [enabled]);

  return connected;
}
