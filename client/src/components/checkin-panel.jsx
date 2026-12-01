import { useCallback, useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import { Camera, CircleCheck, ScanLine, TriangleAlert, Volume2, VolumeX, X } from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { api } from '@/lib/api';
import { relative, statusLabel, statusTone } from '@/lib/format';
import { useAnalyticsStream, useApi } from '@/lib/hooks';
import { cn } from '@/lib/utils';

const SCAN_INTERVAL_MS = 120;
const SAME_CODE_COOLDOWN_MS = 4000;

const ACTION_META = {
  check_in: {
    label: 'Checked in',
    box: 'border-press/30 bg-press/8',
    text: 'text-press',
    sub: 'text-press/80',
  },
  check_out: {
    label: 'Checked out',
    box: 'border-apricot/40 bg-apricot/10',
    text: 'text-apricot',
    sub: 'text-apricot/80',
  },
  already_in: {
    label: 'Already checked in',
    box: 'border-cobalt/30 bg-cobalt/8',
    text: 'text-cobalt',
    sub: 'text-cobalt/80',
  },
};

export default function CheckinPanel({ eventId = null }) {
  const [code, setCode] = useState('');
  const [guestSearch, setGuestSearch] = useState('');
  const [debouncedGuestSearch, setDebouncedGuestSearch] = useState('');
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const [checkingInId, setCheckingInId] = useState(null);
  const [cameraOn, setCameraOn] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [kioskMode, setKioskMode] = useState(true);
  const [muted, setMuted] = useState(false);
  const [recent, setRecent] = useState([]);

  const initialFeed = useApi(
    eventId ? `/api/registrations/attendance?eventId=${encodeURIComponent(eventId)}&limit=8` : '/api/registrations/attendance?limit=8',
  );
  const guestSearchParams = new URLSearchParams({ q: debouncedGuestSearch, limit: '8' });
  if (eventId) guestSearchParams.set('eventId', eventId);
  const guestLookup = useApi(
    debouncedGuestSearch.length >= 2 ? `/api/registrations/all?${guestSearchParams.toString()}` : null,
  );
  const guestSearchPending = guestSearch.trim() !== debouncedGuestSearch || guestLookup.loading;
  const guestMatches = guestLookup.data?.registrations ?? [];

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedGuestSearch(guestSearch.trim()), 250);
    return () => clearTimeout(timer);
  }, [guestSearch]);

  useEffect(() => {
    const entries = initialFeed.data?.entries;
    if (!entries?.length) return;
    setRecent((current) => (current.length > 0 ? current : entries.slice(0, 8)));
  }, [initialFeed.data]);

  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const streamRef = useRef(null);
  const loopRef = useRef(null);
  const audioCtxRef = useRef(null);
  const scanLockRef = useRef(false);
  const lastSampleRef = useRef(0);
  const lastScanRef = useRef({ code: '', at: 0 });
  const mutedRef = useRef(muted);
  const submitCodeRef = useRef(null);

  useEffect(() => {
    mutedRef.current = muted;
  }, [muted]);

  const playTone = useCallback((kind) => {
    if (mutedRef.current) return;
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      if (!audioCtxRef.current) audioCtxRef.current = new AudioCtx();
      const ctx = audioCtxRef.current;
      if (ctx.state === 'suspended') ctx.resume();

      const now = ctx.currentTime;
      const notes =
        kind === 'error'
          ? [[220, 0, 0.14]]
          : kind === 'already_in'
            ? [[523.25, 0, 0.09]]
            : [
                [587.33, 0, 0.08],
                [880, 0.09, 0.12],
              ];

      for (const [freq, offset, duration] of notes) {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = kind === 'error' ? 'triangle' : 'sine';
        osc.frequency.setValueAtTime(freq, now + offset);
        gain.gain.setValueAtTime(0.0001, now + offset);
        gain.gain.exponentialRampToValueAtTime(0.12, now + offset + 0.01);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + offset + duration);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + offset);
        osc.stop(now + offset + duration + 0.02);
      }
    } catch {
      // Ignore audio failures when autoplay/WebAudio is unavailable.
    }
  }, []);

  const stopCamera = useCallback(() => {
    if (loopRef.current) cancelAnimationFrame(loopRef.current);
    loopRef.current = null;
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    scanLockRef.current = false;
    setCameraOn(false);
  }, []);

  useEffect(() => {
    return () => {
      stopCamera();
      audioCtxRef.current?.close().catch(() => {});
    };
  }, [stopCamera]);

  useAnalyticsStream({
    onCheckin: (entry) => {
      if (eventId && entry.eventId !== eventId) return;
      setRecent((current) => [entry, ...current].slice(0, 8));
    },
  });

  const submitCode = useCallback(
    async (rawCode, method = 'manual') => {
      const value = String(rawCode ?? '').trim().toUpperCase();
      if (!value) return;
      setPending(true);
      setError('');
      try {
        const data = await api('/api/registrations/scan', {
          method: 'POST',
          body: {
            code: value,
            method,
            mode: kioskMode ? 'entry' : 'toggle',
            ...(eventId ? { eventId } : {}),
          },
        });
        setResult({ ...data, stamp: Date.now() });
        setCode('');
        playTone(data.action === 'already_in' ? 'already_in' : 'success');
      } catch (err) {
        setResult(null);
        setError(err.message);
        playTone('error');
      } finally {
        setPending(false);
      }
    },
    [eventId, kioskMode, playTone],
  );

  async function checkInGuest(guest) {
    if (pending || checkingInId) return;
    setCheckingInId(guest.id);
    setPending(true);
    scanLockRef.current = true;
    setError('');
    try {
      const data = await api('/api/registrations/scan', {
        method: 'POST',
        body: {
          code: guest.ticket_code,
          method: 'manual',
          mode: 'entry',
          ...(eventId ? { eventId } : {}),
        },
      });
      setResult({ ...data, stamp: Date.now() });
      playTone(data.action === 'already_in' ? 'already_in' : 'success');
      guestLookup.reload();
    } catch (err) {
      setResult(null);
      setError(err.message);
      playTone('error');
    } finally {
      setCheckingInId(null);
      setPending(false);
      scanLockRef.current = false;
    }
  }

  useEffect(() => {
    submitCodeRef.current = submitCode;
  }, [submitCode]);

  async function startCamera() {
    setCameraError('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
        audio: false,
      });
      streamRef.current = stream;
      setCameraOn(true);

      const video = videoRef.current;
      video.srcObject = stream;
      await video.play();

      const tick = (now) => {
        const canvas = canvasRef.current;
        if (!videoRef.current || !canvas || !streamRef.current) return;

        if (!scanLockRef.current && now - lastSampleRef.current >= SCAN_INTERVAL_MS && video.readyState === video.HAVE_ENOUGH_DATA) {
          lastSampleRef.current = now;
          const scale = video.videoWidth > 720 ? 720 / video.videoWidth : 1;
          canvas.width = Math.round(video.videoWidth * scale);
          canvas.height = Math.round(video.videoHeight * scale);
          const context = canvas.getContext('2d', { willReadFrequently: true });
          context.drawImage(video, 0, 0, canvas.width, canvas.height);
          const frame = context.getImageData(0, 0, canvas.width, canvas.height);
          const found = jsQR(frame.data, frame.width, frame.height, { inversionAttempts: 'dontInvert' });

          if (found?.data) {
            const scanned = found.data.trim().toUpperCase();
            const isCoolingDown =
              lastScanRef.current.code === scanned && Date.now() - lastScanRef.current.at < SAME_CODE_COOLDOWN_MS;
            if (scanned && !isCoolingDown) {
              lastScanRef.current = { code: scanned, at: Date.now() };
              scanLockRef.current = true;
              Promise.resolve(submitCodeRef.current?.(scanned, 'qr')).finally(() => {
                scanLockRef.current = false;
              });
            }
          }
        }
        loopRef.current = requestAnimationFrame(tick);
      };
      loopRef.current = requestAnimationFrame(tick);
    } catch (err) {
      setCameraError(
        err?.name === 'NotAllowedError'
          ? 'Camera access was blocked. Type the ticket code instead.'
          : 'No camera available here. Type the ticket code instead.',
      );
      stopCamera();
    }
  }

  const outcome = result ? ACTION_META[result.action] ?? ACTION_META.check_in : null;

  return (
    <div className="grid gap-4 lg:grid-cols-[1.15fr_1fr]">
      <div className="rounded-lg border bg-card p-4">
        <form
          onSubmit={(event) => {
            event.preventDefault();
            submitCode(code, 'manual');
          }}
          className="grid gap-3"
        >
          <label htmlFor="scan-code" className="text-sm font-medium">
            Ticket code
          </label>
          <div className="flex gap-2">
            <Input
              id="scan-code"
              value={code}
              onChange={(event) => setCode(event.target.value.toUpperCase())}
              placeholder="EVT-XXXXXXXX"
              autoComplete="off"
              spellCheck={false}
              className="font-mono tracking-wider"
              autoFocus
            />
            <Button type="submit" disabled={pending || !code.trim()}>
              {pending ? 'Checking…' : 'Check in'}
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            {kioskMode
              ? 'Entry kiosk mode: confirmed guests check in once and duplicate scans will not check them out.'
              : 'In / Out mode: first scan checks a guest in, the next scan checks them out.'}
          </p>
        </form>

        <section className="mt-5 border-t pt-4">
          <label htmlFor="guest-lookup" className="text-sm font-medium">
            Find a guest by name or email
          </label>
          <Input
            id="guest-lookup"
            className="mt-2"
            value={guestSearch}
            onChange={(event) => setGuestSearch(event.target.value)}
            placeholder="Type at least 2 characters"
            autoComplete="off"
          />
          {guestSearch.trim().length >= 2 && (
            <div className="mt-2">
              {guestSearchPending ? (
                <p className="py-2 text-xs text-muted-foreground">Searching guests…</p>
              ) : guestLookup.error ? (
                <p className="py-2 text-xs text-destructive">{guestLookup.error.message}</p>
              ) : guestMatches.length === 0 ? (
                <p className="py-2 text-xs text-muted-foreground">No matching guests.</p>
              ) : (
                <ul className="divide-y rounded-md border">
                  {guestMatches.map((guest) => {
                    const checkedIn = Boolean(guest.checked_in_at && !guest.checked_out_at);
                    const eligible = ['confirmed', 'pending'].includes(guest.status) && !checkedIn;
                    return (
                      <li key={guest.id} className="flex items-center gap-3 px-3 py-2">
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium">{guest.attendee_name}</span>
                          <span className="block truncate text-xs text-muted-foreground">
                            {guest.attendee_email}{!eventId && guest.event_title ? ` · ${guest.event_title}` : ''}
                          </span>
                        </span>
                        <Badge variant={statusTone[guest.status] ?? 'muted'}>
                          {checkedIn ? 'Checked in' : statusLabel[guest.status] ?? guest.status}
                        </Badge>
                        <Button
                          type="button"
                          size="sm"
                          variant={eligible ? 'outline' : 'ghost'}
                          disabled={!eligible || checkingInId !== null || pending}
                          onClick={() => checkInGuest(guest)}
                        >
                          {checkingInId === guest.id
                            ? 'Checking…'
                            : checkedIn
                              ? 'Checked in'
                              : guest.status === 'waitlisted' || guest.status === 'cancelled'
                                ? statusLabel[guest.status]
                                : 'Check in'}
                        </Button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          )}
        </section>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          {cameraOn ? (
            <Button type="button" variant="outline" size="sm" onClick={stopCamera}>
              <X /> Stop camera
            </Button>
          ) : (
            <Button type="button" variant="outline" size="sm" onClick={startCamera}>
              <Camera /> Open continuous scanner
            </Button>
          )}
          <Button
            type="button"
            variant={kioskMode ? 'secondary' : 'outline'}
            size="sm"
            onClick={() => setKioskMode((value) => !value)}
            aria-pressed={kioskMode}
          >
            {kioskMode ? 'Mode: Entry kiosk' : 'Mode: In / Out toggle'}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="ml-auto size-8 text-muted-foreground"
            onClick={() => setMuted((value) => !value)}
            aria-label={muted ? 'Unmute scan sound' : 'Mute scan sound'}
            title={muted ? 'Unmute scan sound' : 'Mute scan sound'}
          >
            {muted ? <VolumeX className="size-4" /> : <Volume2 className="size-4" />}
          </Button>
        </div>

        {cameraError && (
          <p className="mt-3 rounded-md border border-apricot/30 bg-apricot/10 px-3 py-2 text-xs text-apricot">
            {cameraError}
          </p>
        )}

        <div className={cn('relative mt-3 overflow-hidden rounded-md border bg-ink', cameraOn ? 'block' : 'hidden')}>
          <video ref={videoRef} className="aspect-video w-full object-cover" muted playsInline />
          <canvas ref={canvasRef} className="hidden" />
          <div className="pointer-events-none absolute inset-0 flex flex-col justify-between p-3">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-background/85 px-2.5 py-1 text-[11px] font-medium backdrop-blur-xs">
                <span className="pulse-dot" />
                {pending ? 'Checking ticket…' : 'Ready — hold QR code up to scan'}
              </span>
            </div>
            <div className="mx-auto my-auto size-36 rounded-lg border-2 border-dashed border-white/65 shadow-[0_0_0_9999px_rgba(0,0,0,0.18)]" />
            <div className="h-4" />
          </div>
        </div>

        {result && outcome && (
          <div key={result.stamp} className={cn('mt-4 flex items-start gap-3 rounded-md border px-3 py-3', outcome.box)}>
            <CircleCheck className={cn('mt-0.5 size-5 shrink-0', outcome.text)} />
            <div className="min-w-0">
              <p className={cn('text-sm font-medium', outcome.text)}>
                {outcome.label} · {result.attendeeName}
              </p>
              <p className={cn('truncate text-xs', outcome.sub)}>
                {result.eventTitle} · {result.ticketType}
              </p>
            </div>
            <button
              type="button"
              className={cn('ml-auto opacity-60 hover:opacity-100', outcome.text)}
              onClick={() => setResult(null)}
              aria-label="Dismiss"
            >
              <X className="size-4" />
            </button>
          </div>
        )}

        {error && (
          <div className="mt-4 flex items-start gap-3 rounded-md border border-destructive/30 bg-destructive/8 px-3 py-3 text-destructive">
            <TriangleAlert className="mt-0.5 size-5 shrink-0" />
            <p className="text-sm">{error}</p>
            <button
              type="button"
              className="ml-auto opacity-60 hover:opacity-100"
              onClick={() => setError('')}
              aria-label="Dismiss error"
            >
              <X className="size-4" />
            </button>
          </div>
        )}
      </div>

      <div className="rounded-lg border bg-card">
        <header className="flex items-center justify-between border-b px-4 py-3">
          <h3 className="text-sm font-semibold">Scanned just now</h3>
          <Badge variant="rose">live</Badge>
        </header>
        <ul className="divide-y">
          {recent.length === 0 && (
            <li className="px-4 py-8 text-center text-sm text-muted-foreground">
              The next scan shows up here.
            </li>
          )}
          {recent.map((entry, index) => (
            <li key={entry.id ?? `${entry.at}-${index}`} className="flex items-center gap-3 px-4 py-2.5">
              <ScanLine className="size-4 shrink-0 text-muted-foreground" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm">{entry.attendeeName}</span>
                <span className="block truncate text-xs text-muted-foreground capitalize">
                  {entry.action.replace('_', ' ')} · {entry.method}
                  {!eventId && entry.eventTitle ? ` · ${entry.eventTitle}` : ''}
                </span>
              </span>
              <span className="text-xs text-muted-foreground">{relative(entry.at)}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
