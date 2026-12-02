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

// One EventSource per dashboard. Every write on the server publishes a fresh
// snapshot down this stream, which is what makes the numbers live.
export function useAnalyticsStream({ onSnapshot, onCheckin, onNotification, onSeatBooked }) {
  const [connected, setConnected] = useState(false);
  const handlers = useRef({ onSnapshot, onCheckin, onNotification, onSeatBooked });

  // Keep the latest callbacks without re-opening the stream on every render.
  useEffect(() => {
    handlers.current = { onSnapshot, onCheckin, onNotification, onSeatBooked };
  });

  useEffect(() => {
    const source = new EventSource('/api/analytics/stream');

    const read = (event) => {
      try {
        return JSON.parse(event.data);
      } catch {
        return null;
      }
    };

    source.addEventListener('analytics', (event) => {
      const payload = read(event);
      if (payload) handlers.current.onSnapshot?.(payload);
    });
    source.addEventListener('checkin', (event) => {
      const payload = read(event);
      if (payload) handlers.current.onCheckin?.(payload);
    });
    source.addEventListener('seat_booked', (event) => {
      const payload = read(event);
      if (payload) handlers.current.onSeatBooked?.(payload);
    });
    source.addEventListener('notification', () => handlers.current.onNotification?.());
    source.onopen = () => setConnected(true);
    source.onerror = () => setConnected(false);

    return () => source.close();
  }, []);

  return connected;
}
