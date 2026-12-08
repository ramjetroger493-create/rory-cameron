import type * as THREE from 'three';

export type PresetFigureId = 'kaiju' | 'bot' | 'mochi';

export type OuterBlockShape = 'rectangular' | 'chamfered' | 'cylindrical';

export type PartingAxis = 'z' | 'x';

export type KeyProfile = 'conical' | 'dovetail' | 'hemisphere' | 'stepped';

export type CastingSurfaceMode = 'matte' | 'gloss';

export type ViewMode = 'assembly' | 'cutaway' | 'cast_preview' | 'print_plate';

export type CameraPreset = 'iso' | 'front' | 'top' | 'pour_bottom';

export type VinylSwatchId = 'cream' | 'charcoal' | 'vermilion' | 'mint' | 'cobalt';

export type BoltSize = 'M4' | 'M5' | 'M6' | 'M8';

export interface MouldConfig {
  // Figure & orientation
  figureName: string;
  presetId: PresetFigureId | 'custom';
  figureHeightMm: number;
  rotXDeg: number;
  rotYDeg: number;
  rotZDeg: number;

  // Outer block parameters
  blockShape: OuterBlockShape;
  wallThicknessMm: number;
  baseThicknessMm: number;
  topThicknessMm: number;
  blockChamferMm: number;
  conformTightly: boolean;

  // Open pour & plug parameters
  pourDiameterMm: number;
  pourTaperDeg: number;
  pourFunnelFlareMm: number;
  plugToleranceMm: number;
  plugFlangeHeightMm: number;
  plugGripHeightMm: number;

  // Two-part split & registration keys
  partingAxis: PartingAxis;
  partingOffsetMm: number;
  keyProfile: KeyProfile;
  keyCount: 4 | 6 | 8;
  keyDiameterMm: number;
  keyHeightMm: number;
  keyToleranceMm: number;
  pokaYokeOffset: boolean;

  // Side boltable clamping fixtures
  enableBoltFixtures: boolean;
  boltSize: BoltSize;
  boltCountPerSide: 2 | 3;
  boltFlangeWidthMm: number;
  boltCaptiveNutPocket: boolean;

  // Casting surface finish (Matte vs Gloss)
  surfaceMode: CastingSurfaceMode;
  matteStippleDepthMm: number;
  matteGrainFrequency: number;
  matteApplyGeometryTexture: boolean;
  glossSmoothIterations: number;
  glossCoatAllowanceMm: number;
  glossClearcoatLevel: number;

  // Viewport & preview options
  viewMode: ViewMode;
  explodedFactor: number; // 0 to 1
  showGhostFigure: boolean;
  vinylSwatch: VinylSwatchId;
}

export interface KeyPlacement {
  id: string;
  u: number; // coordinate along tangent axis 1 on parting plane
  v: number; // coordinate along tangent axis 2 (Y) on parting plane
  worldPos: [number, number, number];
  isAsymmetric: boolean;
}

export interface MouldStats {
  figureBoundsMm: [number, number, number];
  blockBoundsMm: [number, number, number];
  sourceTriangles: number;
  cavityTriangles: number;
  halfATriangles: number;
  halfBTriangles: number;
  plugTriangles: number;
  keyCountPlaced: number;
  boltCountPlaced: number;
  keyWarnings: string[];
  estimatedVolumeCm3: number;
  buildTimeMs: number;
}

export interface GeneratedMouldResult {
  halfAGeometry: THREE.BufferGeometry;
  halfBGeometry: THREE.BufferGeometry;
  plugGeometry: THREE.BufferGeometry;
  figurePreviewGeometry: THREE.BufferGeometry;
  keyPlacements: KeyPlacement[];
  stats: MouldStats;
}

export type DockTab = 'figure' | 'split_keys' | 'bolts' | 'pour_plug' | 'surface' | 'export';
