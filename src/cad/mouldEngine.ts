import * as THREE from 'three';
import { STLExporter } from 'three/examples/jsm/exporters/STLExporter.js';
import * as BufferGeometryUtils from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { ADDITION, Brush, Evaluator, INTERSECTION, SUBTRACTION } from 'three-bvh-csg';
import { buildSideBoltFixtures } from './boltFixtures';
import { buildRegistrationKeyPair } from './registrationKeys';
import {
  ensureTriplanarUVs,
  estimateMeshVolumeCm3,
  normalizeFigureGeometry,
  prepareGeometryForCSG,
} from './stlGeometry';
import { applySurfaceFinishTopology } from './surfaceTopology';
import type { GeneratedMouldResult, MouldConfig } from '../types/mould';

// Singleton Evaluator reused across builds to eliminate internal buffer allocations
const sharedEvaluator = new Evaluator();
sharedEvaluator.attributes = ['position', 'normal', 'uv'];
sharedEvaluator.useGroups = false;

function getTriangleCount(geo: THREE.BufferGeometry): number {
  const idx = geo.getIndex();
  if (idx) return (idx.count / 3) | 0;
  const pos = geo.getAttribute('position');
  return pos ? (pos.count / 3) | 0 : 0;
}

function finalizeCSGGeometry(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  if (!geo.getAttribute('normal')) {
    geo.computeVertexNormals();
  }
  if (!geo.getAttribute('uv')) {
    ensureTriplanarUVs(geo, 0.04);
  }
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return geo;
}

// ============================================================================
// Multi-Stage Incremental Pipeline Cache (with cached Brush BVH trees)
// ============================================================================

interface Stage1Cache {
  key: string;
  cavityGeometry: THREE.BufferGeometry;
  cavityBrush: Brush;
  figSize: THREE.Vector3;
  cavityTriangles: number;
}

interface Stage2ACache {
  key: string;
  pourBrush: Brush;
  plugGeometry: THREE.BufferGeometry;
  plugTriangles: number;
  plugVolumeCm3: number;
}

interface Stage2BCache {
  key: string;
  fullMouldBrush: Brush;
  blockW: number;
  blockH: number;
  blockD: number;
  yMin: number;
  yMax: number;
  boltCountPlaced: number;
}

interface Stage3Cache {
  key: string;
  halfABaseBrush: Brush;
  halfBBaseBrush: Brush;
  planeOffset: number;
}

let stage1Cache: Stage1Cache | null = null;
let stage2ACache: Stage2ACache | null = null;
let stage2BCache: Stage2BCache | null = null;
let stage3Cache: Stage3Cache | null = null;

export function clearMouldEngineCache(): void {
  if (stage1Cache) {
    stage1Cache.cavityGeometry.dispose();
    stage1Cache = null;
  }
  if (stage2ACache) {
    stage2ACache.pourBrush.geometry.dispose();
    stage2ACache.plugGeometry.dispose();
    stage2ACache = null;
  }
  if (stage2BCache) {
    stage2BCache.fullMouldBrush.geometry.dispose();
    stage2BCache = null;
  }
  if (stage3Cache) {
    stage3Cache.halfABaseBrush.geometry.dispose();
    stage3Cache.halfBBaseBrush.geometry.dispose();
    stage3Cache = null;
  }
}

function buildOuterBlockGeometry(
  width: number,
  height: number,
  depth: number,
  yMin: number,
  config: MouldConfig,
): THREE.BufferGeometry {
  let geo: THREE.BufferGeometry;

  if (config.blockShape === 'cylindrical') {
    const radius = Math.max(width, depth) * 0.5;
    geo = new THREE.CylinderGeometry(radius, radius, height, 40, 1, false);
    geo.translate(0, yMin + height * 0.5, 0);
  } else {
    const hw = width * 0.5;
    const hd = depth * 0.5;
    const chamfer =
      config.blockShape === 'chamfered'
        ? Math.min(config.blockChamferMm, hw * 0.42, hd * 0.42)
        : Math.min(2.2, hw * 0.1, hd * 0.1);

    const shape = new THREE.Shape();
    shape.moveTo(-hw + chamfer, -hd);
    shape.lineTo(hw - chamfer, -hd);
    shape.lineTo(hw, -hd + chamfer);
    shape.lineTo(hw, hd - chamfer);
    shape.lineTo(hw - chamfer, hd);
    shape.lineTo(-hw + chamfer, hd);
    shape.lineTo(-hw, hd - chamfer);
    shape.lineTo(-hw, -hd + chamfer);
    shape.closePath();

    const extrudeH = Math.max(10, height - 2.0);
    geo = new THREE.ExtrudeGeometry(shape, {
      depth: extrudeH,
      bevelEnabled: true,
      bevelThickness: 1.0,
      bevelSize: 1.0,
      bevelSegments: 1,
      curveSegments: 1,
    });
    geo.rotateX(-Math.PI / 2);
    geo.computeBoundingBox();
    const b = geo.boundingBox!;
    geo.translate(0, yMin - b.min.y, 0);
  }

  const prepped = prepareGeometryForCSG(geo, 1e-4);
  geo.dispose();
  return prepped;
}

function buildPourChannelAndPlug(
  yMin: number,
  config: MouldConfig,
): {
  pourCutter: THREE.BufferGeometry;
  plugGeometry: THREE.BufferGeometry;
} {
  const baseDepth = Math.abs(yMin);
  const rOuter = config.pourDiameterMm * 0.5;
  const taperOffset = baseDepth * Math.tan(THREE.MathUtils.degToRad(config.pourTaperDeg));
  const rInner = Math.max(4.5, rOuter - taperOffset);
  const flare = config.pourFunnelFlareMm;
  const flareH = Math.min(baseDepth * 0.42, Math.max(2.0, flare * 1.15));

  const cutterPts = [
    new THREE.Vector2(0, yMin - 1.2),
    new THREE.Vector2(rOuter + flare, yMin - 1.2),
    new THREE.Vector2(rOuter + flare, yMin),
    new THREE.Vector2(rOuter, yMin + flareH),
    new THREE.Vector2(rInner, 0.0),
    new THREE.Vector2(rInner, 3.0),
    new THREE.Vector2(0, 3.0),
  ];
  const cutterRaw = new THREE.LatheGeometry(cutterPts, 32);
  const pourCutter = prepareGeometryForCSG(cutterRaw, 1e-4);
  cutterRaw.dispose();

  const tol = config.plugToleranceMm;
  const rPlugTop = Math.max(3.5, rInner - tol);
  const rPlugMid = Math.max(4.0, rOuter - tol);
  const rPlugFlare = Math.max(rPlugMid + 0.4, rOuter + flare - tol);
  const flangeR = rOuter + flare + 5.5;
  const flangeH = config.plugFlangeHeightMm;
  const gripH = config.plugGripHeightMm;

  const plugBodyPts = [
    new THREE.Vector2(0, yMin - flangeH),
    new THREE.Vector2(flangeR - 0.8, yMin - flangeH),
    new THREE.Vector2(flangeR, yMin - flangeH + 0.8),
    new THREE.Vector2(flangeR, yMin - 0.15),
    new THREE.Vector2(rPlugFlare, yMin - 0.15),
    new THREE.Vector2(rPlugMid, yMin + flareH),
    new THREE.Vector2(rPlugTop, -0.1),
    new THREE.Vector2(0, -0.1),
  ];
  const plugBodyRaw = new THREE.LatheGeometry(plugBodyPts, 32);
  const plugBody = prepareGeometryForCSG(plugBodyRaw, 1e-4);
  plugBodyRaw.dispose();

  const gripCore = new THREE.CylinderGeometry(
    Math.max(5.5, rPlugMid * 0.42),
    Math.max(6.5, rPlugMid * 0.48),
    gripH,
    6,
  );
  gripCore.translate(0, yMin - flangeH - gripH * 0.5 + 0.5, 0);

  const tBarW = Math.min(flangeR * 1.9, Math.max(26, rOuter * 1.65));
  const tBar = new THREE.BoxGeometry(tBarW, Math.min(8.5, gripH * 0.45), 9.5);
  tBar.translate(0, yMin - flangeH - gripH + Math.min(4.25, gripH * 0.23), 0);

  const bBody = new Brush(plugBody);
  bBody.updateMatrixWorld(true);
  const bCore = new Brush(prepareGeometryForCSG(gripCore));
  bCore.updateMatrixWorld(true);
  const bBar = new Brush(prepareGeometryForCSG(tBar));
  bBar.updateMatrixWorld(true);

  gripCore.dispose();
  tBar.dispose();

  const step1 = sharedEvaluator.evaluate(bBody, bCore, ADDITION);
  bBody.geometry.dispose();
  bCore.geometry.dispose();
  const step2 = sharedEvaluator.evaluate(step1, bBar, ADDITION);
  step1.geometry.dispose();
  bBar.geometry.dispose();

  const plugGeometry = finalizeCSGGeometry(step2.geometry);
  return { pourCutter, plugGeometry };
}

/**
 * Optimized Incremental CAD Mould Generator:
 * Caches intermediate Brushes (and their pre-built BVH trees) across 4 stages so
 * adjusting downstream parameters (keys, parting offset, pour plug, wall thickness)
 * skips upstream CSG operations and updates in milliseconds.
 */
export function generateRotocastMould(
  rawFigureSource: THREE.BufferGeometry,
  config: MouldConfig,
  sourceVersion = 0,
): GeneratedMouldResult {
  const t0 = performance.now();
  const sourceTriangles = getTriangleCount(rawFigureSource);

  // --------------------------------------------------------------------------
  // Stage 1: Figure normalization + Surface finish topology
  // --------------------------------------------------------------------------
  const s1Key = JSON.stringify([
    sourceVersion,
    config.figureHeightMm,
    config.rotXDeg,
    config.rotYDeg,
    config.rotZDeg,
    config.surfaceMode,
    config.surfaceMode === 'matte' ? config.matteStippleDepthMm : config.glossSmoothIterations,
    config.surfaceMode === 'matte' ? config.matteGrainFrequency : config.glossCoatAllowanceMm,
    config.surfaceMode === 'matte' ? config.matteApplyGeometryTexture : 0,
  ]);

  if (!stage1Cache || stage1Cache.key !== s1Key) {
    const normalizedFig = normalizeFigureGeometry(
      rawFigureSource,
      config.figureHeightMm,
      config.rotXDeg,
      config.rotYDeg,
      config.rotZDeg,
    );
    const cavityGeometry = applySurfaceFinishTopology(normalizedFig, config);
    normalizedFig.dispose();

    cavityGeometry.computeBoundingBox();
    const figSize = new THREE.Vector3();
    cavityGeometry.boundingBox!.getSize(figSize);

    const cavityBrush = new Brush(cavityGeometry);
    cavityBrush.updateMatrixWorld(true);

    if (stage1Cache) {
      stage1Cache.cavityGeometry.dispose();
    }
    stage1Cache = {
      key: s1Key,
      cavityGeometry,
      cavityBrush,
      figSize,
      cavityTriangles: getTriangleCount(cavityGeometry),
    };
  }

  const { cavityGeometry, cavityBrush, figSize, cavityTriangles } = stage1Cache;
  const yMin = -config.baseThicknessMm;
  const yMax = figSize.y + config.topThicknessMm;

  // --------------------------------------------------------------------------
  // Stage 2A: Pour channel & tolerance-fitted Pour Plug
  // --------------------------------------------------------------------------
  const s2AKey = JSON.stringify([
    config.baseThicknessMm,
    config.pourDiameterMm,
    config.pourTaperDeg,
    config.pourFunnelFlareMm,
    config.plugToleranceMm,
    config.plugFlangeHeightMm,
    config.plugGripHeightMm,
  ]);

  if (!stage2ACache || stage2ACache.key !== s2AKey) {
    const { pourCutter, plugGeometry } = buildPourChannelAndPlug(yMin, config);
    const pourBrush = new Brush(pourCutter);
    pourBrush.updateMatrixWorld(true);

    if (stage2ACache) {
      stage2ACache.pourBrush.geometry.dispose();
      stage2ACache.plugGeometry.dispose();
    }
    stage2ACache = {
      key: s2AKey,
      pourBrush,
      plugGeometry,
      plugTriangles: getTriangleCount(plugGeometry),
      plugVolumeCm3: estimateMeshVolumeCm3(plugGeometry),
    };
  }

  const { pourBrush, plugGeometry, plugTriangles, plugVolumeCm3 } = stage2ACache;

  // --------------------------------------------------------------------------
  // Stage 2B: Outer Block + Side Boltable Fixtures - CavityFigure - PourChannel
  // --------------------------------------------------------------------------
  const s2BKey = JSON.stringify([
    s1Key,
    config.baseThicknessMm,
    config.pourDiameterMm,
    config.pourTaperDeg,
    config.pourFunnelFlareMm,
    config.blockShape,
    config.wallThicknessMm,
    config.topThicknessMm,
    config.blockChamferMm,
    config.conformTightly,
    config.enableBoltFixtures,
    config.boltSize,
    config.boltCountPerSide,
    config.boltFlangeWidthMm,
    config.boltCaptiveNutPocket,
    config.partingAxis,
    config.blockShape === 'cylindrical' ? config.partingOffsetMm : 0,
  ]);

  if (!stage2BCache || stage2BCache.key !== s2BKey) {
    const wall = config.wallThicknessMm;
    let blockW = figSize.x + 2 * wall;
    let blockD = figSize.z + 2 * wall;
    if (!config.conformTightly) {
      const sym = Math.max(blockW, blockD);
      blockW = sym;
      blockD = sym;
    }
    const blockH = yMax - yMin;

    const outerBlockGeo = buildOuterBlockGeometry(blockW, blockH, blockD, yMin, config);
    let blockBrush = new Brush(outerBlockGeo);
    blockBrush.updateMatrixWorld(true);

    // Integrate side boltable clamping lugs & aligned through-bores/nut pockets
    const { lugsSolid, boreCutters, pocketCutters, boltCount } = buildSideBoltFixtures(
      { width: blockW, height: blockH, depth: blockD, yMin, yMax },
      config,
    );

    if (lugsSolid) {
      const lugsBrush = new Brush(lugsSolid);
      lugsBrush.updateMatrixWorld(true);
      const nextBlock = sharedEvaluator.evaluate(blockBrush, lugsBrush, ADDITION);
      blockBrush.geometry.dispose();
      lugsBrush.geometry.dispose();
      blockBrush = nextBlock;
    }

    if (boreCutters) {
      const boreBrush = new Brush(boreCutters);
      boreBrush.updateMatrixWorld(true);
      const nextBlock = sharedEvaluator.evaluate(blockBrush, boreBrush, SUBTRACTION);
      blockBrush.geometry.dispose();
      boreBrush.geometry.dispose();
      blockBrush = nextBlock;
    }

    if (pocketCutters) {
      const pocketBrush = new Brush(pocketCutters);
      pocketBrush.updateMatrixWorld(true);
      const nextBlock = sharedEvaluator.evaluate(blockBrush, pocketBrush, SUBTRACTION);
      blockBrush.geometry.dispose();
      pocketBrush.geometry.dispose();
      blockBrush = nextBlock;
    }

    const carvedBlock = sharedEvaluator.evaluate(blockBrush, cavityBrush, SUBTRACTION);
    blockBrush.geometry.dispose();

    const fullMouldBrush = sharedEvaluator.evaluate(carvedBlock, pourBrush, SUBTRACTION);
    carvedBlock.geometry.dispose();

    if (stage2BCache) {
      stage2BCache.fullMouldBrush.geometry.dispose();
    }
    stage2BCache = {
      key: s2BKey,
      fullMouldBrush,
      blockW,
      blockH,
      blockD,
      yMin,
      yMax,
      boltCountPlaced: boltCount,
    };
  }

  const { fullMouldBrush, blockW, blockH, blockD, boltCountPlaced } = stage2BCache;

  // --------------------------------------------------------------------------
  // Stage 3: Split along Parting Plane into Half A & Half B base solids
  // --------------------------------------------------------------------------
  const planeOffset = THREE.MathUtils.clamp(
    config.partingOffsetMm,
    -(config.partingAxis === 'z' ? figSize.z * 0.42 : figSize.x * 0.42),
    config.partingAxis === 'z' ? figSize.z * 0.42 : figSize.x * 0.42,
  );

  const s3Key = JSON.stringify([s2BKey, config.partingAxis, planeOffset]);

  if (!stage3Cache || stage3Cache.key !== s3Key) {
    const span = Math.max(blockW, blockH, blockD) + 120;
    const boxPosRaw = new THREE.BoxGeometry(span, span, span);
    const boxNegRaw = new THREE.BoxGeometry(span, span, span);

    if (config.partingAxis === 'z') {
      boxPosRaw.translate(0, figSize.y * 0.5, planeOffset + span * 0.5);
      boxNegRaw.translate(0, figSize.y * 0.5, planeOffset - span * 0.5);
    } else {
      boxPosRaw.translate(planeOffset + span * 0.5, figSize.y * 0.5, 0);
      boxNegRaw.translate(planeOffset - span * 0.5, figSize.y * 0.5, 0);
    }

    const posHalfSpace = new Brush(prepareGeometryForCSG(boxPosRaw));
    posHalfSpace.updateMatrixWorld(true);
    const negHalfSpace = new Brush(prepareGeometryForCSG(boxNegRaw));
    negHalfSpace.updateMatrixWorld(true);
    boxPosRaw.dispose();
    boxNegRaw.dispose();

    const halfABaseBrush = sharedEvaluator.evaluate(fullMouldBrush, posHalfSpace, INTERSECTION);
    const halfBBaseBrush = sharedEvaluator.evaluate(fullMouldBrush, negHalfSpace, INTERSECTION);
    posHalfSpace.geometry.dispose();
    negHalfSpace.geometry.dispose();

    if (stage3Cache) {
      stage3Cache.halfABaseBrush.geometry.dispose();
      stage3Cache.halfBBaseBrush.geometry.dispose();
    }
    stage3Cache = {
      key: s3Key,
      halfABaseBrush,
      halfBBaseBrush,
      planeOffset,
    };
  }

  const { halfABaseBrush, halfBBaseBrush } = stage3Cache;

  // --------------------------------------------------------------------------
  // Stage 4: Registration Keys (batched via mergeGeometries -> 1 CSG op/half!)
  // --------------------------------------------------------------------------
  const { malePins, femaleCutters, placements, warnings } = buildRegistrationKeyPair(
    cavityGeometry,
    {
      width: blockW,
      height: blockH,
      depth: blockD,
      yMin,
      yMax,
    },
    { ...config, partingOffsetMm: planeOffset },
  );

  let halfAGeometry: THREE.BufferGeometry;
  let halfBGeometry: THREE.BufferGeometry;

  if (malePins.length > 0) {
    const mergedMaleGeo = BufferGeometryUtils.mergeGeometries(malePins, false);
    for (const g of malePins) g.dispose();
    if (mergedMaleGeo) {
      const maleBrush = new Brush(mergedMaleGeo);
      maleBrush.updateMatrixWorld(true);
      const resA = sharedEvaluator.evaluate(halfABaseBrush, maleBrush, ADDITION);
      mergedMaleGeo.dispose();
      halfAGeometry = finalizeCSGGeometry(resA.geometry);
    } else {
      halfAGeometry = finalizeCSGGeometry(halfABaseBrush.geometry.clone());
    }
  } else {
    halfAGeometry = finalizeCSGGeometry(halfABaseBrush.geometry.clone());
  }

  if (femaleCutters.length > 0) {
    const mergedFemaleGeo = BufferGeometryUtils.mergeGeometries(femaleCutters, false);
    for (const g of femaleCutters) g.dispose();
    if (mergedFemaleGeo) {
      const femaleBrush = new Brush(mergedFemaleGeo);
      femaleBrush.updateMatrixWorld(true);
      const resB = sharedEvaluator.evaluate(halfBBaseBrush, femaleBrush, SUBTRACTION);
      mergedFemaleGeo.dispose();
      halfBGeometry = finalizeCSGGeometry(resB.geometry);
    } else {
      halfBGeometry = finalizeCSGGeometry(halfBBaseBrush.geometry.clone());
    }
  } else {
    halfBGeometry = finalizeCSGGeometry(halfBBaseBrush.geometry.clone());
  }

  const estimatedVolumeCm3 =
    estimateMeshVolumeCm3(halfAGeometry) +
    estimateMeshVolumeCm3(halfBGeometry) +
    plugVolumeCm3;

  const buildTimeMs = Math.round(performance.now() - t0);

  return {
    halfAGeometry,
    halfBGeometry,
    plugGeometry: plugGeometry.clone(),
    figurePreviewGeometry: cavityGeometry.clone(),
    keyPlacements: placements,
    stats: {
      figureBoundsMm: [
        Math.round(figSize.x * 10) / 10,
        Math.round(figSize.y * 10) / 10,
        Math.round(figSize.z * 10) / 10,
      ],
      blockBoundsMm: [
        Math.round(blockW * 10) / 10,
        Math.round(blockH * 10) / 10,
        Math.round(blockD * 10) / 10,
      ],
      sourceTriangles,
      cavityTriangles,
      halfATriangles: getTriangleCount(halfAGeometry),
      halfBTriangles: getTriangleCount(halfBGeometry),
      plugTriangles,
      keyCountPlaced: placements.length,
      boltCountPlaced,
      keyWarnings: warnings,
      estimatedVolumeCm3: Math.round(estimatedVolumeCm3 * 10) / 10,
      buildTimeMs,
    },
  };
}

export function exportPartToSTL(
  geometry: THREE.BufferGeometry,
  partRole: 'halfA' | 'halfB' | 'plug' | 'figure',
  partingAxis: 'z' | 'x',
  filename: string,
): void {
  const printGeo = geometry.clone();

  if (partRole === 'halfA') {
    if (partingAxis === 'z') {
      printGeo.rotateY(Math.PI);
    } else {
      printGeo.rotateY(Math.PI / 2);
    }
  } else if (partRole === 'halfB') {
    if (partingAxis === 'x') {
      printGeo.rotateY(-Math.PI / 2);
    }
  } else if (partRole === 'plug') {
    printGeo.rotateX(Math.PI / 2);
  } else {
    printGeo.rotateX(Math.PI / 2);
  }

  printGeo.computeBoundingBox();
  const box = printGeo.boundingBox!;
  const center = new THREE.Vector3();
  box.getCenter(center);
  printGeo.translate(-center.x, -center.y, -box.min.z);

  const exporter = new STLExporter();
  const mesh = new THREE.Mesh(printGeo);
  const buffer = exporter.parse(mesh, { binary: true }) as DataView;

  const blob = new Blob([buffer.buffer as ArrayBuffer], { type: 'application/octet-stream' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename.endsWith('.stl') ? filename : `${filename}.stl`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
  printGeo.dispose();
}

export function exportCompletePlateSTL(
  result: GeneratedMouldResult,
  partingAxis: 'z' | 'x',
  baseName: string,
): void {
  const prepOriented = (
    geo: THREE.BufferGeometry,
    role: 'halfA' | 'halfB' | 'plug',
  ): THREE.BufferGeometry => {
    const g = geo.clone();
    if (role === 'halfA') {
      if (partingAxis === 'z') g.rotateY(Math.PI);
      else g.rotateY(Math.PI / 2);
    } else if (role === 'halfB') {
      if (partingAxis === 'x') g.rotateY(-Math.PI / 2);
    } else {
      g.rotateX(Math.PI / 2);
    }
    const nonIdx = g.index ? g.toNonIndexed() : g;
    for (const k of Object.keys(nonIdx.attributes)) {
      if (k !== 'position') nonIdx.deleteAttribute(k);
    }
    nonIdx.computeVertexNormals();
    nonIdx.computeBoundingBox();
    const b = nonIdx.boundingBox!;
    const c = new THREE.Vector3();
    b.getCenter(c);
    nonIdx.translate(-c.x, -c.y, -b.min.z);
    if (nonIdx !== g) g.dispose();
    return nonIdx;
  };

  const gA = prepOriented(result.halfAGeometry, 'halfA');
  const gB = prepOriented(result.halfBGeometry, 'halfB');
  const gP = prepOriented(result.plugGeometry, 'plug');

  gA.computeBoundingBox();
  gB.computeBoundingBox();
  gP.computeBoundingBox();

  const wA = gA.boundingBox!.max.x - gA.boundingBox!.min.x;
  const wB = gB.boundingBox!.max.x - gB.boundingBox!.min.x;
  const wP = gP.boundingBox!.max.x - gP.boundingBox!.min.x;
  const gap = 14;

  gA.translate(-(wA * 0.5 + gap * 0.5), 0, 0);
  gB.translate(wB * 0.5 + gap * 0.5, 0, 0);
  gP.translate(wB + gap * 1.5 + wP * 0.5, 0, 0);

  const merged = BufferGeometryUtils.mergeGeometries([gA, gB, gP], false);
  gA.dispose();
  gB.dispose();
  gP.dispose();

  if (!merged) return;

  const exporter = new STLExporter();
  const mesh = new THREE.Mesh(merged);
  const buffer = exporter.parse(mesh, { binary: true }) as DataView;

  const blob = new Blob([buffer.buffer as ArrayBuffer], { type: 'application/octet-stream' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${baseName}_complete_mould_plate.stl`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
  merged.dispose();
}
