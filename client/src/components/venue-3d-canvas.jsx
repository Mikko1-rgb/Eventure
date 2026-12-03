import { useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

import { expandVenueLayout, getItemFootprint } from '@/lib/venue-layout';
import { cn } from '@/lib/utils';

// Eventure palette colors for Three.js materials & instanced seats
const COLOR_PAPER = new THREE.Color('#f2f0e9');
const COLOR_COBALT = new THREE.Color('#2b3fe0');
const COLOR_COBALT_HOVER = new THREE.Color('#4d60ff');
const COLOR_VIP = new THREE.Color('#d9781f');
const COLOR_VIP_HOVER = new THREE.Color('#f0913a');
const COLOR_SELECTED = new THREE.Color('#0d6b52');
const COLOR_SELECTED_HOVER = new THREE.Color('#138a6b');
const COLOR_TAKEN = new THREE.Color('#b8b4aa');
const COLOR_ORG_OPEN = new THREE.Color('#e3dfd3');
const COLOR_ORG_OPEN_HOVER = new THREE.Color('#cfc9ba');
const COLOR_ORG_OPEN_VIP = new THREE.Color('#f2d4b3');
const COLOR_ORG_OPEN_VIP_HOVER = new THREE.Color('#e6bc8a');
const COLOR_TABLE = new THREE.Color('#e6e1d3');
const COLOR_TABLE_VIP = new THREE.Color('#f3dfc8');
const COLOR_TABLE_SEL = new THREE.Color('#b7ded1');
const COLOR_STAGE = new THREE.Color('#17161b');
const COLOR_STAGE_SEL = new THREE.Color('#0d6b52');
const COLOR_DESK = new THREE.Color('#2b3fe0');

// Cache loaded .glb/.gltf models across modal re-opens
const gltfModelCache = new Map();
const gltfLoader = new GLTFLoader();

function loadCachedGltf(url) {
  if (!gltfModelCache.has(url)) {
    gltfModelCache.set(
      url,
      new Promise((resolve, reject) => {
        gltfLoader.load(
          url,
          (gltf) => resolve(gltf.scene),
          undefined,
          (err) => {
            gltfModelCache.delete(url);
            reject(err);
          },
        );
      }),
    );
  }
  return gltfModelCache.get(url);
}

// --- Merged procedural studio furniture geometries (1 draw call each) -------

function mergeParts(parts) {
  const normalized = parts.map((g) => (g.index ? g.toNonIndexed() : g));
  const merged = mergeGeometries(normalized, false);
  parts.forEach((g) => g.dispose());
  normalized.forEach((g) => g.dispose());
  merged.computeVertexNormals();
  return merged;
}

function createChairGeometry() {
  const parts = [];
  const base = new THREE.BoxGeometry(0.42, 0.05, 0.38);
  base.translate(0, 0.025, 0);
  parts.push(base);

  const post = new THREE.CylinderGeometry(0.05, 0.065, 0.34, 8);
  post.translate(0, 0.2, 0);
  parts.push(post);

  const cushion = new THREE.BoxGeometry(0.52, 0.1, 0.48);
  cushion.translate(0, 0.42, 0.02);
  parts.push(cushion);

  const backrest = new THREE.BoxGeometry(0.5, 0.52, 0.09);
  backrest.rotateX(-0.14);
  backrest.translate(0, 0.7, -0.2);
  parts.push(backrest);

  const bolster = new THREE.CylinderGeometry(0.048, 0.048, 0.48, 8);
  bolster.rotateZ(Math.PI / 2);
  bolster.translate(0, 0.96, -0.24);
  parts.push(bolster);

  for (const side of [-1, 1]) {
    const armPost = new THREE.BoxGeometry(0.045, 0.24, 0.07);
    armPost.translate(side * 0.27, 0.5, -0.05);
    parts.push(armPost);

    const armTop = new THREE.BoxGeometry(0.06, 0.045, 0.38);
    armTop.translate(side * 0.27, 0.62, 0.01);
    parts.push(armTop);
  }
  return mergeParts(parts);
}

function createRoundTableGeometry() {
  const parts = [];
  const foot = new THREE.CylinderGeometry(0.42, 0.48, 0.05, 16);
  foot.translate(0, 0.025, 0);
  parts.push(foot);

  const stem = new THREE.CylinderGeometry(0.09, 0.11, 0.7, 12);
  stem.translate(0, 0.38, 0);
  parts.push(stem);

  const top = new THREE.CylinderGeometry(1.0, 1.0, 0.07, 24);
  top.translate(0, 0.74, 0);
  parts.push(top);

  return mergeParts(parts);
}

function createRectTableGeometry() {
  const parts = [];
  const top = new THREE.BoxGeometry(1.0, 0.07, 1.0);
  top.translate(0, 0.74, 0);
  parts.push(top);

  for (const sx of [-0.42, 0.42]) {
    for (const sz of [-0.38, 0.38]) {
      const leg = new THREE.BoxGeometry(0.05, 0.72, 0.05);
      leg.translate(sx, 0.36, sz);
      parts.push(leg);
    }
  }
  return mergeParts(parts);
}

function supportsWebGL() {
  try {
    const canvas = document.createElement('canvas');
    return Boolean(window.WebGLRenderingContext && (canvas.getContext('webgl2') || canvas.getContext('webgl')));
  } catch {
    return false;
  }
}

function disposeObject3D(root) {
  root.traverse((obj) => {
    if (obj.geometry) obj.geometry.dispose();
    if (obj.material) {
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      mats.forEach((m) => m?.dispose?.());
    }
  });
}

// --- Imperative Zero-Lag Three.js Studio Engine -----------------------------

class Venue3DEngine {
  constructor(container, callbacks) {
    this.container = container;
    this.callbacks = callbacks;
    this.disposed = false;
    this.rafId = 0;
    this.needsRender = false;
    this.cameraTween = null;

    // State synced from React without tearing down WebGL context
    this.mode = 'attendee';
    this.snapToGrid = true;
    this.expanded = null;
    this.takenSet = new Set();
    this.assignmentMap = new Map();
    this.ownBookedSeatId = null;
    this.selectedSeatId = null;
    this.selectedItemId = null;
    this.hoveredSeatId = null;
    this.hoveredItemId = null;
    this.currentModelUrl = null;
    this.currentRoomKey = '';

    // Dragging state (editor mode)
    this.dragState = null;
    this.pointerDownPos = null;
    this.raycaster = new THREE.Raycaster();
    this.ndc = new THREE.Vector2();
    this.groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

    // Lookup tables for O(1) raycast resolution
    this.interactiveMeshes = [];
    this.chairMesh = null;
    this.roundTableMesh = null;
    this.rectTableMesh = null;
    this.stageMesh = null;
    this.deskMesh = null;
    this.seatMeta = [];
    this.roundTableMeta = [];
    this.rectTableMeta = [];
    this.stageMeta = [];
    this.deskMeta = [];

    // Scene & Renderer
    this.scene = new THREE.Scene();
    this.scene.background = COLOR_PAPER.clone();

    const width = Math.max(200, container.clientWidth);
    const height = Math.max(200, container.clientHeight);
    this.camera = new THREE.PerspectiveCamera(44, width / height, 0.2, 220);
    this.camera.position.set(16, 15, 19);

    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    this.renderer.setSize(width, height, false);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    container.appendChild(this.renderer.domElement);

    // Clean studio lighting (zero heavy shadow maps)
    const hemi = new THREE.HemisphereLight('#fbfaf6', '#d4cfc2', 1.38);
    this.scene.add(hemi);

    const keyLight = new THREE.DirectionalLight('#ffffff', 1.15);
    keyLight.position.set(18, 28, 16);
    this.scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight('#f6ead8', 0.48);
    fillLight.position.set(-16, 14, -14);
    this.scene.add(fillLight);

    // Groups
    this.shellGroup = new THREE.Group();
    this.furnitureGroup = new THREE.Group();
    this.scene.add(this.shellGroup);
    this.scene.add(this.furnitureGroup);

    // Reusable base geometries & matte studio materials
    this.chairGeo = createChairGeometry();
    this.roundTableGeo = createRoundTableGeometry();
    this.rectTableGeo = createRectTableGeometry();
    this.boxGeo = new THREE.BoxGeometry(1, 1, 1);

    this.chairMat = new THREE.MeshStandardMaterial({ roughness: 0.62, metalness: 0.05 });
    this.tableMat = new THREE.MeshStandardMaterial({ roughness: 0.72, metalness: 0.04 });
    this.stageMat = new THREE.MeshStandardMaterial({ roughness: 0.78, metalness: 0.06 });
    this.deskMat = new THREE.MeshStandardMaterial({ roughness: 0.65, metalness: 0.06 });

    // Selection ring on floor (editor item / attendee selected seat)
    this.selectionRingGeo = new THREE.RingGeometry(0.45, 0.56, 36);
    this.selectionRingGeo.rotateX(-Math.PI / 2);
    this.selectionRingMat = new THREE.MeshBasicMaterial({ color: '#0d6b52', side: THREE.DoubleSide });
    this.selectionRing = new THREE.Mesh(this.selectionRingGeo, this.selectionRingMat);
    this.selectionRing.position.y = 0.03;
    this.selectionRing.visible = false;
    this.scene.add(this.selectionRing);

    // OrbitControls with damping + on-demand render triggering
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.09;
    this.controls.maxPolarAngle = Math.PI * 0.47;
    this.controls.minDistance = 4;
    this.controls.maxDistance = 58;
    this.controls.target.set(0, 0.4, 0);
    this.controls.addEventListener('change', () => this.requestRender());

    // Bind events
    this.onPointerDown = this.handlePointerDown.bind(this);
    this.onPointerMove = this.handlePointerMove.bind(this);
    this.onPointerUp = this.handlePointerUp.bind(this);
    this.onPointerLeave = this.handlePointerLeave.bind(this);

    const dom = this.renderer.domElement;
    dom.addEventListener('pointerdown', this.onPointerDown);
    dom.addEventListener('pointermove', this.onPointerMove);
    dom.addEventListener('pointerup', this.onPointerUp);
    dom.addEventListener('pointercancel', this.onPointerUp);
    dom.addEventListener('pointerleave', this.onPointerLeave);

    this.resizeRaf = 0;
    this.ro = new ResizeObserver(() => {
      cancelAnimationFrame(this.resizeRaf);
      this.resizeRaf = requestAnimationFrame(() => this.handleResize());
    });
    this.ro.observe(container);

    this.lastCamPos = new THREE.Vector3();
    this.lastTarget = new THREE.Vector3();
    this.requestRender();
  }

  handleResize() {
    if (this.disposed) return;
    const width = Math.max(120, this.container.clientWidth);
    const height = Math.max(120, this.container.clientHeight);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height, false);
    this.requestRender();
  }

  requestRender() {
    if (this.disposed) return;
    this.needsRender = true;
    if (!this.rafId) {
      this.rafId = requestAnimationFrame(() => this.tick());
    }
  }

  tick() {
    this.rafId = 0;
    if (this.disposed) return;

    let keepGoing = false;

    if (this.cameraTween) {
      const t = this.cameraTween;
      this.camera.position.lerp(t.pos, 0.16);
      this.controls.target.lerp(t.target, 0.16);
      if (this.camera.position.distanceTo(t.pos) < 0.04 && this.controls.target.distanceTo(t.target) < 0.04) {
        this.camera.position.copy(t.pos);
        this.controls.target.copy(t.target);
        this.cameraTween = null;
      } else {
        keepGoing = true;
      }
    }

    this.lastCamPos.copy(this.camera.position);
    this.lastTarget.copy(this.controls.target);
    this.controls.update();

    const moved =
      this.lastCamPos.distanceToSquared(this.camera.position) > 1e-6 ||
      this.lastTarget.distanceToSquared(this.controls.target) > 1e-6;
    if (moved) keepGoing = true;

    if (this.needsRender || moved || keepGoing) {
      this.renderer.render(this.scene, this.camera);
      this.needsRender = false;
    }

    if (keepGoing) {
      this.rafId = requestAnimationFrame(() => this.tick());
    }
  }

  setCameraPreset(presetId) {
    const rw = this.expanded?.layout?.roomWidth ?? 22;
    const rd = this.expanded?.layout?.roomDepth ?? 18;
    const span = Math.max(rw, rd);

    if (presetId === 'top') {
      this.cameraTween = {
        pos: new THREE.Vector3(0, span * 1.18, 0.01),
        target: new THREE.Vector3(0, 0, 0),
      };
    } else if (presetId === 'stage') {
      this.cameraTween = {
        pos: new THREE.Vector3(0, 4.2, rd * 0.52),
        target: new THREE.Vector3(0, 1.0, -rd * 0.34),
      };
    } else {
      // Isometric / Reset
      this.cameraTween = {
        pos: new THREE.Vector3(span * 0.72, span * 0.64, span * 0.82),
        target: new THREE.Vector3(0, 0.3, 0),
      };
    }
    this.requestRender();
  }

  buildProceduralShell(roomW, roomD) {
    while (this.shellGroup.children.length > 0) {
      const child = this.shellGroup.children[0];
      this.shellGroup.remove(child);
      disposeObject3D(child);
    }

    // Raised warm paper-stock floor slab
    const floorGeo = new THREE.BoxGeometry(roomW, 0.16, roomD);
    const floorMat = new THREE.MeshStandardMaterial({ color: '#fbfaf6', roughness: 0.92, metalness: 0 });
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.position.set(0, -0.08, 0);
    this.shellGroup.add(floor);

    // Subtle 1m blueprint grid
    const gridSize = Math.max(roomW, roomD);
    const grid = new THREE.GridHelper(gridSize, Math.round(gridSize), '#cfc9ba', '#e3dfd3');
    grid.scale.set(roomW / gridSize, 1, roomD / gridSize);
    grid.position.y = 0.005;
    this.shellGroup.add(grid);

    // Crisp architectural perimeter ink border
    const borderGeo = new THREE.EdgesGeometry(floorGeo);
    const borderMat = new THREE.LineBasicMaterial({ color: '#17161b', transparent: true, opacity: 0.32 });
    const border = new THREE.LineSegments(borderGeo, borderMat);
    border.position.set(0, -0.08, 0);
    this.shellGroup.add(border);

    // Translucent cutaway back & left walls (open view from isometric front-right)
    const wallH = 3.8;
    const wallMat = new THREE.MeshStandardMaterial({
      color: '#e9e6db',
      transparent: true,
      opacity: 0.52,
      roughness: 0.95,
      side: THREE.DoubleSide,
    });
    const backWall = new THREE.Mesh(new THREE.PlaneGeometry(roomW, wallH), wallMat);
    backWall.position.set(0, wallH / 2, -roomD / 2);
    this.shellGroup.add(backWall);

    const leftWall = new THREE.Mesh(new THREE.PlaneGeometry(roomD, wallH), wallMat);
    leftWall.rotation.y = Math.PI / 2;
    leftWall.position.set(-roomW / 2, wallH / 2, 0);
    this.shellGroup.add(leftWall);

    // Entrance threshold bar on +Z wall edge
    const entryGeo = new THREE.BoxGeometry(3.2, 0.03, 0.22);
    const entryMat = new THREE.MeshBasicMaterial({ color: '#2b3fe0' });
    const entry = new THREE.Mesh(entryGeo, entryMat);
    entry.position.set(0, 0.015, roomD / 2 - 0.14);
    this.shellGroup.add(entry);

    this.requestRender();
  }

  async syncShell(modelUrl, roomW, roomD) {
    const key = `${modelUrl || 'procedural'}:${roomW}x${roomD}`;
    if (this.currentRoomKey === key) return;
    this.currentRoomKey = key;

    if (!modelUrl) {
      this.buildProceduralShell(roomW, roomD);
      return;
    }

    // Show clean procedural floor immediately while GLB streams in
    this.buildProceduralShell(roomW, roomD);

    try {
      const source = await loadCachedGltf(modelUrl);
      if (this.disposed || this.currentRoomKey !== key) return;

      const clone = source.clone(true);
      const box = new THREE.Box3().setFromObject(clone);
      const size = box.getSize(new THREE.Vector3());
      const maxDim = Math.max(size.x, size.z, 1);
      const targetSpan = Math.max(roomW, roomD) * 1.15;
      const scale = targetSpan / maxDim;
      clone.scale.setScalar(scale);

      const scaledBox = new THREE.Box3().setFromObject(clone);
      const center = scaledBox.getCenter(new THREE.Vector3());
      clone.position.set(-center.x, -scaledBox.min.y, -center.z);

      this.shellGroup.add(clone);
      this.requestRender();
    } catch {
      // Keep clean procedural studio hall if custom GLB fails to load
    }
  }

  syncData({ layout, mode, snapToGrid, takenSeats, seatAssignments, ownBookedSeatId, selectedSeatId, selectedItemId }) {
    this.mode = mode;
    this.snapToGrid = snapToGrid;
    this.takenSet = new Set(takenSeats ?? []);
    this.assignmentMap = new Map((seatAssignments ?? []).map((a) => [a.seatId, a]));
    this.ownBookedSeatId = ownBookedSeatId ?? null;
    this.selectedSeatId = selectedSeatId ?? null;
    this.selectedItemId = selectedItemId ?? null;

    const expanded = expandVenueLayout(layout);
    this.expanded = expanded;

    this.syncShell(expanded.layout.modelUrl, expanded.layout.roomWidth, expanded.layout.roomDepth);
    this.rebuildFurniture(expanded);
    this.updateSelectionRing();
    this.requestRender();
  }

  rebuildFurniture(expanded) {
    // Clear existing InstancedMeshes (keep shared base geometries & materials alive)
    while (this.furnitureGroup.children.length > 0) {
      const mesh = this.furnitureGroup.children[0];
      this.furnitureGroup.remove(mesh);
      mesh.dispose?.();
    }
    this.interactiveMeshes = [];
    this.chairMesh = null;
    this.roundTableMesh = null;
    this.rectTableMesh = null;
    this.stageMesh = null;
    this.deskMesh = null;

    const dummy = new THREE.Object3D();

    // 1. Chairs InstancedMesh
    this.seatMeta = expanded.seats;
    if (expanded.seats.length > 0) {
      const mesh = new THREE.InstancedMesh(this.chairGeo, this.chairMat, expanded.seats.length);
      mesh.userData = { kind: 'seat' };
      expanded.seats.forEach((seat, idx) => {
        const isSel =
          ((this.mode === 'attendee' || this.mode === 'organizer') && this.selectedSeatId === seat.seatId) ||
          (this.mode === 'attendee' && this.ownBookedSeatId === seat.seatId) ||
          (this.mode === 'editor' && this.selectedItemId === seat.itemId);
        dummy.position.set(seat.x, isSel ? 0.08 : 0, seat.z);
        dummy.rotation.set(0, seat.rotationY, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        mesh.setMatrixAt(idx, dummy.matrix);
      });
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
      this.chairMesh = mesh;
      this.furnitureGroup.add(mesh);
      this.interactiveMeshes.push(mesh);
    }

    // 2. Round Tables InstancedMesh
    this.roundTableMeta = expanded.tables.filter((t) => t.kind === 'round');
    if (this.roundTableMeta.length > 0) {
      const mesh = new THREE.InstancedMesh(this.roundTableGeo, this.tableMat, this.roundTableMeta.length);
      mesh.userData = { kind: 'round_table' };
      this.roundTableMeta.forEach((t, idx) => {
        dummy.position.set(t.x, 0, t.z);
        dummy.rotation.set(0, t.rotationY, 0);
        dummy.scale.set(t.radius, 1, t.radius);
        dummy.updateMatrix();
        mesh.setMatrixAt(idx, dummy.matrix);
      });
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
      this.roundTableMesh = mesh;
      this.furnitureGroup.add(mesh);
      if (this.mode === 'editor') this.interactiveMeshes.push(mesh);
    }

    // 3. Rect Tables InstancedMesh
    this.rectTableMeta = expanded.tables.filter((t) => t.kind === 'rect');
    if (this.rectTableMeta.length > 0) {
      const mesh = new THREE.InstancedMesh(this.rectTableGeo, this.tableMat, this.rectTableMeta.length);
      mesh.userData = { kind: 'rect_table' };
      this.rectTableMeta.forEach((t, idx) => {
        dummy.position.set(t.x, 0, t.z);
        dummy.rotation.set(0, t.rotationY, 0);
        dummy.scale.set(t.width, 1, t.depth);
        dummy.updateMatrix();
        mesh.setMatrixAt(idx, dummy.matrix);
      });
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
      this.rectTableMesh = mesh;
      this.furnitureGroup.add(mesh);
      if (this.mode === 'editor') this.interactiveMeshes.push(mesh);
    }

    // 4. Stages InstancedMesh
    this.stageMeta = expanded.stages;
    if (this.stageMeta.length > 0) {
      const mesh = new THREE.InstancedMesh(this.boxGeo, this.stageMat, this.stageMeta.length);
      mesh.userData = { kind: 'stage' };
      this.stageMeta.forEach((st, idx) => {
        dummy.position.set(st.x, 0.42, st.z);
        dummy.rotation.set(0, st.rotationY, 0);
        dummy.scale.set(st.width, 0.84, st.depth);
        dummy.updateMatrix();
        mesh.setMatrixAt(idx, dummy.matrix);
      });
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
      this.stageMesh = mesh;
      this.furnitureGroup.add(mesh);
      if (this.mode === 'editor') this.interactiveMeshes.push(mesh);
    }

    // 5. Desks InstancedMesh
    this.deskMeta = expanded.desks;
    if (this.deskMeta.length > 0) {
      const mesh = new THREE.InstancedMesh(this.boxGeo, this.deskMat, this.deskMeta.length);
      mesh.userData = { kind: 'desk' };
      this.deskMeta.forEach((dk, idx) => {
        dummy.position.set(dk.x, 0.48, dk.z);
        dummy.rotation.set(0, dk.rotationY, 0);
        dummy.scale.set(dk.width, 0.96, dk.depth);
        dummy.updateMatrix();
        mesh.setMatrixAt(idx, dummy.matrix);
      });
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
      this.deskMesh = mesh;
      this.furnitureGroup.add(mesh);
      if (this.mode === 'editor') this.interactiveMeshes.push(mesh);
    }

    this.refreshColors();
  }

  refreshColors() {
    if (this.chairMesh) {
      this.seatMeta.forEach((seat, idx) => {
        let col;
        if (this.mode === 'organizer') {
          const assigned = this.assignmentMap.get(seat.seatId);
          const isHover = this.hoveredSeatId === seat.seatId;
          if (assigned) {
            if (assigned.status === 'checked_in' || assigned.checkedInAt) {
              col = isHover ? COLOR_SELECTED_HOVER : COLOR_SELECTED;
            } else {
              col = isHover ? COLOR_COBALT_HOVER : COLOR_COBALT;
            }
          } else if (seat.tier === 'vip') {
            col = isHover ? COLOR_ORG_OPEN_VIP_HOVER : COLOR_ORG_OPEN_VIP;
          } else {
            col = isHover ? COLOR_ORG_OPEN_HOVER : COLOR_ORG_OPEN;
          }
        } else if (this.mode === 'attendee') {
          if (this.ownBookedSeatId && this.ownBookedSeatId === seat.seatId) {
            col = COLOR_SELECTED;
          } else if (this.takenSet.has(seat.seatId)) {
            col = COLOR_TAKEN;
          } else if (this.selectedSeatId === seat.seatId) {
            col = COLOR_SELECTED;
          } else if (this.hoveredSeatId === seat.seatId) {
            col = seat.tier === 'vip' ? COLOR_VIP_HOVER : COLOR_COBALT_HOVER;
          } else {
            col = seat.tier === 'vip' ? COLOR_VIP : COLOR_COBALT;
          }
        } else {
          if (this.selectedItemId === seat.itemId) {
            col = COLOR_SELECTED;
          } else if (this.hoveredItemId === seat.itemId) {
            col = seat.tier === 'vip' ? COLOR_VIP_HOVER : COLOR_COBALT_HOVER;
          } else {
            col = seat.tier === 'vip' ? COLOR_VIP : COLOR_COBALT;
          }
        }
        this.chairMesh.setColorAt(idx, col);
      });
      if (this.chairMesh.instanceColor) this.chairMesh.instanceColor.needsUpdate = true;
    }

    if (this.roundTableMesh) {
      this.roundTableMeta.forEach((t, idx) => {
        const col =
          this.mode === 'editor' && this.selectedItemId === t.itemId
            ? COLOR_TABLE_SEL
            : t.tier === 'vip'
              ? COLOR_TABLE_VIP
              : COLOR_TABLE;
        this.roundTableMesh.setColorAt(idx, col);
      });
      if (this.roundTableMesh.instanceColor) this.roundTableMesh.instanceColor.needsUpdate = true;
    }

    if (this.rectTableMesh) {
      this.rectTableMeta.forEach((t, idx) => {
        const col =
          this.mode === 'editor' && this.selectedItemId === t.itemId
            ? COLOR_TABLE_SEL
            : t.tier === 'vip'
              ? COLOR_TABLE_VIP
              : COLOR_TABLE;
        this.rectTableMesh.setColorAt(idx, col);
      });
      if (this.rectTableMesh.instanceColor) this.rectTableMesh.instanceColor.needsUpdate = true;
    }

    if (this.stageMesh) {
      this.stageMeta.forEach((st, idx) => {
        this.stageMesh.setColorAt(idx, this.mode === 'editor' && this.selectedItemId === st.itemId ? COLOR_STAGE_SEL : COLOR_STAGE);
      });
      if (this.stageMesh.instanceColor) this.stageMesh.instanceColor.needsUpdate = true;
    }

    if (this.deskMesh) {
      this.deskMeta.forEach((dk, idx) => {
        this.deskMesh.setColorAt(idx, this.mode === 'editor' && this.selectedItemId === dk.itemId ? COLOR_SELECTED : COLOR_DESK);
      });
      if (this.deskMesh.instanceColor) this.deskMesh.instanceColor.needsUpdate = true;
    }
  }

  updateSelectionRing() {
    const ringSeatId =
      this.mode === 'attendee'
        ? this.ownBookedSeatId || this.selectedSeatId
        : this.mode === 'organizer'
          ? this.selectedSeatId
          : null;
    if (ringSeatId) {
      const seat = this.seatMeta.find((s) => s.seatId === ringSeatId);
      if (seat) {
        this.selectionRing.visible = true;
        this.selectionRing.position.set(seat.x, 0.03, seat.z);
        this.selectionRing.scale.set(1, 1, 1);
        return;
      }
    }
    if (this.mode === 'editor' && this.selectedItemId && this.expanded) {
      const item = this.expanded.layout.items.find((it) => it.id === this.selectedItemId);
      if (item) {
        const fp = getItemFootprint(item);
        const rad = Math.max(fp.width, fp.depth) * 0.56 + 0.35;
        this.selectionRing.visible = true;
        this.selectionRing.position.set(item.x, 0.03, item.z);
        this.selectionRing.scale.set(rad / 0.5, 1, rad / 0.5);
        return;
      }
    }
    this.selectionRing.visible = false;
  }

  raycastFromEvent(event) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.ndc.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    this.ndc.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.ndc, this.camera);

    if (this.interactiveMeshes.length === 0) return null;
    const hits = this.raycaster.intersectObjects(this.interactiveMeshes, false);
    if (hits.length === 0) return null;
    const first = hits[0];
    const kind = first.object.userData?.kind;
    const id = first.instanceId;
    if (id === undefined) return null;

    if (kind === 'seat') return { kind, seat: this.seatMeta[id], itemId: this.seatMeta[id]?.itemId };
    if (kind === 'round_table') return { kind, itemId: this.roundTableMeta[id]?.itemId, label: this.roundTableMeta[id]?.label };
    if (kind === 'rect_table') return { kind, itemId: this.rectTableMeta[id]?.itemId, label: this.rectTableMeta[id]?.label };
    if (kind === 'stage') return { kind, itemId: this.stageMeta[id]?.itemId, label: this.stageMeta[id]?.label };
    if (kind === 'desk') return { kind, itemId: this.deskMeta[id]?.itemId, label: this.deskMeta[id]?.label };
    return null;
  }

  intersectGround(event) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.ndc.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    this.ndc.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.ndc, this.camera);
    const out = new THREE.Vector3();
    return this.raycaster.ray.intersectPlane(this.groundPlane, out) ? out : null;
  }

  handlePointerDown(event) {
    if (event.button !== 0) return;
    this.pointerDownPos = { x: event.clientX, y: event.clientY };

    if (this.mode === 'editor') {
      const hit = this.raycastFromEvent(event);
      if (hit?.itemId && hit.itemId === this.selectedItemId) {
        const groundPt = this.intersectGround(event);
        const item = this.expanded?.layout.items.find((it) => it.id === hit.itemId);
        if (groundPt && item) {
          this.controls.enabled = false;
          this.dragState = {
            itemId: item.id,
            offsetX: item.x - groundPt.x,
            offsetZ: item.z - groundPt.z,
            lastX: item.x,
            lastZ: item.z,
            moved: false,
          };
          this.renderer.domElement.setPointerCapture?.(event.pointerId);
          this.renderer.domElement.style.cursor = 'grabbing';
        }
      }
    }
  }

  handlePointerMove(event) {
    if (this.dragState && this.mode === 'editor') {
      const groundPt = this.intersectGround(event);
      if (!groundPt || !this.expanded) return;

      const halfW = this.expanded.layout.roomWidth / 2 - 0.8;
      const halfD = this.expanded.layout.roomDepth / 2 - 0.8;
      let nx = groundPt.x + this.dragState.offsetX;
      let nz = groundPt.z + this.dragState.offsetZ;
      if (this.snapToGrid) {
        nx = Math.round(nx * 2) / 2;
        nz = Math.round(nz * 2) / 2;
      }
      nx = Math.min(halfW, Math.max(-halfW, nx));
      nz = Math.min(halfD, Math.max(-halfD, nz));

      if (Math.abs(nx - this.dragState.lastX) > 1e-4 || Math.abs(nz - this.dragState.lastZ) > 1e-4) {
        this.dragState.lastX = nx;
        this.dragState.lastZ = nz;
        this.dragState.moved = true;
        // Mutate local expanded preview & rebuild instanced meshes at 60fps without React re-render lag
        const previewLayout = {
          ...this.expanded.layout,
          items: this.expanded.layout.items.map((it) =>
            it.id === this.dragState.itemId ? { ...it, x: nx, z: nz } : it,
          ),
        };
        this.expanded = expandVenueLayout(previewLayout);
        this.rebuildFurniture(this.expanded);
        this.updateSelectionRing();
        this.requestRender();
      }
      return;
    }

    const hit = this.raycastFromEvent(event);
    const dom = this.renderer.domElement;

    if (this.mode === 'attendee' || this.mode === 'organizer') {
      const seat = hit?.seat ?? null;
      const nextSeatId = seat?.seatId ?? null;
      if (nextSeatId !== this.hoveredSeatId) {
        this.hoveredSeatId = nextSeatId;
        this.refreshColors();
        this.requestRender();
        if (this.mode === 'organizer') {
          const assignment = seat ? this.assignmentMap.get(seat.seatId) ?? null : null;
          this.callbacks.onHoverChange?.(seat ? { ...seat, assignment } : null);
        } else {
          const isOwn = Boolean(seat && this.ownBookedSeatId && this.ownBookedSeatId === seat.seatId);
          this.callbacks.onHoverChange?.(
            seat ? { ...seat, own: isOwn, taken: !isOwn && this.takenSet.has(seat.seatId) } : null,
          );
        }
      }
      if (!seat) dom.style.cursor = 'grab';
      else if (this.mode === 'organizer') dom.style.cursor = 'pointer';
      else if (this.ownBookedSeatId && this.ownBookedSeatId === seat.seatId) dom.style.cursor = 'default';
      else dom.style.cursor = this.takenSet.has(seat.seatId) ? 'not-allowed' : 'pointer';
    } else {
      const nextItemId = hit?.itemId ?? null;
      if (nextItemId !== this.hoveredItemId) {
        this.hoveredItemId = nextItemId;
        this.refreshColors();
        this.requestRender();
        const item = nextItemId ? this.expanded?.layout.items.find((it) => it.id === nextItemId) : null;
        this.callbacks.onHoverChange?.(item ? { itemId: item.id, label: item.label, type: item.type } : null);
      }
      if (!nextItemId) dom.style.cursor = 'grab';
      else dom.style.cursor = nextItemId === this.selectedItemId ? 'move' : 'pointer';
    }
  }

  handlePointerUp(event) {
    if (this.dragState) {
      const { itemId, lastX, lastZ, moved } = this.dragState;
      this.dragState = null;
      this.controls.enabled = true;
      this.renderer.domElement.releasePointerCapture?.(event.pointerId);
      this.renderer.domElement.style.cursor = 'move';
      if (moved) {
        this.callbacks.onItemMove?.(itemId, lastX, lastZ);
      }
      this.pointerDownPos = null;
      return;
    }

    if (!this.pointerDownPos) return;
    const dist = Math.hypot(event.clientX - this.pointerDownPos.x, event.clientY - this.pointerDownPos.y);
    this.pointerDownPos = null;
    if (dist > 6) return; // Was an orbit drag, not a click

    const hit = this.raycastFromEvent(event);
    if (this.mode === 'attendee') {
      const seat = hit?.seat;
      if (!seat || this.takenSet.has(seat.seatId) || this.ownBookedSeatId) return;
      this.callbacks.onSeatSelect?.(seat);
    } else if (this.mode === 'organizer') {
      const seat = hit?.seat ?? null;
      const assignment = seat ? this.assignmentMap.get(seat.seatId) ?? null : null;
      this.callbacks.onSeatSelect?.(seat ? { ...seat, assignment } : null);
    } else {
      this.callbacks.onItemSelect?.(hit?.itemId ?? null);
    }
  }

  handlePointerLeave() {
    if (this.hoveredSeatId !== null || this.hoveredItemId !== null) {
      this.hoveredSeatId = null;
      this.hoveredItemId = null;
      this.refreshColors();
      this.requestRender();
      this.callbacks.onHoverChange?.(null);
    }
  }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.rafId);
    cancelAnimationFrame(this.resizeRaf);
    this.ro.disconnect();

    const dom = this.renderer.domElement;
    dom.removeEventListener('pointerdown', this.onPointerDown);
    dom.removeEventListener('pointermove', this.onPointerMove);
    dom.removeEventListener('pointerup', this.onPointerUp);
    dom.removeEventListener('pointercancel', this.onPointerUp);
    dom.removeEventListener('pointerleave', this.onPointerLeave);

    this.controls.dispose();
    disposeObject3D(this.shellGroup);
    disposeObject3D(this.furnitureGroup);
    this.chairGeo.dispose();
    this.roundTableGeo.dispose();
    this.rectTableGeo.dispose();
    this.boxGeo.dispose();
    this.chairMat.dispose();
    this.tableMat.dispose();
    this.stageMat.dispose();
    this.deskMat.dispose();
    this.selectionRingGeo.dispose();
    this.selectionRingMat.dispose();

    this.renderer.dispose();
    if (dom.parentNode) dom.parentNode.removeChild(dom);
  }
}

// --- Graceful 2D SVG Fallback if WebGL is unavailable -----------------------

function SeatMap2DFallback({
  layout,
  mode,
  takenSeats,
  seatAssignments = [],
  ownBookedSeatId = null,
  selectedSeatId,
  selectedItemId,
  onSeatSelect,
  onItemSelect,
}) {
  const expanded = useMemo(() => expandVenueLayout(layout), [layout]);
  const taken = useMemo(() => new Set(takenSeats ?? []), [takenSeats]);
  const assignedMap = useMemo(() => new Map((seatAssignments ?? []).map((a) => [a.seatId, a])), [seatAssignments]);
  const w = expanded.layout.roomWidth;
  const d = expanded.layout.roomDepth;

  return (
    <div className="grid size-full place-items-center bg-paper p-4">
      <svg viewBox={`${-w / 2 - 1} ${-d / 2 - 1} ${w + 2} ${d + 2}`} className="max-h-full max-w-full">
        <rect x={-w / 2} y={-d / 2} width={w} height={d} rx="0.5" fill="#fbfaf6" stroke="#17161b" strokeWidth="0.1" />
        {expanded.stages.map((st) => (
          <rect
            key={st.itemId}
            x={st.x - st.width / 2}
            y={st.z - st.depth / 2}
            width={st.width}
            height={st.depth}
            rx="0.2"
            fill="#17161b"
            onClick={() => mode === 'editor' && onItemSelect?.(st.itemId)}
          />
        ))}
        {expanded.tables.map((t) =>
          t.kind === 'round' ? (
            <circle key={`${t.itemId}-${t.x}`} cx={t.x} cy={t.z} r={t.radius} fill="#e6e1d3" stroke="#bfb9a7" strokeWidth="0.08" />
          ) : (
            <rect
              key={`${t.itemId}-${t.x}`}
              x={t.x - t.width / 2}
              y={t.z - t.depth / 2}
              width={t.width}
              height={t.depth}
              rx="0.15"
              fill="#e6e1d3"
              stroke="#bfb9a7"
              strokeWidth="0.08"
            />
          ),
        )}
        {expanded.seats.map((seat) => {
          const assigned = mode === 'organizer' ? assignedMap.get(seat.seatId) ?? null : null;
          const isOwn = mode === 'attendee' && ownBookedSeatId === seat.seatId;
          const isTaken = mode === 'attendee' && !isOwn && taken.has(seat.seatId);
          const isSel =
            mode === 'editor' ? selectedItemId === seat.itemId : selectedSeatId === seat.seatId || isOwn;
          let fill;
          if (mode === 'organizer') {
            fill = assigned
              ? assigned.status === 'checked_in' || assigned.checkedInAt
                ? '#0d6b52'
                : '#2b3fe0'
              : seat.tier === 'vip'
                ? '#f2d4b3'
                : '#e3dfd3';
          } else {
            fill = isTaken ? '#b8b4aa' : isSel ? '#0d6b52' : seat.tier === 'vip' ? '#d9781f' : '#2b3fe0';
          }
          return (
            <circle
              key={seat.seatId}
              cx={seat.x}
              cy={seat.z}
              r="0.34"
              fill={fill}
              stroke={isSel ? '#0d6b52' : '#17161b'}
              strokeOpacity={isSel ? 1 : 0.18}
              strokeWidth={isSel ? '0.12' : '0.05'}
              className={isTaken ? 'cursor-not-allowed' : 'cursor-pointer'}
              onClick={() => {
                if (mode === 'attendee' && !isTaken && !ownBookedSeatId) onSeatSelect?.(seat);
                if (mode === 'organizer') onSeatSelect?.({ ...seat, assignment: assigned });
                if (mode === 'editor') onItemSelect?.(seat.itemId);
              }}
            >
              <title>{assigned ? `${seat.seatLabel} — ${assigned.attendeeName}` : seat.seatLabel}</title>
            </circle>
          );
        })}
      </svg>
    </div>
  );
}

// --- React Wrapper Component ------------------------------------------------

export function Venue3DCanvas({
  ref,
  layout,
  mode = 'attendee',
  snapToGrid = true,
  takenSeats = [],
  seatAssignments = [],
  ownBookedSeatId = null,
  selectedSeatId = null,
  selectedItemId = null,
  onSeatSelect,
  onItemSelect,
  onItemMove,
  className = '',
}) {
  const mountRef = useRef(null);
  const engineRef = useRef(null);
  const callbacksRef = useRef({ onSeatSelect, onItemSelect, onItemMove });
  const [webglOk] = useState(() => supportsWebGL());
  const [hovered, setHovered] = useState(null);

  useEffect(() => {
    callbacksRef.current = { onSeatSelect, onItemSelect, onItemMove };
  });

  useImperativeHandle(
    ref,
    () => ({
      setCameraPreset: (preset) => engineRef.current?.setCameraPreset(preset),
    }),
    [],
  );

  // Mount imperative WebGL engine once
  useEffect(() => {
    if (!webglOk || !mountRef.current) return undefined;
    const engine = new Venue3DEngine(mountRef.current, {
      onSeatSelect: (seat) => callbacksRef.current.onSeatSelect?.(seat),
      onItemSelect: (id) => callbacksRef.current.onItemSelect?.(id),
      onItemMove: (id, x, z) => callbacksRef.current.onItemMove?.(id, x, z),
      onHoverChange: (info) => setHovered(info),
    });
    engineRef.current = engine;
    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, [webglOk]);

  // Push latest layout / selection / taken seats into engine without re-mounting WebGL
  useEffect(() => {
    engineRef.current?.syncData({
      layout,
      mode,
      snapToGrid,
      takenSeats,
      seatAssignments,
      ownBookedSeatId,
      selectedSeatId,
      selectedItemId,
    });
  }, [layout, mode, snapToGrid, takenSeats, seatAssignments, ownBookedSeatId, selectedSeatId, selectedItemId]);

  return (
    <div className={cn('relative size-full overflow-hidden bg-paper', className)}>
      {webglOk ? (
        <div ref={mountRef} className="size-full touch-none select-none" aria-label="Interactive 3D venue canvas" />
      ) : (
        <SeatMap2DFallback
          layout={layout}
          mode={mode}
          takenSeats={takenSeats}
          seatAssignments={seatAssignments}
          ownBookedSeatId={ownBookedSeatId}
          selectedSeatId={selectedSeatId}
          selectedItemId={selectedItemId}
          onSeatSelect={onSeatSelect}
          onItemSelect={onItemSelect}
        />
      )}

      {/* Fixed-position hover HUD chip (0px layout shift) */}
      {hovered && (
        <div className="glass-dock pointer-events-none absolute bottom-3 left-3 z-10 rounded-lg border px-3 py-1.5 text-xs shadow-xs">
          {mode === 'organizer' ? (
            <div className="flex items-center gap-2">
              <span
                className={cn(
                  'size-2 rounded-full',
                  hovered.assignment
                    ? hovered.assignment.status === 'checked_in' || hovered.assignment.checkedInAt
                      ? 'bg-press'
                      : 'bg-cobalt'
                    : hovered.tier === 'vip'
                      ? 'bg-apricot'
                      : 'border border-foreground/30 bg-card',
                )}
              />
              <span className="font-medium text-foreground">{hovered.seatLabel}</span>
              <span className="num text-[11px] text-muted-foreground">
                {hovered.assignment
                  ? `${hovered.assignment.attendeeName} · ${hovered.assignment.status === 'checked_in' || hovered.assignment.checkedInAt ? 'Checked in' : 'Booked'}`
                  : hovered.tier === 'vip'
                    ? 'Open · VIP'
                    : 'Open'}
              </span>
            </div>
          ) : mode === 'attendee' ? (
            <div className="flex items-center gap-2">
              <span
                className={cn(
                  'size-2 rounded-full',
                  hovered.own
                    ? 'bg-press'
                    : hovered.taken
                      ? 'bg-[#b8b4aa]'
                      : hovered.tier === 'vip'
                        ? 'bg-apricot'
                        : 'bg-cobalt',
                )}
              />
              <span className="font-medium text-foreground">{hovered.seatLabel}</span>
              <span className="num text-[11px] text-muted-foreground">
                {hovered.own
                  ? 'Your Seat'
                  : hovered.taken
                    ? 'Taken'
                    : hovered.tier === 'vip'
                      ? 'VIP · Available'
                      : 'Available'}
              </span>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <span className="font-medium text-foreground">{hovered.label}</span>
              <span className="num text-[11px] text-muted-foreground capitalize">
                {String(hovered.type ?? '').replace('_', ' ')}
              </span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
