import * as THREE from 'three';
import * as BufferGeometryUtils from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { prepareGeometryForCSG } from './stlGeometry';
import type { BoltSize, MouldConfig } from '../types/mould';

export interface BoltSpec {
  boreDiameterMm: number;
  headDiameterMm: number;
  headDepthMm: number;
  nutAcrossFlatsMm: number;
  nutDepthMm: number;
}

export const BOLT_SPECS: Record<BoltSize, BoltSpec> = {
  M4: {
    boreDiameterMm: 4.4,
    headDiameterMm: 7.8,
    headDepthMm: 4.2,
    nutAcrossFlatsMm: 7.3,
    nutDepthMm: 3.6,
  },
  M5: {
    boreDiameterMm: 5.4,
    headDiameterMm: 9.4,
    headDepthMm: 5.2,
    nutAcrossFlatsMm: 8.4,
    nutDepthMm: 4.4,
  },
  M6: {
    boreDiameterMm: 6.5,
    headDiameterMm: 10.8,
    headDepthMm: 6.2,
    nutAcrossFlatsMm: 10.4,
    nutDepthMm: 5.4,
  },
  M8: {
    boreDiameterMm: 8.6,
    headDiameterMm: 13.8,
    headDepthMm: 8.0,
    nutAcrossFlatsMm: 13.4,
    nutDepthMm: 6.8,
  },
};

export interface SideBoltFixtureGeometries {
  /** Merged solid clamping ears to UNION onto the outer block */
  lugsSolid: THREE.BufferGeometry | null;
  /** Mutually disjoint through-bores to SUBTRACT from the outer block */
  boreCutters: THREE.BufferGeometry | null;
  /** Mutually disjoint socket-head counterbores & hex-nut pockets to SUBTRACT */
  pocketCutters: THREE.BufferGeometry | null;
  boltCount: number;
}

interface BlockBounds {
  width: number;
  height: number;
  depth: number;
  yMin: number;
  yMax: number;
}

/**
 * Generates side boltable clamping ears along the left & right flanks (-U / +U)
 * of the outer block, straddling the parting plane with aligned through-bolt bores,
 * socket-head counterbores (+side / Half A), and captive hexagonal nut pockets (-side / Half B).
 */
export function buildSideBoltFixtures(
  block: BlockBounds,
  config: MouldConfig,
): SideBoltFixtureGeometries {
  if (!config.enableBoltFixtures) {
    return { lugsSolid: null, boreCutters: null, pocketCutters: null, boltCount: 0 };
  }

  const spec = BOLT_SPECS[config.boltSize];
  const isZSplit = config.partingAxis === 'z';

  const blockHalfU = (isZSplit ? block.width : block.depth) * 0.5;
  const blockHalfN = (isZSplit ? block.depth : block.width) * 0.5;

  // For cylindrical drums, keep clamping ear depth slightly narrower so front/back faces are 100% flat
  const earDepth =
    config.blockShape === 'cylindrical'
      ? Math.max(24, blockHalfN * 1.42)
      : blockHalfN * 2;
  const earHalfN = earDepth * 0.5;

  // Center ears around 0 along the normal axis (or around partingOffsetMm on cylindrical drums)
  const earCenterN =
    config.blockShape === 'cylindrical'
      ? THREE.MathUtils.clamp(config.partingOffsetMm, -blockHalfN * 0.2, blockHalfN * 0.2)
      : 0;

  const earOutWidth = config.boltFlangeWidthMm;
  const earEmbed =
    config.blockShape === 'cylindrical'
      ? Math.max(12, blockHalfU * 0.42)
      : Math.max(6, Math.min(12, config.blockChamferMm + 4));

  const totalLugU = earOutWidth + earEmbed;
  const earHeight = Math.max(18, spec.headDiameterMm + 9.5);
  const earChamfer = Math.min(4.0, earOutWidth * 0.35, earHeight * 0.25);

  const buildLugGeo = (sideSign: -1 | 1): THREE.BufferGeometry => {
    const shape = new THREE.Shape();
    const hw = earHeight * 0.5;
    if (sideSign === 1) {
      shape.moveTo(0, -hw);
      shape.lineTo(totalLugU - earChamfer, -hw);
      shape.lineTo(totalLugU, -hw + earChamfer);
      shape.lineTo(totalLugU, hw - earChamfer);
      shape.lineTo(totalLugU - earChamfer, hw);
      shape.lineTo(0, hw);
      shape.closePath();
    } else {
      shape.moveTo(0, -hw);
      shape.lineTo(-totalLugU + earChamfer, -hw);
      shape.lineTo(-totalLugU, -hw + earChamfer);
      shape.lineTo(-totalLugU, hw - earChamfer);
      shape.lineTo(-totalLugU + earChamfer, hw);
      shape.lineTo(0, hw);
      shape.closePath();
    }

    const bevel = 1.0;
    const extrudeDepth = Math.max(12, earDepth - bevel * 2);
    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: extrudeDepth,
      bevelEnabled: true,
      bevelThickness: bevel,
      bevelSize: bevel,
      bevelSegments: 1,
      curveSegments: 1,
    });
    geo.computeBoundingBox();
    const b = geo.boundingBox!;
    geo.translate(0, 0, -(b.min.z + b.max.z) * 0.5);

    const prepped = prepareGeometryForCSG(geo, 1e-4);
    geo.dispose();
    return prepped;
  };

  const lugRightTemplate = buildLugGeo(1);
  const lugLeftTemplate = buildLugGeo(-1);

  const boreRadius = spec.boreDiameterMm * 0.5;
  const boreTemplateRaw = new THREE.CylinderGeometry(
    boreRadius,
    boreRadius,
    earDepth + 6.0,
    20,
  );
  boreTemplateRaw.rotateX(Math.PI / 2);
  const boreTemplate = prepareGeometryForCSG(boreTemplateRaw, 1e-4);
  boreTemplateRaw.dispose();

  let counterboreTemplate: THREE.BufferGeometry | null = null;
  let hexPocketTemplate: THREE.BufferGeometry | null = null;

  if (config.boltCaptiveNutPocket) {
    const headR = spec.headDiameterMm * 0.5;
    const cbDepth = Math.min(spec.headDepthMm, earHalfN * 0.45);
    const cbRaw = new THREE.CylinderGeometry(headR, headR, cbDepth + 1.5, 22);
    cbRaw.rotateX(Math.PI / 2);
    cbRaw.translate(0, 0, earHalfN - cbDepth * 0.5 + 0.75);
    counterboreTemplate = prepareGeometryForCSG(cbRaw, 1e-4);
    cbRaw.dispose();

    const nutRadius = spec.nutAcrossFlatsMm / Math.sqrt(3);
    const nutDepth = Math.min(spec.nutDepthMm, earHalfN * 0.45);
    const hexRaw = new THREE.CylinderGeometry(nutRadius, nutRadius, nutDepth + 1.5, 6);
    hexRaw.rotateX(Math.PI / 2);
    hexRaw.translate(0, 0, -earHalfN + nutDepth * 0.5 - 0.75);
    hexPocketTemplate = prepareGeometryForCSG(hexRaw, 1e-4);
    hexRaw.dispose();
  }

  const yPad = earHeight * 0.5 + 4.0;
  const vLow = block.yMin + yPad;
  const vHigh = block.yMax - yPad;
  const vPositions =
    config.boltCountPerSide === 3
      ? [vLow, (vLow + vHigh) * 0.5, vHigh]
      : [vLow, vHigh];

  const boltOffsetFromEdge = Math.max(spec.headDiameterMm * 0.5 + 2.4, earOutWidth * 0.52);
  const boltU = blockHalfU + Math.min(earOutWidth - 3.5, boltOffsetFromEdge);
  const rootU = blockHalfU - earEmbed;

  const lugList: THREE.BufferGeometry[] = [];
  const boreList: THREE.BufferGeometry[] = [];
  const pocketList: THREE.BufferGeometry[] = [];

  for (const vY of vPositions) {
    for (const side of [-1, 1] as const) {
      const lug = (side === 1 ? lugRightTemplate : lugLeftTemplate).clone();
      const bore = boreTemplate.clone();
      const cb = counterboreTemplate ? counterboreTemplate.clone() : null;
      const hex = hexPocketTemplate ? hexPocketTemplate.clone() : null;

      if (isZSplit) {
        lug.translate(side * rootU, vY, earCenterN);
        bore.translate(side * boltU, vY, earCenterN);
        cb?.translate(side * boltU, vY, earCenterN);
        hex?.translate(side * boltU, vY, earCenterN);
      } else {
        lug.rotateY(Math.PI / 2);
        lug.translate(earCenterN, vY, -side * rootU);

        bore.rotateY(Math.PI / 2);
        bore.translate(earCenterN, vY, -side * boltU);

        if (cb) {
          cb.rotateY(Math.PI / 2);
          cb.translate(earCenterN, vY, -side * boltU);
        }
        if (hex) {
          hex.rotateY(Math.PI / 2);
          hex.translate(earCenterN, vY, -side * boltU);
        }
      }

      lugList.push(lug);
      boreList.push(bore);
      if (cb) pocketList.push(cb);
      if (hex) pocketList.push(hex);
    }
  }

  lugRightTemplate.dispose();
  lugLeftTemplate.dispose();
  boreTemplate.dispose();
  counterboreTemplate?.dispose();
  hexPocketTemplate?.dispose();

  const lugsSolid = BufferGeometryUtils.mergeGeometries(lugList, false);
  const boreCutters = BufferGeometryUtils.mergeGeometries(boreList, false);
  const pocketCutters =
    pocketList.length > 0 ? BufferGeometryUtils.mergeGeometries(pocketList, false) : null;

  for (const g of lugList) g.dispose();
  for (const g of boreList) g.dispose();
  for (const g of pocketList) g.dispose();

  return {
    lugsSolid,
    boreCutters,
    pocketCutters,
    boltCount: vPositions.length * 2,
  };
}
