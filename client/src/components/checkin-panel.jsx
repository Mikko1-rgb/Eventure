import { useCallback, useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import { Camera, CircleCheck, ScanLine, TriangleAlert, X } from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { api } from '@/lib/api';
import { relative } from '@/lib/format';
import { useAnalyticsStream } from '@/lib/hooks';
import { cn } from '@/lib/utils';

export default function CheckinPanel({ eventId = null }) {
  const [code, setCode] = useState('');
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const [cameraOn, setCameraOn] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [recent, setRecent] = useState([]);

  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const streamRef = useRef(null);
  const loopRef = useRef(null);

  const stopCamera = useCallback(() => {
    if (loopRef.current) cancelAnimationFrame(loopRef.current);
    loopRef.current = null;
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    setCameraOn(false);
  }, []);

  useEffect(() => stopCamera, [stopCamera]);

  useAnalyticsStream({
    onCheckin: (entry) => {
      if (eventId && entry.eventId !== eventId) return;
      setRecent((current) => [entry, ...current].slice(0, 8));
    },
  });

  const submitCode = useCallback(
    async (rawCode, method = 'manual') => {
      const value = String(rawCode ?? '').trim();
      if (!value) return;
      setPending(true);
      setError('');
      try {
        const data = await api('/api/registrations/scan', {
          method: 'POST',
          body: { code: value, method },
        });
        setResult(data);
        setCode('');
      } catch (err) {
        setResult(null);
        setError(err.message);
      } finally {
        setPending(false);
      }
    },
    [],
  );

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

      const tick = () => {
        const canvas = canvasRef.current;
        if (!videoRef.current || !canvas || !streamRef.current) return;
        if (video.readyState === video.HAVE_ENOUGH_DATA) {
          canvas.width = video.videoWidth;
          canvas.height = video.videoHeight;
          const context = canvas.getContext('2d', { willReadFrequently: true });
          context.drawImage(video, 0, 0, canvas.width, canvas.height);
          const frame = context.getImageData(0, 0, canvas.width, canvas.height);
          const found = jsQR(frame.data, frame.width, frame.height, { inversionAttempts: 'dontInvert' });
          if (found?.data) {
            stopCamera();
            submitCode(found.data, 'qr');
            return;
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
            Scanning a code that is already in checks that person out again, so the desk never needs a mode switch.
          </p>
        </form>

        <div className="mt-4 flex items-center gap-2">
          {cameraOn ? (
            <Button type="button" variant="outline" size="sm" onClick={stopCamera}>
              <X /> Stop camera
            </Button>
          ) : (
            <Button type="button" variant="outline" size="sm" onClick={startCamera}>
              <Camera /> Scan with camera
            </Button>
          )}
          {cameraOn && <span className="text-xs text-muted-foreground">Point the camera at a ticket QR</span>}
        </div>

        {cameraError && (
          <p className="mt-3 rounded-md border border-apricot/30 bg-apricot/10 px-3 py-2 text-xs text-apricot">
            {cameraError}
          </p>
        )}

        <div className={cn('mt-3 overflow-hidden rounded-md border bg-ink', cameraOn ? 'block' : 'hidden')}>
          <video ref={videoRef} className="aspect-video w-full object-cover" muted playsInline />
          <canvas ref={canvasRef} className="hidden" />
        </div>

        {result && (
          <div className="mt-4 flex items-start gap-3 rounded-md border border-press/30 bg-press/8 px-3 py-3">
            <CircleCheck className="mt-0.5 size-5 shrink-0 text-press" />
            <div className="min-w-0">
              <p className="text-sm font-medium text-press">
                {result.action === 'check_in' ? 'Checked in' : 'Checked out'} · {result.attendeeName}
              </p>
              <p className="truncate text-xs text-press/80">
                {result.eventTitle} · {result.ticketType}
              </p>
            </div>
            <button
              type="button"
              className="ml-auto text-press/60 hover:text-press"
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
            <li key={`${entry.at}-${index}`} className="flex items-center gap-3 px-4 py-2.5">
              <ScanLine className="size-4 shrink-0 text-muted-foreground" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm">{entry.attendeeName}</span>
                <span className="block text-xs text-muted-foreground capitalize">
                  {entry.action.replace('_', ' ')} · {entry.method}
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
