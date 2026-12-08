import * as THREE from 'three';
import { ensureTriplanarUVs, prepareGeometryForCSG } from './stlGeometry';
import type { MouldConfig } from '../types/mould';

const EDGE_STRIDE = 1048576; // 2^20; safe for up to 1M vertices inside 53-bit JS integer precision

/**
 * Deterministic 3D hash-based value noise in [0, 1] using spatial coordinates (x, y, z).
 * Shared welded vertices receive identical displacement values -> 100% watertight manifold.
 */
function hash3(ix: number, iy: number, iz: number): number {
  let n = ix * 374761393 + iy * 668265263 + iz * 2147483647;
  n = (n ^ (n >> 13)) * 1274126177;
  return ((n ^ (n >> 16)) >>> 0) / 4294967295;
}

function valueNoise3D(x: number, y: number, z: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iz = Math.floor(z);

  const tx = x - ix;
  const ty = y - iy;
  const tz = z - iz;

  const fx = tx * tx * (3 - 2 * tx);
  const fy = ty * ty * (3 - 2 * ty);
  const fz = tz * tz * (3 - 2 * tz);

  const c000 = hash3(ix, iy, iz);
  const c100 = hash3(ix + 1, iy, iz);
  const c010 = hash3(ix, iy + 1, iz);
  const c110 = hash3(ix + 1, iy + 1, iz);
  const c001 = hash3(ix, iy, iz + 1);
  const c101 = hash3(ix + 1, iy, iz + 1);
  const c011 = hash3(ix, iy + 1, iz + 1);
  const c111 = hash3(ix + 1, iy + 1, iz + 1);

  const x00 = c000 + (c100 - c000) * fx;
  const x10 = c010 + (c110 - c010) * fx;
  const x01 = c001 + (c101 - c001) * fx;
  const x11 = c011 + (c111 - c011) * fx;

  const y0 = x00 + (x10 - x00) * fy;
  const y1 = x01 + (x11 - x01) * fy;

  return y0 + (y1 - y0) * fz;
}

function microStippleFbm(x: number, y: number, z: number, frequency: number): number {
  const f1 = frequency;
  const f2 = frequency * 2.13;
  const f3 = frequency * 4.31;
  const s1 = valueNoise3D(x * f1, y * f1, z * f1) * 2 - 1;
  const s2 = valueNoise3D(x * f2 + 17.3, y * f2, z * f2) * 2 - 1;
  const s3 = valueNoise3D(x * f3, y * f3 + 31.7, z * f3) * 2 - 1;
  return s1 * 0.55 + s2 * 0.3 + s3 * 0.15;
}

/**
 * Watertight 1-to-4 midpoint triangle subdivision using numeric edge keys (zero string GC).
 */
function subdivideIndexedGeometry(
  geometry: THREE.BufferGeometry,
  maxTriangles = 26000,
): THREE.BufferGeometry {
  const posAttr = geometry.getAttribute('position');
  const indexAttr = geometry.getIndex();
  if (!posAttr || !indexAttr) return geometry.clone();

  const triCount = (indexAttr.count / 3) | 0;
  if (triCount * 4 > maxTriangles) {
    return geometry.clone();
  }

  const oldArr = posAttr.array as Float32Array;
  const idxArr = indexAttr.array;
  const origVertCount = posAttr.count;

  // Worst-case vertex count after 1-to-4 split is origVertCount + 1.5 * triCount
  const maxVerts = origVertCount + triCount * 2;
  const positions = new Float32Array(maxVerts * 3);
  positions.set(oldArr);
  let vertCursor = origVertCount;

  const edgeMidpointCache = new Map<number, number>();
  const newIndices = new Uint32Array(triCount * 12);

  const getMidpointIndex = (a: number, b: number): number => {
    const lo = a < b ? a : b;
    const hi = a < b ? b : a;
    const key = lo * EDGE_STRIDE + hi;
    const cached = edgeMidpointCache.get(key);
    if (cached !== undefined) return cached;

    const a3 = lo * 3;
    const b3 = hi * 3;
    const out3 = vertCursor * 3;
    positions[out3] = (positions[a3] + positions[b3]) * 0.5;
    positions[out3 + 1] = (positions[a3 + 1] + positions[b3 + 1]) * 0.5;
    positions[out3 + 2] = (positions[a3 + 2] + positions[b3 + 2]) * 0.5;

    const newIndex = vertCursor++;
    edgeMidpointCache.set(key, newIndex);
    return newIndex;
  };

  for (let t = 0; t < triCount; t++) {
    const t3 = t * 3;
    const i0 = idxArr[t3];
    const i1 = idxArr[t3 + 1];
    const i2 = idxArr[t3 + 2];

    const m01 = getMidpointIndex(i0, i1);
    const m12 = getMidpointIndex(i1, i2);
    const m20 = getMidpointIndex(i2, i0);

    const out = t * 12;
    newIndices[out] = i0;
    newIndices[out + 1] = m01;
    newIndices[out + 2] = m20;
    newIndices[out + 3] = m01;
    newIndices[out + 4] = i1;
    newIndices[out + 5] = m12;
    newIndices[out + 6] = m20;
    newIndices[out + 7] = m12;
    newIndices[out + 8] = i2;
    newIndices[out + 9] = m01;
    newIndices[out + 10] = m12;
    newIndices[out + 11] = m20;
  }

  const out = new THREE.BufferGeometry();
  out.setAttribute(
    'position',
    new THREE.BufferAttribute(positions.subarray(0, vertCursor * 3).slice(), 3),
  );
  out.setIndex(new THREE.BufferAttribute(newIndices, 1));
  out.computeVertexNormals();
  ensureTriplanarUVs(out, 0.04);
  return out;
}

/**
 * Volume-preserving Taubin (λ / μ) Laplacian mesh smoothing with numeric edge keys.
 */
function applyTaubinSmoothing(
  geometry: THREE.BufferGeometry,
  iterations: number,
  lambda = 0.5,
  mu = -0.53,
): void {
  if (iterations <= 0) return;

  const pos = geometry.getAttribute('position');
  const index = geometry.getIndex();
  if (!pos || !index) return;

  const vCount = pos.count;
  const neighbors: number[][] = Array.from({ length: vCount }, () => []);
  const seenEdge = new Set<number>();
  const idxArr = index.array;

  const addNeighbor = (a: number, b: number) => {
    const lo = a < b ? a : b;
    const hi = a < b ? b : a;
    const key = lo * EDGE_STRIDE + hi;
    if (seenEdge.has(key)) return;
    seenEdge.add(key);
    neighbors[a].push(b);
    neighbors[b].push(a);
  };

  const triCount = (index.count / 3) | 0;
  for (let t = 0; t < triCount; t++) {
    const t3 = t * 3;
    const a = idxArr[t3];
    const b = idxArr[t3 + 1];
    const c = idxArr[t3 + 2];
    addNeighbor(a, b);
    addNeighbor(b, c);
    addNeighbor(c, a);
  }

  const arr = pos.array as Float32Array;
  const buffer = new Float32Array(arr.length);

  const runPass = (factor: number) => {
    for (let i = 0; i < vCount; i++) {
      const nbrs = neighbors[i];
      const deg = nbrs.length;
      const base = i * 3;
      if (deg === 0) {
        buffer[base] = arr[base];
        buffer[base + 1] = arr[base + 1];
        buffer[base + 2] = arr[base + 2];
        continue;
      }

      let sx = 0;
      let sy = 0;
      let sz = 0;
      for (let k = 0; k < deg; k++) {
        const nb = nbrs[k] * 3;
        sx += arr[nb];
        sy += arr[nb + 1];
        sz += arr[nb + 2];
      }
      const inv = 1 / deg;
      buffer[base] = arr[base] + factor * (sx * inv - arr[base]);
      buffer[base + 1] = arr[base + 1] + factor * (sy * inv - arr[base + 1]);
      buffer[base + 2] = arr[base + 2] + factor * (sz * inv - arr[base + 2]);
    }
    arr.set(buffer);
  };

  for (let iter = 0; iter < iterations; iter++) {
    runPass(lambda);
    runPass(mu);
  }

  pos.needsUpdate = true;
}

function applyNormalOffset(geometry: THREE.BufferGeometry, offsetMm: number): void {
  if (Math.abs(offsetMm) < 1e-4) return;
  geometry.computeVertexNormals();
  const pos = geometry.getAttribute('position');
  const norm = geometry.getAttribute('normal');
  if (!pos || !norm) return;

  const pArr = pos.array as Float32Array;
  const nArr = norm.array as Float32Array;
  for (let i = 0; i < pArr.length; i += 3) {
    pArr[i] += nArr[i] * offsetMm;
    pArr[i + 1] += nArr[i + 1] * offsetMm;
    pArr[i + 2] += nArr[i + 2] * offsetMm;
  }
  pos.needsUpdate = true;
}

/**
 * Modifies the internal cavity surface topology of the mould:
 *  - 'matte': Adaptive subdivision + continuous 3D FBM micro-stipple displacement
 *  - 'gloss': Adaptive subdivision + volume-preserving Taubin (λ/μ) smoothing + coat allowance
 */
export function applySurfaceFinishTopology(
  sourceFigure: THREE.BufferGeometry,
  config: MouldConfig,
): THREE.BufferGeometry {
  // Only weld if incoming geometry isn't already indexed
  let working = sourceFigure.getIndex()
    ? sourceFigure.clone()
    : prepareGeometryForCSG(sourceFigure, 1e-4);

  const index = working.getIndex();
  const currentTris = index ? (index.count / 3) | 0 : (working.getAttribute('position').count / 3) | 0;

  if (config.surfaceMode === 'matte') {
    if (config.matteApplyGeometryTexture) {
      if (currentTris < 6500) {
        const sub = subdivideIndexedGeometry(working, 26000);
        working.dispose();
        working = sub;
      }

      working.computeVertexNormals();
      const pos = working.getAttribute('position');
      const norm = working.getAttribute('normal');
      const pArr = pos.array as Float32Array;
      const nArr = norm.array as Float32Array;
      const depth = config.matteStippleDepthMm;
      const freq = config.matteGrainFrequency;

      for (let i = 0; i < pArr.length; i += 3) {
        const x = pArr[i];
        const y = pArr[i + 1];
        const z = pArr[i + 2];

        // Smoothstep [0.2, 3.0] along Y to keep pour-base plane crisp
        let baseFade = 1.0;
        if (y <= 0.2) baseFade = 0.0;
        else if (y < 3.0) {
          const t = (y - 0.2) / 2.8;
          baseFade = t * t * (3 - 2 * t);
        }

        const disp = microStippleFbm(x, y, z, freq) * depth * baseFade;
        pArr[i] = x + nArr[i] * disp;
        pArr[i + 1] = y + nArr[i + 1] * disp;
        pArr[i + 2] = z + nArr[i + 2] * disp;
      }
      pos.needsUpdate = true;
      working.computeVertexNormals();
    }
  } else {
    if (currentTris < 6500 && config.glossSmoothIterations > 0) {
      const sub = subdivideIndexedGeometry(working, 26000);
      working.dispose();
      working = sub;
    }

    if (config.glossSmoothIterations > 0) {
      applyTaubinSmoothing(working, config.glossSmoothIterations, 0.5, -0.53);
      working.computeVertexNormals();
    }

    if (Math.abs(config.glossCoatAllowanceMm) > 1e-4) {
      applyNormalOffset(working, config.glossCoatAllowanceMm);
      working.computeVertexNormals();
    }
  }

  if (!working.getAttribute('uv')) {
    ensureTriplanarUVs(working, 0.04);
  }
  working.computeBoundingBox();
  working.computeBoundingSphere();
  return working;
}
