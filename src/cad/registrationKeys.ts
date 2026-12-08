import * as THREE from 'three';
import { ensureTriplanarUVs, prepareGeometryForCSG } from './stlGeometry';
import type { KeyPlacement, KeyProfile, MouldConfig } from '../types/mould';

export interface KeyPairGeometries {
  malePins: THREE.BufferGeometry[];
  femaleCutters: THREE.BufferGeometry[];
  placements: KeyPlacement[];
  warnings: string[];
}

interface BlockDimensions {
  width: number;  // X span
  height: number; // Y span (from -baseThickness to figHeight + topThickness)
  depth: number;  // Z span
  yMin: number;
  yMax: number;
}

/**
 * Generates a single male or female registration key geometry in local coordinates
 * where Y+ is the protrusion direction away from the parting plane (Y = 0).
 *
 * For female cutters (`isFemale = true`), radial dimensions expand by `toleranceMm`
 * and axial height extends by `toleranceMm + 0.45mm` to prevent bottoming out,
 * ensuring the mould halves clamp dead-flush along the parting plane.
 */
function createSingleKeyGeometry(
  profile: KeyProfile,
  diameterMm: number,
  heightMm: number,
  toleranceMm: number,
  isFemale: boolean,
): THREE.BufferGeometry {
  const radGap = isFemale ? toleranceMm : 0;
  const axialGap = isFemale ? toleranceMm + 0.45 : 0;

  // Root embed extends 0.6mm back into the host solid so CSG ADDITION / SUBTRACTION
  // avoids coplanar face degeneracy on the parting plane.
  const rootEmbed = 0.6;
  const rBase = diameterMm * 0.5 + radGap;
  const effHeight = heightMm + axialGap;

  let geo: THREE.BufferGeometry;

  if (profile === 'conical') {
    // Self-centering 18-degree tapered frustum with smooth cylindrical root collar
    const taperInset = Math.min(rBase * 0.42, effHeight * Math.tan(THREE.MathUtils.degToRad(18)));
    const rTip = Math.max(1.2, rBase - taperInset);
    const totalH = effHeight + rootEmbed;
    geo = new THREE.CylinderGeometry(rTip, rBase, totalH, 28, 1, false);
    geo.translate(0, (effHeight - rootEmbed) * 0.5, 0);
  } else if (profile === 'dovetail') {
    // Tapered trapezoidal dovetail lug: locks both X/Y shear and rotational twist
    // Built as a beveled trapezoidal prism tapered along protrusion (Y) for zero-bind assembly.
    const halfW = rBase * 1.15;
    const halfD = rBase * 0.72;
    const draft = Math.min(0.32, (effHeight * 0.22) / Math.max(halfW, 1));
    const topScale = 1 - draft;

    // Build custom 8-corner tapered trapezoidal frustum (watertight)
    const hw0 = halfW;
    const hd0 = halfD;
    const hw1 = halfW * topScale;
    const hd1 = halfD * topScale;
    const y0 = -rootEmbed;
    const y1 = effHeight;

    // Asymmetric dovetail flare along +U vs -U for mechanical indexing
    const asym = 1.16;
    const pts = [
      // bottom face y0
      new THREE.Vector3(-hw0 * asym, y0, -hd0),
      new THREE.Vector3(hw0 * asym, y0, -hd0),
      new THREE.Vector3(hw0 * 0.82, y0, hd0),
      new THREE.Vector3(-hw0 * 0.82, y0, hd0),
      // top face y1
      new THREE.Vector3(-hw1 * asym, y1, -hd1),
      new THREE.Vector3(hw1 * asym, y1, -hd1),
      new THREE.Vector3(hw1 * 0.82, y1, hd1),
      new THREE.Vector3(-hw1 * 0.82, y1, hd1),
    ];

    const indices = [
      // bottom (-Y)
      0, 2, 1, 0, 3, 2,
      // top (+Y)
      4, 5, 6, 4, 6, 7,
      // front (+Z)
      3, 7, 6, 3, 6, 2,
      // back (-Z)
      0, 1, 5, 0, 5, 4,
      // left (-X)
      0, 4, 7, 0, 7, 3,
      // right (+X)
      1, 2, 6, 1, 6, 5,
    ];

    const posArr = new Float32Array(pts.length * 3);
    pts.forEach((p, idx) => {
      posArr[idx * 3] = p.x;
      posArr[idx * 3 + 1] = p.y;
      posArr[idx * 3 + 2] = p.z;
    });

    const custom = new THREE.BufferGeometry();
    custom.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
    custom.setIndex(indices);
    geo = custom;
  } else if (profile === 'hemisphere') {
    // Classic vinyl/silicone mould hemispherical ball-and-socket key with short cylindrical root
    const rSphere = rBase;
    const scaleY = effHeight / Math.max(rBase, 0.5);
    const sphere = new THREE.SphereGeometry(rSphere, 24, 16);
    sphere.scale(1, Math.max(0.7, Math.min(1.45, scaleY)), 1);
    geo = sphere;
  } else {
    // 'stepped': Cylindrical precision guide base + 25° conical self-centering lead-in nose
    const cylH = effHeight * 0.58 + rootEmbed;
    const tipH = effHeight * 0.42;
    const rTip = Math.max(1.0, rBase * 0.56);

    const pts = [
      new THREE.Vector2(0, -rootEmbed),
      new THREE.Vector2(rBase, -rootEmbed),
      new THREE.Vector2(rBase, cylH - rootEmbed),
      new THREE.Vector2(rTip, effHeight),
      new THREE.Vector2(0, effHeight),
    ];
    geo = new THREE.LatheGeometry(pts, 20);
  }

  const prepped = prepareGeometryForCSG(geo);
  geo.dispose();
  return prepped;
}

/**
 * Computes safe, collision-free registration key coordinates on the parting plane.
 * Evaluates figure silhouette clearance on the parting slice, outer block edge margin,
 * and pour-channel clearance so keys never breach the cavity or exterior walls.
 */
export function computeRegistrationKeyLayout(
  figureGeo: THREE.BufferGeometry,
  block: BlockDimensions,
  config: MouldConfig,
): { placements: KeyPlacement[]; warnings: string[] } {
  const warnings: string[] = [];
  const figPos = figureGeo.getAttribute('position');
  figureGeo.computeBoundingBox();
  const figBox = figureGeo.boundingBox!;

  const isZSplit = config.partingAxis === 'z';
  const planeCoord = config.partingOffsetMm;

  // Tangent axis U is X for Z-split, or Z for X-split. Tangent axis V is Y.
  const blockHalfU = (isZSplit ? block.width : block.depth) * 0.5;
  const blockEdgeMargin =
    (config.blockShape === 'chamfered' ? config.blockChamferMm * 0.72 : 2.5) +
    config.keyDiameterMm * 0.5 +
    2.2;

  const uSafeOuter = Math.max(12, blockHalfU - blockEdgeMargin);
  const vSafeMin = block.yMin + config.keyDiameterMm * 0.5 + 3.0;
  const vSafeMax = block.yMax - config.keyDiameterMm * 0.5 - 3.0;

  // Measure the figure's actual cross-sectional extent near the parting plane (±8mm band)
  // so keys sit comfortably in the solid flange around the silhouette.
  let sliceMinU = Infinity;
  let sliceMaxU = -Infinity;
  const bandHalf = Math.max(8, config.keyHeightMm + 2);

  if (figPos) {
    const arr = figPos.array as Float32Array;
    for (let i = 0; i < arr.length; i += 3) {
      const x = arr[i];
      const z = arr[i + 2];
      const normalCoord = isZSplit ? z : x;
      const uCoord = isZSplit ? x : z;

      if (Math.abs(normalCoord - planeCoord) <= bandHalf) {
        if (uCoord < sliceMinU) sliceMinU = uCoord;
        if (uCoord > sliceMaxU) sliceMaxU = uCoord;
      }
    }
  }

  if (!Number.isFinite(sliceMinU)) {
    sliceMinU = isZSplit ? figBox.min.x : figBox.min.z;
    sliceMaxU = isZSplit ? figBox.max.x : figBox.max.z;
  }

  const keyClearance = config.keyDiameterMm * 0.5 + config.keyToleranceMm + 3.2;

  // For cylindrical drums, outer radius constrains corner U as a function of depth
  const effectiveOuterU =
    config.blockShape === 'cylindrical'
      ? Math.sqrt(Math.max(100, blockHalfU * blockHalfU - planeCoord * planeCoord)) -
        config.keyDiameterMm * 0.5 -
        2.5
      : uSafeOuter;

  const uLeft = Math.max(-effectiveOuterU, Math.min(-10, sliceMinU - keyClearance));
  const uRight = Math.min(effectiveOuterU, Math.max(10, sliceMaxU + keyClearance));

  // Verify radial clearance against the figure bounding box & pour opening
  const figHalfU = isZSplit
    ? Math.max(Math.abs(figBox.min.x), Math.abs(figBox.max.x))
    : Math.max(Math.abs(figBox.min.z), Math.abs(figBox.max.z));

  const placeULeft = -Math.max(Math.abs(uLeft), Math.min(effectiveOuterU, figHalfU + keyClearance));
  const placeURight = Math.max(Math.abs(uRight), Math.min(effectiveOuterU, figHalfU + keyClearance));

  const uLeftFinal = THREE.MathUtils.lerp(placeULeft, -effectiveOuterU, 0.45);
  const uRightFinal = THREE.MathUtils.lerp(placeURight, effectiveOuterU, 0.45);

  if (effectiveOuterU - figHalfU < config.keyDiameterMm + 3.5) {
    warnings.push(
      'Wall thickness is tight for the current key diameter; consider increasing wall thickness or reducing key diameter.',
    );
  }

  // Generate candidate vertical V positions
  const figMidV = (figBox.min.y + figBox.max.y) * 0.5;
  const vLow = Math.max(vSafeMin, figBox.min.y + config.keyDiameterMm * 0.5 + 2);
  const vHigh = Math.min(vSafeMax, figBox.max.y - config.keyDiameterMm * 0.5 - 2);
  const vTopCenter = Math.min(vSafeMax, figBox.max.y + keyClearance);

  const candidates: Array<{ id: string; u: number; v: number; isAsym: boolean }> = [];

  if (config.keyCount === 4) {
    candidates.push(
      { id: 'K1_BL', u: uLeftFinal, v: vLow, isAsym: false },
      { id: 'K2_BR', u: uRightFinal, v: vLow, isAsym: false },
      { id: 'K3_TL', u: uLeftFinal, v: vHigh, isAsym: false },
      { id: 'K4_TR', u: uRightFinal, v: vHigh, isAsym: false },
    );
  } else if (config.keyCount === 6) {
    candidates.push(
      { id: 'K1_BL', u: uLeftFinal, v: vLow, isAsym: false },
      { id: 'K2_BR', u: uRightFinal, v: vLow, isAsym: false },
      { id: 'K3_ML', u: uLeftFinal, v: figMidV, isAsym: false },
      { id: 'K4_MR', u: uRightFinal, v: figMidV, isAsym: false },
      { id: 'K5_TL', u: uLeftFinal, v: vHigh, isAsym: false },
      { id: 'K6_TR', u: uRightFinal, v: vHigh, isAsym: false },
    );
  } else {
    // 8 keys: 6 side keys + 2 top crown keys (avoiding bottom pour hole!)
    const uTopSpan = Math.min(uRightFinal * 0.65, Math.max(14, blockHalfU * 0.45));
    candidates.push(
      { id: 'K1_BL', u: uLeftFinal, v: vLow, isAsym: false },
      { id: 'K2_BR', u: uRightFinal, v: vLow, isAsym: false },
      { id: 'K3_ML', u: uLeftFinal, v: figMidV, isAsym: false },
      { id: 'K4_MR', u: uRightFinal, v: figMidV, isAsym: false },
      { id: 'K5_TL', u: uLeftFinal, v: vHigh, isAsym: false },
      { id: 'K6_TR', u: uRightFinal, v: vHigh, isAsym: false },
      { id: 'K7_CL', u: -uTopSpan, v: vTopCenter, isAsym: false },
      { id: 'K8_CR', u: uTopSpan, v: vTopCenter, isAsym: false },
    );
  }

  // Poka-Yoke foolproof asymmetric offset on the top-right key so halves cannot be inverted
  if (config.pokaYokeOffset && candidates.length >= 4) {
    const target = candidates[3];
    const shift = Math.min(7.5, Math.max(3.5, (vHigh - vLow) * 0.08));
    target.v = THREE.MathUtils.clamp(target.v - shift, vSafeMin, vSafeMax);
    target.isAsym = true;
  }

  // Pour hole exclusion guard (ensure no key overlaps the bottom pour bore)
  const pourExclusionR = config.pourDiameterMm * 0.5 + config.pourFunnelFlareMm + config.keyDiameterMm * 0.5 + 2;

  const placements: KeyPlacement[] = candidates.map((c) => {
    let finalU = c.u;
    if (c.v <= figBox.min.y + 8 && Math.abs(finalU) < pourExclusionR) {
      finalU = (finalU >= 0 ? 1 : -1) * Math.min(effectiveOuterU, pourExclusionR);
    }

    const worldPos: [number, number, number] = isZSplit
      ? [finalU, c.v, planeCoord]
      : [planeCoord, c.v, finalU];

    return {
      id: c.id,
      u: finalU,
      v: c.v,
      worldPos,
      isAsymmetric: c.isAsym,
    };
  });

  return { placements, warnings };
}

/**
 * Generates positioned Male Pin geometries (for Half A on +axis side)
 * and Female Socket Cutter geometries (for Half B on -axis side)
 * oriented perpendicular to the chosen parting plane.
 */
export function buildRegistrationKeyPair(
  figureGeo: THREE.BufferGeometry,
  block: BlockDimensions,
  config: MouldConfig,
): KeyPairGeometries {
  const { placements, warnings } = computeRegistrationKeyLayout(figureGeo, block, config);

  const maleTemplate = createSingleKeyGeometry(
    config.keyProfile,
    config.keyDiameterMm,
    config.keyHeightMm,
    config.keyToleranceMm,
    false,
  );
  const femaleTemplate = createSingleKeyGeometry(
    config.keyProfile,
    config.keyDiameterMm,
    config.keyHeightMm,
    config.keyToleranceMm,
    true,
  );

  // Align local +Y protrusion vector to point from Half A (+axis) into Half B (-axis)
  // For Z-split: Half A is on +Z, Half B is on -Z -> pins protrude toward -Z (rotateX(-PI/2))
  // For X-split: Half A is on +X, Half B is on -X -> pins protrude toward -X (rotateZ(+PI/2))
  const orientMatrix = new THREE.Matrix4();
  if (config.partingAxis === 'z') {
    orientMatrix.makeRotationX(-Math.PI / 2);
  } else {
    orientMatrix.makeRotationZ(Math.PI / 2);
  }

  const malePins: THREE.BufferGeometry[] = [];
  const femaleCutters: THREE.BufferGeometry[] = [];

  for (const p of placements) {
    const trans = new THREE.Matrix4().makeTranslation(p.worldPos[0], p.worldPos[1], p.worldPos[2]);
    const fullMat = new THREE.Matrix4().multiplyMatrices(trans, orientMatrix);

    const mPin = maleTemplate.clone();
    mPin.applyMatrix4(fullMat);
    malePins.push(mPin);

    const fCut = femaleTemplate.clone();
    fCut.applyMatrix4(fullMat);
    femaleCutters.push(fCut);
  }

  maleTemplate.dispose();
  femaleTemplate.dispose();

  return {
    malePins,
    femaleCutters,
    placements,
    warnings,
  };
}
