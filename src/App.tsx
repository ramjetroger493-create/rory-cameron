import { useCallback, useEffect, useRef, useState } from 'react';
import type * as THREE from 'three';
import {
  clearMouldEngineCache,
  exportCompletePlateSTL,
  exportPartToSTL,
  generateRotocastMould,
} from './cad/mouldEngine';
import { buildPresetFigureGeometry, parseSTLBuffer } from './cad/stlGeometry';
import ControlDock from './components/ControlDock';
import { OfflineBanner } from './components/DesktopAppControl';
import GitHubExeCompilerModal from './components/GitHubExeCompilerModal';
import TopBar from './components/TopBar';
import Viewport3D from './components/Viewport3D';
import type {
  CameraPreset,
  DockTab,
  GeneratedMouldResult,
  MouldConfig,
  PresetFigureId,
} from './types/mould';

interface ElectronDesktopAPI {
  isElectron: boolean;
  openSTLDialog: () => Promise<{ name: string; data: Uint8Array } | null>;
  onMenuCommand: (callback: (command: string) => void) => () => void;
}

declare global {
  interface Window {
    desktopAPI?: ElectronDesktopAPI;
  }
}

const INITIAL_CONFIG: MouldConfig = {
  figureName: 'astro_kaiju.stl',
  presetId: 'kaiju',
  figureHeightMm: 112,
  rotXDeg: 0,
  rotYDeg: 0,
  rotZDeg: 0,

  blockShape: 'chamfered',
  wallThicknessMm: 18,
  baseThicknessMm: 18,
  topThicknessMm: 14,
  blockChamferMm: 10,
  conformTightly: true,

  pourDiameterMm: 28,
  pourTaperDeg: 3.5,
  pourFunnelFlareMm: 3.5,
  plugToleranceMm: 0.2,
  plugFlangeHeightMm: 4.5,
  plugGripHeightMm: 14,

  partingAxis: 'z',
  partingOffsetMm: 0,
  keyProfile: 'conical',
  keyCount: 6,
  keyDiameterMm: 8.5,
  keyHeightMm: 6.5,
  keyToleranceMm: 0.2,
  pokaYokeOffset: true,

  enableBoltFixtures: true,
  boltSize: 'M5',
  boltCountPerSide: 2,
  boltFlangeWidthMm: 16,
  boltCaptiveNutPocket: true,

  surfaceMode: 'matte',
  matteStippleDepthMm: 0.12,
  matteGrainFrequency: 1.6,
  matteApplyGeometryTexture: true,
  glossSmoothIterations: 4,
  glossCoatAllowanceMm: 0.08,
  glossClearcoatLevel: 0.95,

  viewMode: 'assembly',
  explodedFactor: 0.45,
  showGhostFigure: true,
  vinylSwatch: 'cream',
};

function disposeResult(res: GeneratedMouldResult | null) {
  if (!res) return;
  res.halfAGeometry.dispose();
  res.halfBGeometry.dispose();
  res.plugGeometry.dispose();
  res.figurePreviewGeometry.dispose();
}

export default function App() {
  const [config, setConfig] = useState<MouldConfig>(INITIAL_CONFIG);
  const [activeTab, setActiveTab] = useState<DockTab>('figure');
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [cameraPreset, setCameraPreset] = useState<CameraPreset>('iso');
  const [cameraTrigger, setCameraTrigger] = useState(0);

  const [result, setResult] = useState<GeneratedMouldResult | null>(null);
  const [isBuilding, setIsBuilding] = useState(true);
  const [buildStatus, setBuildStatus] = useState('Building initial rotocast mould...');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showExeCompiler, setShowExeCompiler] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const sourceGeoRef = useRef<THREE.BufferGeometry | null>(null);
  const sourceVersionRef = useRef(1);
  const currentResultRef = useRef<GeneratedMouldResult | null>(null);
  const rebuildVersionRef = useRef(0);

  // Trigger CSG rebuild whenever geometric config changes (excluding pure viewport display props)
  const geoDependencyKey = JSON.stringify({
    presetId: config.presetId,
    figureName: config.figureName,
    figureHeightMm: config.figureHeightMm,
    rotXDeg: config.rotXDeg,
    rotYDeg: config.rotYDeg,
    rotZDeg: config.rotZDeg,
    blockShape: config.blockShape,
    wallThicknessMm: config.wallThicknessMm,
    baseThicknessMm: config.baseThicknessMm,
    topThicknessMm: config.topThicknessMm,
    blockChamferMm: config.blockChamferMm,
    conformTightly: config.conformTightly,
    pourDiameterMm: config.pourDiameterMm,
    pourTaperDeg: config.pourTaperDeg,
    pourFunnelFlareMm: config.pourFunnelFlareMm,
    plugToleranceMm: config.plugToleranceMm,
    partingAxis: config.partingAxis,
    partingOffsetMm: config.partingOffsetMm,
    keyProfile: config.keyProfile,
    keyCount: config.keyCount,
    keyDiameterMm: config.keyDiameterMm,
    keyHeightMm: config.keyHeightMm,
    keyToleranceMm: config.keyToleranceMm,
    pokaYokeOffset: config.pokaYokeOffset,
    enableBoltFixtures: config.enableBoltFixtures,
    boltSize: config.boltSize,
    boltCountPerSide: config.boltCountPerSide,
    boltFlangeWidthMm: config.boltFlangeWidthMm,
    boltCaptiveNutPocket: config.boltCaptiveNutPocket,
    surfaceMode: config.surfaceMode,
    matteStippleDepthMm: config.matteStippleDepthMm,
    matteGrainFrequency: config.matteGrainFrequency,
    matteApplyGeometryTexture: config.matteApplyGeometryTexture,
    glossSmoothIterations: config.glossSmoothIterations,
    glossCoatAllowanceMm: config.glossCoatAllowanceMm,
  });

  const scheduleRebuild = useCallback((cfg: MouldConfig, immediate = false) => {
    const version = ++rebuildVersionRef.current;
    setErrorMsg(null);
    if (immediate) {
      setIsBuilding(true);
      setBuildStatus('Building rotocast mould...');
    }

    const run = () => {
      if (version !== rebuildVersionRef.current) return;
      const src = sourceGeoRef.current;
      if (!src) return;

      try {
        const nextResult = generateRotocastMould(src, cfg, sourceVersionRef.current);
        if (version !== rebuildVersionRef.current) {
          disposeResult(nextResult);
          return;
        }
        const prev = currentResultRef.current;
        currentResultRef.current = nextResult;
        setResult(nextResult);
        setIsBuilding(false);
        if (prev) {
          setTimeout(() => disposeResult(prev), 50);
        }
      } catch (err) {
        if (version !== rebuildVersionRef.current) return;
        setIsBuilding(false);
        setErrorMsg(
          err instanceof Error
            ? `Mould boolean operation failed: ${err.message}. Verify your STL is watertight.`
            : 'Failed to generate mould geometry.',
        );
      }
    };

    if (immediate) {
      setTimeout(run, 16);
      return undefined;
    }
    return setTimeout(run, 50);
  }, []);

  // Initialize default preset figure once
  useEffect(() => {
    sourceGeoRef.current = buildPresetFigureGeometry('kaiju');
    scheduleRebuild(INITIAL_CONFIG, true);

    return () => {
      sourceGeoRef.current?.dispose();
      disposeResult(currentResultRef.current);
      clearMouldEngineCache();
    };
  }, [scheduleRebuild]);

  // Debounced rebuild on parameter updates
  const isFirstMountRef = useRef(true);
  useEffect(() => {
    if (isFirstMountRef.current) {
      isFirstMountRef.current = false;
      return;
    }
    const timer = scheduleRebuild(config, false);
    return () => {
      if (timer) clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [geoDependencyKey]);

  // Keyboard shortcuts: H toggles dock, E toggles exploded view
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;

      if (e.key === 'h' || e.key === 'H') {
        setDockCollapsed((prev) => !prev);
      } else if (e.key === 'e' || e.key === 'E') {
        setConfig((prev) => ({
          ...prev,
          viewMode: 'assembly',
          explodedFactor: prev.explodedFactor > 0.1 ? 0 : 0.72,
        }));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const handleUpdateConfig = useCallback((patch: Partial<MouldConfig>) => {
    setConfig((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleSelectPreset = useCallback((presetId: PresetFigureId) => {
    const oldSrc = sourceGeoRef.current;
    sourceGeoRef.current = buildPresetFigureGeometry(presetId);
    sourceVersionRef.current += 1;
    oldSrc?.dispose();

    const names: Record<PresetFigureId, string> = {
      kaiju: 'astro_kaiju.stl',
      bot: 'mecha_bot.stl',
      mochi: 'mochi_spirit.stl',
    };

    setConfig((prev) => ({
      ...prev,
      presetId,
      figureName: names[presetId],
      rotXDeg: 0,
      rotYDeg: 0,
      rotZDeg: 0,
    }));
  }, []);

  const loadSTLBuffer = useCallback((fileName: string, buffer: ArrayBuffer) => {
    setIsBuilding(true);
    setBuildStatus(`Loading ${fileName}...`);
    setErrorMsg(null);

    try {
      const parsed = parseSTLBuffer(buffer);
      const oldSrc = sourceGeoRef.current;
      sourceGeoRef.current = parsed;
      sourceVersionRef.current += 1;
      oldSrc?.dispose();

      setConfig((prev) => ({
        ...prev,
        presetId: 'custom',
        figureName: fileName,
        rotXDeg: 0,
        rotYDeg: 0,
        rotZDeg: 0,
      }));
    } catch (err) {
      setIsBuilding(false);
      setErrorMsg(err instanceof Error ? err.message : 'Unable to parse STL file.');
    }
  }, []);

  const handleSTLFile = useCallback(
    async (file: File) => {
      if (!file.name.toLowerCase().endsWith('.stl')) {
        setErrorMsg('Please select a binary or ASCII .stl mesh file.');
        return;
      }

      try {
        const buffer = await file.arrayBuffer();
        loadSTLBuffer(file.name, buffer);
      } catch (err) {
        setIsBuilding(false);
        setErrorMsg(err instanceof Error ? err.message : 'Unable to read STL file.');
      }
    },
    [loadSTLBuffer],
  );

  const handleTriggerUpload = useCallback(async () => {
    const api = window.desktopAPI;
    if (api?.isElectron) {
      try {
        const chosen = await api.openSTLDialog();
        if (chosen) {
          const copy = new Uint8Array(chosen.data);
          loadSTLBuffer(chosen.name, copy.buffer);
        }
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Unable to open STL file.');
      }
      return;
    }
    fileInputRef.current?.click();
  }, [loadSTLBuffer]);

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      void handleSTLFile(file);
    }
    e.target.value = '';
  };

  const handleSelectCamera = useCallback((preset: CameraPreset) => {
    setCameraPreset(preset);
    setCameraTrigger((c) => c + 1);
  }, []);

  const handleExportPart = useCallback(
    (part: 'halfA' | 'halfB' | 'plug' | 'plate') => {
      if (!result) return;
      const base = config.figureName.replace(/\.stl$/i, '').replace(/[^a-zA-Z0-9_-]+/g, '_');
      if (part === 'halfA') {
        exportPartToSTL(
          result.halfAGeometry,
          'halfA',
          config.partingAxis,
          `${base}_mould_half_A_${config.surfaceMode}.stl`,
        );
      } else if (part === 'halfB') {
        exportPartToSTL(
          result.halfBGeometry,
          'halfB',
          config.partingAxis,
          `${base}_mould_half_B_${config.surfaceMode}.stl`,
        );
      } else if (part === 'plug') {
        exportPartToSTL(
          result.plugGeometry,
          'plug',
          config.partingAxis,
          `${base}_pour_plug.stl`,
        );
      } else {
        exportCompletePlateSTL(result, config.partingAxis, `${base}_${config.surfaceMode}`);
      }
    },
    [result, config.figureName, config.partingAxis, config.surfaceMode],
  );

  const menuHandlersRef = useRef({
    onOpenStl: handleTriggerUpload,
    onExportPart: handleExportPart,
  });
  menuHandlersRef.current = {
    onOpenStl: handleTriggerUpload,
    onExportPart: handleExportPart,
  };

  useEffect(() => {
    const api = window.desktopAPI;
    if (!api?.onMenuCommand) return undefined;

    return api.onMenuCommand((command) => {
      switch (command) {
        case 'open-stl':
          void menuHandlersRef.current.onOpenStl();
          break;
        case 'export-half-a':
          menuHandlersRef.current.onExportPart('halfA');
          break;
        case 'export-half-b':
          menuHandlersRef.current.onExportPart('halfB');
          break;
        case 'export-plug':
          menuHandlersRef.current.onExportPart('plug');
          break;
        case 'export-plate':
          menuHandlersRef.current.onExportPart('plate');
          break;
        case 'open-compiler':
          setShowExeCompiler(true);
          break;
        case 'view-assembly':
          handleUpdateConfig({ viewMode: 'assembly' });
          break;
        case 'view-cutaway':
          handleUpdateConfig({ viewMode: 'cutaway' });
          break;
        case 'view-cast':
          handleUpdateConfig({ viewMode: 'cast_preview' });
          break;
        case 'view-plate':
          handleUpdateConfig({ viewMode: 'print_plate' });
          break;
        case 'toggle-explode':
          setConfig((prev) => ({
            ...prev,
            viewMode: 'assembly',
            explodedFactor: prev.explodedFactor > 0.1 ? 0 : 0.72,
          }));
          break;
        case 'toggle-dock':
          setDockCollapsed((prev) => !prev);
          break;
      }
    });
  }, [handleUpdateConfig]);

  return (
    <div className="flex flex-col w-screen h-screen overflow-hidden bg-[#101318] text-slate-100">
      <OfflineBanner />
      <input
        ref={fileInputRef}
        type="file"
        accept=".stl"
        className="hidden"
        onChange={handleFileInputChange}
      />

      <TopBar
        viewMode={config.viewMode}
        onChangeViewMode={(mode) => handleUpdateConfig({ viewMode: mode })}
        onSelectCamera={handleSelectCamera}
        onTriggerUpload={handleTriggerUpload}
      />

      <main className="relative flex-1 w-full overflow-hidden">
        <Viewport3D
          result={result}
          config={config}
          cameraPreset={cameraPreset}
          cameraTrigger={cameraTrigger}
          isBuilding={isBuilding}
          buildStatus={buildStatus}
          onDropSTLFile={handleSTLFile}
        />

        {/* Quiet top-left camera angle bar & live figure bounds */}
        <div className="pointer-events-auto absolute top-4 left-4 z-10 flex flex-col gap-1.5">
          <div className="flex items-center gap-1 p-1 rounded-lg bg-[#161b22]/92 border border-white/10">
            {(
              [
                { id: 'iso', label: 'Iso' },
                { id: 'front', label: 'Front' },
                { id: 'top', label: 'Top' },
                { id: 'pour_bottom', label: 'Pour' },
              ] as Array<{ id: CameraPreset; label: string }>
            ).map((cam) => (
              <button
                key={cam.id}
                type="button"
                onClick={() => handleSelectCamera(cam.id)}
                className={`px-2.5 py-1 rounded text-[11px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  cameraPreset === cam.id
                    ? 'bg-slate-800 text-amber-300'
                    : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                {cam.label}
              </button>
            ))}
          </div>

          {result && (
            <div className="px-1 text-[11px] font-mono-cad text-slate-400">
              <span>{config.figureName}</span>
              <span className="mx-1.5" aria-hidden="true">·</span>
              <span>
                {result.stats.figureBoundsMm[0]}×{result.stats.figureBoundsMm[1]}×
                {result.stats.figureBoundsMm[2]} mm
              </span>
            </div>
          )}
        </div>

        {/* Non-blocking error banner if an uploaded STL fails manifold CSG */}
        {errorMsg && (
          <div className="absolute top-4 right-4 z-20 max-w-sm p-3 rounded-lg bg-[#231517] border border-red-500/40 text-xs text-red-200 shadow-xl">
            <div className="flex items-start justify-between gap-3">
              <span>{errorMsg}</span>
              <button
                type="button"
                onClick={() => setErrorMsg(null)}
                className="text-red-300 hover:text-white font-semibold cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}

        <ControlDock
          config={config}
          result={result}
          activeTab={activeTab}
          collapsed={dockCollapsed}
          onToggleCollapse={() => setDockCollapsed((c) => !c)}
          onChangeTab={setActiveTab}
          onUpdateConfig={handleUpdateConfig}
          onSelectPreset={handleSelectPreset}
          onTriggerUpload={handleTriggerUpload}
          onSelectCamera={handleSelectCamera}
          onExportPart={handleExportPart}
          onOpenExeCompiler={() => setShowExeCompiler(true)}
        />

        <GitHubExeCompilerModal
          isOpen={showExeCompiler}
          onClose={() => setShowExeCompiler(false)}
        />
      </main>
    </div>
  );
}
