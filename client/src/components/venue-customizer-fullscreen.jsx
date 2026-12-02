import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Armchair,
  Box,
  Check,
  ChevronRight,
  Circle,
  Copy,
  Grid3X3,
  Layers,
  LayoutGrid,
  Loader2,
  Magnet,
  PanelLeft,
  PanelRight,
  RectangleHorizontal,
  Redo2,
  RotateCcw,
  RotateCw,
  Rows3,
  Save,
  Sparkles,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';

import { Venue3DCanvas } from '@/components/venue-3d-canvas.jsx';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { api } from '@/lib/api';
import { expandVenueLayout, normalizeVenue3DLayout, STARTER_TEMPLATES } from '@/lib/venue-layout';
import { cn } from '@/lib/utils';

const MAX_HISTORY = 40;

function radToDeg(rad) {
  const deg = Math.round(((Number(rad) || 0) * 180) / Math.PI);
  return ((deg % 360) + 360) % 360;
}

function degToRad(deg) {
  return ((((Number(deg) || 0) % 360) + 360) % 360) * (Math.PI / 180);
}

function makeItemId(prefix) {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

function nextRowPrefix(items) {
  const used = new Set(
    items.filter((i) => i.type === 'chair_row').map((i) => String(i.label || '').trim().toUpperCase()),
  );
  for (let c = 65; c <= 90; c += 1) {
    const ch = String.fromCharCode(c);
    if (!used.has(ch)) return ch;
  }
  return `R${items.length + 1}`;
}

function nextTableLabel(items) {
  const count = items.filter((i) => i.type === 'round_table' || i.type === 'rect_table').length;
  return `T${count + 1}`;
}

function findSpawnPosition(items, roomWidth, roomDepth, preferredZ = 0) {
  const maxX = Math.max(2, roomWidth / 2 - 2.5);
  const maxZ = Math.max(2, roomDepth / 2 - 2.5);
  const offsets = [
    [0, preferredZ],
    [-3.5, preferredZ],
    [3.5, preferredZ],
    [0, preferredZ + 3],
    [-3.5, preferredZ + 3],
    [3.5, preferredZ + 3],
    [0, preferredZ - 3],
    [-4, preferredZ - 2],
    [4, preferredZ - 2],
  ];

  for (const [ox, oz] of offsets) {
    const cx = Math.min(maxX, Math.max(-maxX, Math.round(ox * 2) / 2));
    const cz = Math.min(maxZ, Math.max(-maxZ, Math.round(oz * 2) / 2));
    const clash = items.some((it) => Math.hypot((it.x || 0) - cx, (it.z || 0) - cz) < 1.8);
    if (!clash) return { x: cx, z: cz };
  }

  const spread = ((items.length % 7) - 3) * 1.5;
  return {
    x: Math.min(maxX, Math.max(-maxX, spread)),
    z: Math.min(maxZ, Math.max(-maxZ, preferredZ + ((items.length % 3) - 1) * 1.5)),
  };
}

export function VenueCustomizerFullscreen({
  open,
  venueName = 'Venue',
  initialLayout,
  venueCapacity = 0,
  saving = false,
  onCancel,
  onSave,
}) {
  const canvasRef = useRef(null);
  const [layout, setLayout] = useState(() => normalizeVenue3DLayout(initialLayout));
  const [past, setPast] = useState([]);
  const [future, setFuture] = useState([]);
  const [selectedItemId, setSelectedItemId] = useState(null);
  const [snapToGrid, setSnapToGrid] = useState(true);
  const [syncCapacity, setSyncCapacity] = useState(false);
  const [activeCam, setActiveCam] = useState('iso');
  const [models, setModels] = useState([]);
  const [leftOpen, setLeftOpen] = useState(true);
  const [rightOpen, setRightOpen] = useState(true);

  useEffect(() => {
    if (!open) return;
    setLayout(normalizeVenue3DLayout(initialLayout));
    setPast([]);
    setFuture([]);
    setSelectedItemId(null);
    setActiveCam('iso');
    setSyncCapacity(false);

    let cancelled = false;
    api('/api/venues/models')
      .then((res) => {
        if (!cancelled) setModels(res?.models ?? []);
      })
      .catch(() => {
        if (!cancelled) setModels([]);
      });
    return () => {
      cancelled = true;
    };
  }, [open, initialLayout]);

  const expanded = useMemo(() => expandVenueLayout(layout), [layout]);
  const totalSeats = expanded.totalSeats;
  const vipSeats = useMemo(() => expanded.seats.filter((s) => s.tier === 'vip').length, [expanded.seats]);
  const standardSeats = totalSeats - vipSeats;

  const selectedItem = useMemo(
    () => layout.items.find((it) => it.id === selectedItemId) ?? null,
    [layout.items, selectedItemId],
  );

  const commitLayout = useCallback((updater) => {
    setLayout((prev) => {
      const next = typeof updater === 'function' ? updater(prev) : updater;
      setPast((p) => [...p.slice(-(MAX_HISTORY - 1)), prev]);
      setFuture([]);
      return next;
    });
  }, []);

  const undo = useCallback(() => {
    setPast((prevPast) => {
      if (prevPast.length === 0) return prevPast;
      const previous = prevPast[prevPast.length - 1];
      setLayout((current) => {
        setFuture((f) => [current, ...f.slice(0, MAX_HISTORY - 1)]);
        return previous;
      });
      return prevPast.slice(0, -1);
    });
  }, []);

  const redo = useCallback(() => {
    setFuture((prevFuture) => {
      if (prevFuture.length === 0) return prevFuture;
      const next = prevFuture[0];
      setLayout((current) => {
        setPast((p) => [...p.slice(-(MAX_HISTORY - 1)), current]);
        return next;
      });
      return prevFuture.slice(1);
    });
  }, []);

  const updateSelectedItem = useCallback(
    (patch) => {
      if (!selectedItemId) return;
      commitLayout((prev) => ({
        ...prev,
        items: prev.items.map((it) => (it.id === selectedItemId ? { ...it, ...patch } : it)),
      }));
    },
    [selectedItemId, commitLayout],
  );

  const handleItemMove = useCallback(
    (itemId, x, z) => {
      commitLayout((prev) => ({
        ...prev,
        items: prev.items.map((it) => (it.id === itemId ? { ...it, x, z } : it)),
      }));
    },
    [commitLayout],
  );

  const deleteSelected = useCallback(() => {
    if (!selectedItemId) return;
    commitLayout((prev) => ({
      ...prev,
      items: prev.items.filter((it) => it.id !== selectedItemId),
    }));
    setSelectedItemId(null);
  }, [selectedItemId, commitLayout]);

  const duplicateSelected = useCallback(() => {
    if (!selectedItem) return;
    const newId = makeItemId(selectedItem.type);
    const maxX = layout.roomWidth / 2 - 1.5;
    const maxZ = layout.roomDepth / 2 - 1.5;
    const copy = {
      ...selectedItem,
      id: newId,
      x: Math.min(maxX, Math.round((selectedItem.x + 1.5) * 2) / 2),
      z: Math.min(maxZ, Math.round((selectedItem.z + 1.5) * 2) / 2),
      label:
        selectedItem.type === 'round_table' || selectedItem.type === 'rect_table'
          ? nextTableLabel(layout.items)
          : selectedItem.type === 'chair_row'
            ? nextRowPrefix(layout.items)
            : `${selectedItem.label} 2`,
    };
    commitLayout((prev) => ({ ...prev, items: [...prev.items, copy] }));
    setSelectedItemId(newId);
  }, [selectedItem, layout.roomWidth, layout.roomDepth, layout.items, commitLayout]);

  const addElement = useCallback(
    (kind) => {
      const rw = layout.roomWidth;
      const rd = layout.roomDepth;
      let item;

      if (kind === 'chair_row') {
        const pos = findSpawnPosition(layout.items, rw, rd, 0.5);
        item = {
          id: makeItemId('row'),
          type: 'chair_row',
          x: pos.x,
          z: pos.z,
          rotation: 0,
          label: nextRowPrefix(layout.items),
          seatCount: 8,
          rowCount: 1,
          spacing: 0.9,
          tier: 'standard',
        };
      } else if (kind === 'seating_block') {
        const pos = findSpawnPosition(layout.items, rw, rd, 1.5);
        item = {
          id: makeItemId('block'),
          type: 'chair_row',
          x: pos.x,
          z: pos.z,
          rotation: 0,
          label: nextRowPrefix(layout.items),
          seatCount: 6,
          rowCount: 3,
          spacing: 0.9,
          tier: 'standard',
        };
      } else if (kind === 'chair') {
        const pos = findSpawnPosition(layout.items, rw, rd, 0);
        const idx = layout.items.filter((i) => i.type === 'chair').length + 1;
        item = {
          id: makeItemId('chair'),
          type: 'chair',
          x: pos.x,
          z: pos.z,
          rotation: 0,
          label: `S${idx}`,
          tier: 'standard',
        };
      } else if (kind === 'round_table') {
        const pos = findSpawnPosition(layout.items, rw, rd, 0.5);
        item = {
          id: makeItemId('rtable'),
          type: 'round_table',
          x: pos.x,
          z: pos.z,
          rotation: 0,
          label: nextTableLabel(layout.items),
          seatCount: 6,
          radius: 1.0,
          tier: 'standard',
        };
      } else if (kind === 'rect_table') {
        const pos = findSpawnPosition(layout.items, rw, rd, 0.5);
        item = {
          id: makeItemId('rect'),
          type: 'rect_table',
          x: pos.x,
          z: pos.z,
          rotation: 0,
          label: nextTableLabel(layout.items),
          seatCount: 6,
          width: 2.6,
          depth: 1.1,
          tier: 'standard',
        };
      } else if (kind === 'stage') {
        item = {
          id: makeItemId('stage'),
          type: 'stage',
          x: 0,
          z: Math.round((-rd / 2 + 2.4) * 2) / 2,
          rotation: 0,
          label: 'Main Stage',
          width: Math.min(12, Math.max(6, Math.round(rw * 0.45))),
          depth: 3.0,
        };
      } else {
        item = {
          id: makeItemId('desk'),
          type: 'desk',
          x: 0,
          z: Math.round((rd / 2 - 1.6) * 2) / 2,
          rotation: 0,
          label: 'Check-In Desk',
          width: 3.4,
          depth: 0.9,
        };
      }

      commitLayout((prev) => ({ ...prev, items: [...prev.items, item] }));
      setSelectedItemId(item.id);
      setRightOpen(true);
    },
    [layout.items, layout.roomWidth, layout.roomDepth, commitLayout],
  );

  const applyTemplate = useCallback(
    (template) => {
      const built = template.build();
      commitLayout((prev) => ({
        ...built,
        modelUrl: prev.modelUrl || '',
      }));
      setSelectedItemId(null);
      canvasRef.current?.setCameraPreset('iso');
      setActiveCam('iso');
    },
    [commitLayout],
  );

  const clearRoom = useCallback(() => {
    commitLayout((prev) => ({ ...prev, items: [] }));
    setSelectedItemId(null);
  }, [commitLayout]);

  const setCamera = useCallback((preset) => {
    setActiveCam(preset);
    canvasRef.current?.setCameraPreset(preset);
  }, []);

  // Keyboard shortcuts while studio is open
  useEffect(() => {
    if (!open) return undefined;
    function onKeyDown(e) {
      const tag = e.target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.target?.isContentEditable) return;

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        redo();
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        if (selectedItemId) setSelectedItemId(null);
        else onCancel?.();
        return;
      }
      if (!selectedItemId) return;

      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        deleteSelected();
      } else if (e.key.toLowerCase() === 'r') {
        e.preventDefault();
        const step = e.shiftKey ? 45 : 15;
        const current = layout.items.find((i) => i.id === selectedItemId);
        if (current) {
          const nextDeg = (radToDeg(current.rotation) + step) % 360;
          updateSelectedItem({ rotation: degToRad(nextDeg) });
        }
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, selectedItemId, layout.items, undo, redo, deleteSelected, updateSelectedItem, onCancel]);

  // Lock background page scroll while full-screen studio is open
  useEffect(() => {
    if (!open) return undefined;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [open]);

  if (!open) return null;

  const isBookable =
    selectedItem &&
    (selectedItem.type === 'chair_row' ||
      selectedItem.type === 'chair' ||
      selectedItem.type === 'round_table' ||
      selectedItem.type === 'rect_table');

  return createPortal(
    <div
      className="fixed inset-0 z-[100] flex h-dvh w-screen flex-col bg-background text-foreground"
      role="dialog"
      aria-modal="true"
      aria-label={`3D Venue Customizer for ${venueName}`}
    >
      {/* Top Studio Toolbar (56px) */}
      <header className="flex h-14 shrink-0 items-center justify-between gap-2 border-b border-border bg-card px-3 sm:px-4">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-cobalt/12 text-cobalt">
            <Box className="size-4" />
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="truncate font-display text-sm font-semibold sm:text-base">{venueName || 'New Venue'}</h1>
              <Badge variant="primary" className="num shrink-0 text-[11px]">
                {totalSeats} seat{totalSeats === 1 ? '' : 's'}
              </Badge>
            </div>
          </div>
        </div>

        {/* Center studio tools */}
        <div className="hidden items-center gap-1.5 lg:flex">
          <div className="inline-flex items-center rounded-lg border border-border bg-paper-sunk/40 p-0.5">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="size-7"
              onClick={undo}
              disabled={past.length === 0}
              title="Undo (Ctrl+Z)"
              aria-label="Undo"
            >
              <Undo2 className="size-3.5" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="size-7"
              onClick={redo}
              disabled={future.length === 0}
              title="Redo (Ctrl+Y)"
              aria-label="Redo"
            >
              <Redo2 className="size-3.5" />
            </Button>
          </div>

          <Button
            type="button"
            size="sm"
            variant={snapToGrid ? 'default' : 'outline'}
            className="h-8 gap-1.5 px-2.5 text-xs"
            onClick={() => setSnapToGrid((v) => !v)}
            aria-pressed={snapToGrid}
            title="Snap furniture to 0.5m grid while dragging"
          >
            <Magnet className="size-3.5" /> Snap 0.5m
          </Button>

          <div className="inline-flex items-center rounded-lg border border-border bg-paper-sunk/40 p-0.5" role="group" aria-label="Camera presets">
            {[
              { id: 'iso', label: '3D' },
              { id: 'top', label: 'Top' },
              { id: 'stage', label: 'Stage' },
            ].map((cam) => (
              <button
                key={cam.id}
                type="button"
                onClick={() => setCamera(cam.id)}
                className={cn(
                  'rounded-md px-2.5 py-1 text-xs transition-colors',
                  activeCam === cam.id
                    ? 'bg-card font-medium text-cobalt shadow-2xs'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                {cam.label}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setCamera('iso')}
              className="rounded-md px-2 py-1 text-xs text-muted-foreground hover:text-foreground"
              title="Reset camera view"
              aria-label="Reset camera"
            >
              <RotateCcw className="size-3.5" />
            </button>
          </div>

          {/* 3D Venue Shell Picker */}
          <label className="flex items-center gap-1.5 rounded-lg border border-border bg-paper-sunk/40 px-2.5 py-1 text-xs">
            <Layers className="size-3.5 text-muted-foreground" />
            <select
              value={layout.modelUrl || ''}
              onChange={(e) => commitLayout((prev) => ({ ...prev, modelUrl: e.target.value }))}
              className="max-w-36 bg-transparent text-xs font-medium text-foreground focus:outline-none"
              aria-label="3D Venue Model"
            >
              <option value="">Studio Hall (Built-in)</option>
              {models.map((m) => (
                <option key={m.url} value={m.url}>
                  {m.name}
                </option>
              ))}
            </select>
          </label>
        </div>

        {/* Right save/cancel actions */}
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={() => setSyncCapacity((v) => !v)}
            aria-pressed={syncCapacity}
            className={cn(
              'hidden items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] transition-colors xl:inline-flex',
              syncCapacity
                ? 'border-press/40 bg-press/10 font-medium text-press'
                : 'border-border bg-paper-sunk/40 text-muted-foreground hover:text-foreground',
            )}
            title={`Update venue capacity from ${venueCapacity} to ${totalSeats} seats on save`}
          >
            {syncCapacity && <Check className="size-3" />}
            Sync capacity ({totalSeats})
          </button>

          <Button type="button" variant="ghost" size="sm" onClick={onCancel} disabled={saving}>
            Cancel
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={saving}
            onClick={() => onSave?.({ layoutConfig: layout, syncCapacity, totalSeats })}
          >
            {saving ? <Loader2 className="size-3.5 animate-spin" /> : <Save className="size-3.5" />}
            {saving ? 'Saving…' : 'Save Layout'}
          </Button>
        </div>
      </header>

      {/* Main Studio Workspace */}
      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        {/* Left Floating Tool Palette */}
        <aside
          className={cn(
            'z-20 flex shrink-0 flex-col border-r border-border bg-card/95 backdrop-blur-xs transition-[width] duration-200',
            leftOpen ? 'w-60' : 'w-0 overflow-hidden border-r-0',
          )}
        >
          <div className="flex-1 overflow-y-auto p-3.5">
            <div className="flex items-center justify-between">
              <span className="num text-[10px] font-semibold tracking-[0.14em] text-muted-foreground uppercase">
                Add Furniture
              </span>
              <button
                type="button"
                onClick={() => setLeftOpen(false)}
                className="rounded p-1 text-muted-foreground hover:bg-paper-sunk hover:text-foreground"
                aria-label="Collapse tool palette"
              >
                <X className="size-3.5" />
              </button>
            </div>

            <div className="mt-2.5 grid gap-1.5">
              {[
                { kind: 'chair_row', label: 'Chair Row', meta: '1 × 8', icon: Rows3 },
                { kind: 'seating_block', label: 'Seating Block', meta: '3 × 6', icon: LayoutGrid },
                { kind: 'chair', label: 'Single Chair', meta: '1 seat', icon: Armchair },
                { kind: 'round_table', label: 'Round Table', meta: '6 seats', icon: Circle },
                { kind: 'rect_table', label: 'Rect Table', meta: '6 seats', icon: RectangleHorizontal },
                { kind: 'stage', label: 'Main Stage', meta: 'Platform', icon: Grid3X3 },
                { kind: 'desk', label: 'Check-In Desk', meta: 'Door prop', icon: Sparkles },
              ].map((tool) => {
                const Icon = tool.icon;
                return (
                  <button
                    key={tool.kind}
                    type="button"
                    onClick={() => addElement(tool.kind)}
                    className="group flex items-center justify-between rounded-lg border border-border bg-background/70 px-3 py-2 text-left text-xs transition-colors hover:border-cobalt/45 hover:bg-cobalt/[0.05]"
                  >
                    <span className="flex items-center gap-2 font-medium text-foreground group-hover:text-cobalt">
                      <Icon className="size-3.5 text-cobalt" />
                      + {tool.label}
                    </span>
                    <span className="num text-[10px] text-muted-foreground">{tool.meta}</span>
                  </button>
                );
              })}
            </div>

            {/* Starter Templates */}
            <div className="mt-5 border-t border-border pt-4">
              <div className="flex items-center justify-between">
                <span className="num text-[10px] font-semibold tracking-[0.14em] text-muted-foreground uppercase">
                  Starter Templates
                </span>
                <button
                  type="button"
                  onClick={clearRoom}
                  className="text-[11px] font-medium text-muted-foreground hover:text-destructive"
                >
                  Clear
                </button>
              </div>
              <div className="mt-2 grid gap-1.5">
                {STARTER_TEMPLATES.map((tpl) => (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => applyTemplate(tpl)}
                    className="rounded-lg border border-border bg-paper-sunk/35 px-3 py-2 text-left transition-colors hover:border-cobalt/45 hover:bg-card"
                  >
                    <div className="flex items-center justify-between text-xs font-semibold text-foreground">
                      <span>{tpl.label}</span>
                      <ChevronRight className="size-3 text-muted-foreground" />
                    </div>
                    <p className="mt-0.5 line-clamp-2 text-[10px] leading-snug text-muted-foreground">
                      {tpl.description}
                    </p>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </aside>

        {/* Center Full-Viewport 3D Canvas */}
        <div className="relative min-w-0 flex-1 bg-paper">
          <Venue3DCanvas
            ref={canvasRef}
            mode="editor"
            layout={layout}
            snapToGrid={snapToGrid}
            selectedItemId={selectedItemId}
            onItemSelect={setSelectedItemId}
            onItemMove={handleItemMove}
            className="size-full"
          />

          {/* Floating panel toggles when collapsed */}
          {!leftOpen && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setLeftOpen(true)}
              className="glass-dock absolute top-3 left-3 z-10 h-8 gap-1.5 text-xs"
            >
              <PanelLeft className="size-3.5" /> Tools
            </Button>
          )}
          {!rightOpen && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setRightOpen(true)}
              className="glass-dock absolute top-3 right-3 z-10 h-8 gap-1.5 text-xs"
            >
              Inspector <PanelRight className="size-3.5" />
            </Button>
          )}

          {/* Compact mobile camera bar */}
          <div className="glass-dock absolute top-3 left-1/2 z-10 flex -translate-x-1/2 items-center gap-1 rounded-full border px-1.5 py-1 lg:hidden">
            {['iso', 'top', 'stage'].map((cam) => (
              <button
                key={cam}
                type="button"
                onClick={() => setCamera(cam)}
                className={cn(
                  'rounded-full px-2.5 py-0.5 text-[11px] uppercase',
                  activeCam === cam ? 'bg-cobalt font-medium text-white' : 'text-muted-foreground',
                )}
              >
                {cam === 'iso' ? '3D' : cam}
              </button>
            ))}
          </div>

          {/* Bottom-center interactive controls hint */}
          <div className="glass-dock pointer-events-none absolute bottom-3 left-1/2 z-10 hidden -translate-x-1/2 items-center gap-2 rounded-full border px-3.5 py-1.5 text-[11px] text-muted-foreground shadow-xs sm:flex">
            <span>Click item to select</span>
            <span aria-hidden>·</span>
            <span>Drag selected item to move</span>
            <span aria-hidden>·</span>
            <span>Drag floor to orbit</span>
            <span aria-hidden>·</span>
            <span className="num text-foreground">R</span> rotate
            <span aria-hidden>·</span>
            <span className="num text-foreground">Del</span> remove
          </div>
        </div>

        {/* Right Slim Properties Inspector (280px) */}
        <aside
          className={cn(
            'z-20 flex shrink-0 flex-col border-l border-border bg-card/95 backdrop-blur-xs transition-[width] duration-200',
            rightOpen ? 'w-72' : 'w-0 overflow-hidden border-l-0',
          )}
        >
          <div className="flex-1 overflow-y-auto p-4">
            <div className="flex items-center justify-between border-b border-border pb-3">
              <span className="num text-[10px] font-semibold tracking-[0.14em] text-muted-foreground uppercase">
                {selectedItem ? 'Element Properties' : 'Room Properties'}
              </span>
              <button
                type="button"
                onClick={() => (selectedItem ? setSelectedItemId(null) : setRightOpen(false))}
                className="rounded p-1 text-muted-foreground hover:bg-paper-sunk hover:text-foreground"
                aria-label={selectedItem ? 'Deselect element' : 'Collapse inspector'}
              >
                <X className="size-3.5" />
              </button>
            </div>

            {selectedItem ? (
              <div className="mt-4 grid gap-4">
                <div className="flex items-center justify-between">
                  <Badge variant="outline" className="text-[11px] capitalize">
                    {selectedItem.type.replace('_', ' ')}
                  </Badge>
                  <span className="num text-[11px] text-muted-foreground">
                    ({selectedItem.x.toFixed(1)}m, {selectedItem.z.toFixed(1)}m)
                  </span>
                </div>

                {/* Label */}
                <div className="grid gap-1.5">
                  <Label htmlFor="prop-label" className="text-xs">
                    {selectedItem.type === 'chair_row' ? 'Row Prefix (e.g. A, VIP)' : 'Label'}
                  </Label>
                  <Input
                    id="prop-label"
                    value={selectedItem.label}
                    onChange={(e) => updateSelectedItem({ label: e.target.value })}
                    className="h-8 text-xs"
                  />
                </div>

                {/* Tier Toggle for bookable seating */}
                {isBookable && (
                  <div className="grid gap-1.5">
                    <Label className="text-xs">Seating Tier</Label>
                    <div className="grid grid-cols-2 gap-1.5">
                      {[
                        { id: 'standard', label: 'Standard', dot: 'bg-cobalt' },
                        { id: 'vip', label: 'VIP', dot: 'bg-apricot' },
                      ].map((tier) => (
                        <button
                          key={tier.id}
                          type="button"
                          onClick={() => updateSelectedItem({ tier: tier.id })}
                          className={cn(
                            'flex items-center justify-center gap-1.5 rounded-lg border py-1.5 text-xs transition-colors',
                            selectedItem.tier === tier.id
                              ? tier.id === 'vip'
                                ? 'border-apricot bg-apricot/12 font-semibold text-apricot'
                                : 'border-cobalt bg-cobalt/12 font-semibold text-cobalt'
                              : 'border-border bg-background text-muted-foreground hover:text-foreground',
                          )}
                        >
                          <span className={cn('size-2 rounded-full', tier.dot)} />
                          {tier.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Chair Row Controls */}
                {selectedItem.type === 'chair_row' && (
                  <>
                    <div className="grid grid-cols-2 gap-2.5">
                      <div className="grid gap-1">
                        <Label htmlFor="prop-seats" className="text-xs">Chairs / Row</Label>
                        <Input
                          id="prop-seats"
                          type="number"
                          min={1}
                          max={24}
                          value={selectedItem.seatCount}
                          onChange={(e) =>
                            updateSelectedItem({ seatCount: Math.max(1, Math.min(24, Number(e.target.value) || 1)) })
                          }
                          className="num h-8 text-xs"
                        />
                      </div>
                      <div className="grid gap-1">
                        <Label htmlFor="prop-rows" className="text-xs">Rows</Label>
                        <Input
                          id="prop-rows"
                          type="number"
                          min={1}
                          max={12}
                          value={selectedItem.rowCount}
                          onChange={(e) =>
                            updateSelectedItem({ rowCount: Math.max(1, Math.min(12, Number(e.target.value) || 1)) })
                          }
                          className="num h-8 text-xs"
                        />
                      </div>
                    </div>

                    <div className="grid gap-1.5">
                      <div className="flex items-center justify-between text-xs">
                        <Label htmlFor="prop-spacing" className="text-xs">Seat Spacing</Label>
                        <span className="num text-muted-foreground">{Number(selectedItem.spacing || 0.9).toFixed(2)}m</span>
                      </div>
                      <input
                        id="prop-spacing"
                        type="range"
                        min={0.7}
                        max={1.5}
                        step={0.05}
                        value={selectedItem.spacing || 0.9}
                        onChange={(e) => updateSelectedItem({ spacing: Number(e.target.value) })}
                        className="w-full accent-[var(--cobalt)]"
                      />
                    </div>
                  </>
                )}

                {/* Round Table Controls */}
                {selectedItem.type === 'round_table' && (
                  <>
                    <div className="grid gap-1.5">
                      <div className="flex items-center justify-between text-xs">
                        <Label htmlFor="prop-rt-seats" className="text-xs">Chairs Around Table</Label>
                        <span className="num font-medium">{selectedItem.seatCount}</span>
                      </div>
                      <input
                        id="prop-rt-seats"
                        type="range"
                        min={2}
                        max={12}
                        step={1}
                        value={selectedItem.seatCount}
                        onChange={(e) => updateSelectedItem({ seatCount: Number(e.target.value) })}
                        className="w-full accent-[var(--cobalt)]"
                      />
                    </div>
                    <div className="grid gap-1.5">
                      <div className="flex items-center justify-between text-xs">
                        <Label htmlFor="prop-rt-rad" className="text-xs">Table Radius</Label>
                        <span className="num text-muted-foreground">{Number(selectedItem.radius || 1).toFixed(1)}m</span>
                      </div>
                      <input
                        id="prop-rt-rad"
                        type="range"
                        min={0.7}
                        max={2.0}
                        step={0.1}
                        value={selectedItem.radius || 1.0}
                        onChange={(e) => updateSelectedItem({ radius: Number(e.target.value) })}
                        className="w-full accent-[var(--cobalt)]"
                      />
                    </div>
                  </>
                )}

                {/* Rect Table Controls */}
                {selectedItem.type === 'rect_table' && (
                  <>
                    <div className="grid gap-1.5">
                      <div className="flex items-center justify-between text-xs">
                        <Label htmlFor="prop-rect-seats" className="text-xs">Total Chairs</Label>
                        <span className="num font-medium">{selectedItem.seatCount}</span>
                      </div>
                      <input
                        id="prop-rect-seats"
                        type="range"
                        min={2}
                        max={12}
                        step={1}
                        value={selectedItem.seatCount}
                        onChange={(e) => updateSelectedItem({ seatCount: Number(e.target.value) })}
                        className="w-full accent-[var(--cobalt)]"
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-2.5">
                      <div className="grid gap-1">
                        <Label htmlFor="prop-rect-w" className="text-xs">Width (m)</Label>
                        <Input
                          id="prop-rect-w"
                          type="number"
                          step="0.2"
                          min={1.4}
                          max={5}
                          value={selectedItem.width}
                          onChange={(e) =>
                            updateSelectedItem({ width: Math.max(1.4, Math.min(5, Number(e.target.value) || 2.6)) })
                          }
                          className="num h-8 text-xs"
                        />
                      </div>
                      <div className="grid gap-1">
                        <Label htmlFor="prop-rect-d" className="text-xs">Depth (m)</Label>
                        <Input
                          id="prop-rect-d"
                          type="number"
                          step="0.1"
                          min={0.8}
                          max={2}
                          value={selectedItem.depth}
                          onChange={(e) =>
                            updateSelectedItem({ depth: Math.max(0.8, Math.min(2, Number(e.target.value) || 1.1)) })
                          }
                          className="num h-8 text-xs"
                        />
                      </div>
                    </div>
                  </>
                )}

                {/* Stage or Desk Dimensions */}
                {(selectedItem.type === 'stage' || selectedItem.type === 'desk') && (
                  <div className="grid grid-cols-2 gap-2.5">
                    <div className="grid gap-1">
                      <Label htmlFor="prop-box-w" className="text-xs">Width (m)</Label>
                      <Input
                        id="prop-box-w"
                        type="number"
                        step="0.5"
                        min={1.4}
                        max={22}
                        value={selectedItem.width}
                        onChange={(e) =>
                          updateSelectedItem({ width: Math.max(1.4, Math.min(22, Number(e.target.value) || 3)) })
                        }
                        className="num h-8 text-xs"
                      />
                    </div>
                    <div className="grid gap-1">
                      <Label htmlFor="prop-box-d" className="text-xs">Depth (m)</Label>
                      <Input
                        id="prop-box-d"
                        type="number"
                        step="0.2"
                        min={0.6}
                        max={10}
                        value={selectedItem.depth}
                        onChange={(e) =>
                          updateSelectedItem({ depth: Math.max(0.6, Math.min(10, Number(e.target.value) || 1.2)) })
                        }
                        className="num h-8 text-xs"
                      />
                    </div>
                  </div>
                )}

                {/* Rotation Slider + Quick Nudges */}
                <div className="grid gap-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <Label htmlFor="prop-rot" className="text-xs">Rotation</Label>
                    <span className="num font-medium">{radToDeg(selectedItem.rotation)}°</span>
                  </div>
                  <input
                    id="prop-rot"
                    type="range"
                    min={0}
                    max={355}
                    step={5}
                    value={radToDeg(selectedItem.rotation)}
                    onChange={(e) => updateSelectedItem({ rotation: degToRad(Number(e.target.value)) })}
                    className="w-full accent-[var(--cobalt)]"
                  />
                  <div className="grid grid-cols-2 gap-1.5">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-7 text-xs"
                      onClick={() => updateSelectedItem({ rotation: degToRad(radToDeg(selectedItem.rotation) - 15) })}
                    >
                      <RotateCcw className="size-3" /> -15°
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-7 text-xs"
                      onClick={() => updateSelectedItem({ rotation: degToRad(radToDeg(selectedItem.rotation) + 15) })}
                    >
                      <RotateCw className="size-3" /> +15°
                    </Button>
                  </div>
                </div>

                {/* Duplicate & Delete */}
                <div className="grid grid-cols-2 gap-2 border-t border-border pt-3">
                  <Button type="button" size="sm" variant="outline" onClick={duplicateSelected}>
                    <Copy className="size-3.5" /> Duplicate
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="border-destructive/30 text-destructive hover:bg-destructive/10 hover:text-destructive"
                    onClick={deleteSelected}
                  >
                    <Trash2 className="size-3.5" /> Delete
                  </Button>
                </div>
              </div>
            ) : (
              <div className="mt-4 grid gap-4">
                <p className="text-xs text-muted-foreground">
                  Click any chair row, table, stage, or desk in the 3D scene to edit or drag it across the floor.
                </p>

                {/* Room Dimensions */}
                <div className="grid gap-3 rounded-xl border border-border bg-paper-sunk/40 p-3">
                  <span className="text-xs font-semibold text-foreground">Room Footprint</span>
                  <div className="grid gap-1.5">
                    <div className="flex justify-between text-xs">
                      <span className="text-muted-foreground">Width</span>
                      <span className="num font-medium">{layout.roomWidth} m</span>
                    </div>
                    <input
                      type="range"
                      min={12}
                      max={48}
                      step={2}
                      value={layout.roomWidth}
                      onChange={(e) => commitLayout((prev) => ({ ...prev, roomWidth: Number(e.target.value) }))}
                      className="w-full accent-[var(--cobalt)]"
                    />
                  </div>
                  <div className="grid gap-1.5">
                    <div className="flex justify-between text-xs">
                      <span className="text-muted-foreground">Depth</span>
                      <span className="num font-medium">{layout.roomDepth} m</span>
                    </div>
                    <input
                      type="range"
                      min={12}
                      max={44}
                      step={2}
                      value={layout.roomDepth}
                      onChange={(e) => commitLayout((prev) => ({ ...prev, roomDepth: Number(e.target.value) }))}
                      className="w-full accent-[var(--cobalt)]"
                    />
                  </div>
                </div>

                {/* Live Seating Breakdown */}
                <div className="grid gap-2 rounded-xl border border-border bg-paper-sunk/40 p-3 text-xs">
                  <span className="font-semibold text-foreground">Seating Summary</span>
                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-1.5 text-muted-foreground">
                      <span className="size-2 rounded-full bg-cobalt" /> Standard Seats
                    </span>
                    <span className="num font-semibold">{standardSeats}</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-1.5 text-muted-foreground">
                      <span className="size-2 rounded-full bg-apricot" /> VIP Seats
                    </span>
                    <span className="num font-semibold">{vipSeats}</span>
                  </div>
                  <div className="flex items-center justify-between border-t border-border pt-2">
                    <span className="font-medium text-foreground">Total Bookable</span>
                    <span className="num font-semibold text-cobalt">{totalSeats}</span>
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                    <span>Placed Elements</span>
                    <span className="num">{layout.items.length}</span>
                  </div>
                </div>

                {/* Custom GLB Shell Drop-In Guide */}
                <div className="rounded-xl border border-dashed border-border bg-background/60 p-3 text-[11px] leading-relaxed text-muted-foreground">
                  <div className="font-medium text-foreground">Custom 3D Venue Models</div>
                  Drop any <code className="font-mono text-foreground">.glb</code> or{' '}
                  <code className="font-mono text-foreground">.gltf</code> room shell into{' '}
                  <code className="font-mono text-foreground">client/public/venues/</code> and choose it in the top
                  toolbar.
                </div>
              </div>
            )}
          </div>
        </aside>
      </div>
    </div>,
    document.body,
  );
}
