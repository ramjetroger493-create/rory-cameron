import * as THREE from 'three';
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';
import * as BufferGeometryUtils from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { ADDITION, Brush, Evaluator } from 'three-bvh-csg';
import type { PresetFigureId } from '../types/mould';

const _vA = new THREE.Vector3();
const _vB = new THREE.Vector3();
const _vC = new THREE.Vector3();
const _n = new THREE.Vector3();

/**
 * Generates clean triplanar UVs for any BufferGeometry that lacks a UV attribute.
 * Ensures compatibility with three-bvh-csg and procedural micro-grain surface maps.
 */
export function ensureTriplanarUVs(geometry: THREE.BufferGeometry, scale = 0.05): void {
  const pos = geometry.getAttribute('position');
  if (!pos) return;
  if (!geometry.getAttribute('normal')) {
    geometry.computeVertexNormals();
  }
  const norm = geometry.getAttribute('normal');
  const uvs = new Float32Array(pos.count * 2);

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const nx = Math.abs(norm.getX(i));
    const ny = Math.abs(norm.getY(i));
    const nz = Math.abs(norm.getZ(i));

    if (nx >= ny && nx >= nz) {
      uvs[i * 2] = z * scale;
      uvs[i * 2 + 1] = y * scale;
    } else if (ny >= nx && ny >= nz) {
      uvs[i * 2] = x * scale;
      uvs[i * 2 + 1] = z * scale;
    } else {
      uvs[i * 2] = x * scale;
      uvs[i * 2 + 1] = y * scale;
    }
  }
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
}

/**
 * Prepares any BufferGeometry (including raw non-indexed STL triangle soup)
 * for watertight CSG operations and topological surface modification:
 *  - strips incompatible custom attributes (color, tangent, etc.)
 *  - welds duplicate vertices via mergeVertices to establish manifold adjacency
 *  - recomputes clean vertex normals and triplanar UVs
 */
export function prepareGeometryForCSG(
  source: THREE.BufferGeometry,
  weldTolerance = 1e-4,
): THREE.BufferGeometry {
  const clean = source.clone();

  // Strip attributes that cause mergeVertices or CSG attribute mismatches
  for (const attrName of Object.keys(clean.attributes)) {
    if (attrName !== 'position') {
      clean.deleteAttribute(attrName);
    }
  }

  const welded = BufferGeometryUtils.mergeVertices(clean, weldTolerance);
  clean.dispose();

  welded.computeVertexNormals();
  ensureTriplanarUVs(welded, 0.04);
  welded.computeBoundingBox();
  welded.computeBoundingSphere();
  return welded;
}

/**
 * Parses an ArrayBuffer from an uploaded .stl file (binary or ASCII)
 * and prepares a clean welded geometry.
 */
export function parseSTLBuffer(buffer: ArrayBuffer): THREE.BufferGeometry {
  const loader = new STLLoader();
  const raw = loader.parse(buffer);
  const pos = raw.getAttribute('position');
  if (!pos || pos.count < 12) {
    raw.dispose();
    throw new Error('The uploaded STL contains no valid triangle geometry.');
  }
  const welded = prepareGeometryForCSG(raw);
  raw.dispose();
  return welded;
}

/**
 * Normalizes a figure geometry:
 *  1. Applies user orientation rotations (deg)
 *  2. Scales uniformly so height == targetHeightMm
 *  3. Centers X and Z at 0, and places the lowest Y vertex at y = 0
 */
export function normalizeFigureGeometry(
  source: THREE.BufferGeometry,
  targetHeightMm: number,
  rotXDeg: number,
  rotYDeg: number,
  rotZDeg: number,
): THREE.BufferGeometry {
  const geo = source.clone();
  const euler = new THREE.Euler(
    THREE.MathUtils.degToRad(rotXDeg),
    THREE.MathUtils.degToRad(rotYDeg),
    THREE.MathUtils.degToRad(rotZDeg),
    'XYZ',
  );
  const mat = new THREE.Matrix4().makeRotationFromEuler(euler);
  geo.applyMatrix4(mat);
  geo.computeBoundingBox();

  const box = geo.boundingBox!;
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);

  const height = Math.max(size.y, 1e-3);
  const scaleFactor = targetHeightMm / height;

  // Center X/Z and rest bottom at Y = 0
  geo.translate(-center.x, -box.min.y, -center.z);
  geo.scale(scaleFactor, scaleFactor, scaleFactor);
  geo.computeVertexNormals();
  ensureTriplanarUVs(geo, 0.04);
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return geo;
}

const presetCache = new Map<PresetFigureId, THREE.BufferGeometry>();

/**
 * Helper to union an array of positioned BufferGeometries into a single
 * guaranteed watertight manifold figure mesh using three-bvh-csg.
 */
function unionPartsWatertight(parts: Array<{ geo: THREE.BufferGeometry; matrix?: THREE.Matrix4 }>): THREE.BufferGeometry {
  const evaluator = new Evaluator();
  evaluator.attributes = ['position', 'normal', 'uv'];
  evaluator.useGroups = false;

  let currentBrush: Brush | null = null;

  for (const part of parts) {
    const prepped = prepareGeometryForCSG(part.geo);
    part.geo.dispose();
    if (part.matrix) {
      prepped.applyMatrix4(part.matrix);
    }
    const brush = new Brush(prepped);
    brush.updateMatrixWorld(true);

    if (!currentBrush) {
      currentBrush = brush;
    } else {
      const next: Brush = evaluator.evaluate(currentBrush, brush, ADDITION);
      currentBrush.geometry.dispose();
      brush.geometry.dispose();
      currentBrush = next;
    }
  }

  if (!currentBrush) {
    return prepareGeometryForCSG(new THREE.BoxGeometry(40, 80, 40));
  }

  const finalGeo = prepareGeometryForCSG(currentBrush.geometry);
  currentBrush.geometry.dispose();
  return finalGeo;
}

/**
 * Builds 3 sculpted, watertight designer vinyl toy presets ready for rotocasting.
 * Cached after first construction so switching presets is instantaneous.
 */
export function buildPresetFigureGeometry(presetId: PresetFigureId): THREE.BufferGeometry {
  const cached = presetCache.get(presetId);
  if (cached) {
    return cached.clone();
  }

  const parts: Array<{ geo: THREE.BufferGeometry; matrix?: THREE.Matrix4 }> = [];

  const addPart = (
    geo: THREE.BufferGeometry,
    pos: [number, number, number] = [0, 0, 0],
    rot: [number, number, number] = [0, 0, 0],
    scale: [number, number, number] = [1, 1, 1],
  ) => {
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(...pos),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot)),
      new THREE.Vector3(...scale),
    );
    parts.push({ geo, matrix: m });
  };

  if (presetId === 'kaiju') {
    const torsoPts = [
      new THREE.Vector2(0.0, 0),
      new THREE.Vector2(21, 0),
      new THREE.Vector2(24, 6),
      new THREE.Vector2(25, 22),
      new THREE.Vector2(22, 42),
      new THREE.Vector2(17, 56),
      new THREE.Vector2(0.0, 58),
    ];
    addPart(new THREE.LatheGeometry(torsoPts, 24), [0, 0, 0]);
    addPart(new THREE.SphereGeometry(23, 24, 18), [0, 74, 2], [0, 0, 0], [1.06, 0.94, 0.98]);
    addPart(new THREE.SphereGeometry(10.5, 18, 14), [0, 70, 19], [0, 0, 0], [1.15, 0.82, 0.9]);
    addPart(new THREE.SphereGeometry(8.5, 16, 12), [-17, 94, 0], [0, 0, 0], [1, 1, 0.72]);
    addPart(new THREE.SphereGeometry(8.5, 16, 12), [17, 94, 0], [0, 0, 0], [1, 1, 0.72]);
    addPart(new THREE.CapsuleGeometry(7.2, 16, 8, 16), [-25, 43, 3], [0.25, 0, 0.45]);
    addPart(new THREE.CapsuleGeometry(7.2, 16, 8, 16), [25, 43, 3], [0.25, 0, -0.45]);
    addPart(new THREE.CapsuleGeometry(8.5, 11, 8, 16), [-13, 8.5, 9], [Math.PI / 2, 0, 0.15]);
    addPart(new THREE.CapsuleGeometry(8.5, 11, 8, 16), [13, 8.5, 9], [Math.PI / 2, 0, -0.15]);
    addPart(new THREE.CapsuleGeometry(7.5, 14, 8, 14), [0, 13, -22], [1.15, 0, 0]);
  } else if (presetId === 'bot') {
    const torsoShape = new THREE.Shape();
    const w = 22;
    const h = 44;
    const r = 6;
    torsoShape.moveTo(-w + r, 0);
    torsoShape.lineTo(w - r, 0);
    torsoShape.quadraticCurveTo(w, 0, w, r);
    torsoShape.lineTo(w, h - r);
    torsoShape.quadraticCurveTo(w, h, w - r, h);
    torsoShape.lineTo(-w + r, h);
    torsoShape.quadraticCurveTo(-w, h, -w, h - r);
    torsoShape.lineTo(-w, r);
    torsoShape.quadraticCurveTo(-w, 0, -w + r, 0);

    const torsoGeo = new THREE.ExtrudeGeometry(torsoShape, {
      depth: 26,
      bevelEnabled: true,
      bevelThickness: 4,
      bevelSize: 4,
      bevelSegments: 3,
      curveSegments: 8,
    });
    torsoGeo.translate(0, 0, -13);
    addPart(torsoGeo, [0, 14, 0]);

    addPart(new THREE.CylinderGeometry(11, 13, 10, 20), [0, 62, 0]);
    addPart(new THREE.CapsuleGeometry(21, 10, 10, 22), [0, 82, 0], [0, 0, Math.PI / 2], [1, 1.05, 0.92]);
    addPart(new THREE.CapsuleGeometry(7, 22, 6, 14), [0, 82, 16], [0, 0, Math.PI / 2]);
    addPart(new THREE.CylinderGeometry(2.8, 3.6, 15, 12), [0, 107, 0]);
    addPart(new THREE.SphereGeometry(5.2, 14, 12), [0, 115, 0]);
    addPart(new THREE.CapsuleGeometry(6.8, 18, 8, 16), [-29, 44, 0], [0, 0, 0.2]);
    addPart(new THREE.CapsuleGeometry(6.8, 18, 8, 16), [29, 44, 0], [0, 0, -0.2]);
    addPart(new THREE.CylinderGeometry(10, 12.5, 18, 18), [-13, 9, 2]);
    addPart(new THREE.CylinderGeometry(10, 12.5, 18, 18), [13, 9, 2]);
    addPart(new THREE.CylinderGeometry(15, 17, 10, 20), [0, 5, 0]);
  } else {
    const bodyPts = [
      new THREE.Vector2(0.0, 0),
      new THREE.Vector2(24, 0),
      new THREE.Vector2(28, 10),
      new THREE.Vector2(30, 28),
      new THREE.Vector2(28, 48),
      new THREE.Vector2(24, 68),
      new THREE.Vector2(17, 84),
      new THREE.Vector2(0.0, 92),
    ];
    addPart(new THREE.LatheGeometry(bodyPts, 28), [0, 0, 0], [0, 0, 0], [1.05, 1, 0.95]);
    addPart(new THREE.CapsuleGeometry(6.5, 14, 8, 16), [-14, 88, 2], [0.15, 0, 0.35]);
    addPart(new THREE.CapsuleGeometry(6.5, 14, 8, 16), [14, 88, 2], [0.15, 0, -0.35]);
    addPart(new THREE.CapsuleGeometry(7.2, 13, 8, 14), [-29, 40, 4], [0.3, 0, 0.65]);
    addPart(new THREE.CapsuleGeometry(7.2, 13, 8, 14), [29, 40, 4], [0.3, 0, -0.65]);
    addPart(new THREE.SphereGeometry(6.5, 16, 12), [0, 62, 25], [0, 0, 0], [1.2, 0.85, 0.8]);
  }

  const built = unionPartsWatertight(parts);
  presetCache.set(presetId, built);
  return built.clone();
}

/**
 * Estimates the signed volume of a closed triangle mesh in cubic centimeters (cm³),
 * assuming mesh coordinates are in millimeters (mm).
 */
export function estimateMeshVolumeCm3(geometry: THREE.BufferGeometry): number {
  const pos = geometry.getAttribute('position');
  if (!pos) return 0;

  const index = geometry.getIndex();
  const triCount = index ? index.count / 3 : pos.count / 3;
  let volumeMm3 = 0;

  for (let i = 0; i < triCount; i++) {
    const i0 = index ? index.getX(i * 3) : i * 3;
    const i1 = index ? index.getX(i * 3 + 1) : i * 3 + 1;
    const i2 = index ? index.getX(i * 3 + 2) : i * 3 + 2;

    _vA.fromBufferAttribute(pos, i0);
    _vB.fromBufferAttribute(pos, i1);
    _vC.fromBufferAttribute(pos, i2);

    // Signed tetrahedron volume: (A · (B × C)) / 6
    _n.crossVectors(_vB, _vC);
    volumeMm3 += _vA.dot(_n) / 6;
  }

  return Math.abs(volumeMm3) / 1000;
}
