import {
  ChevronDown,
  ChevronUp,
  Cpu,
  Download,
  Github,
  RotateCw,
  Upload,
} from 'lucide-react';
import DesktopAppControl from './DesktopAppControl';
import type {
  BoltSize,
  CameraPreset,
  DockTab,
  GeneratedMouldResult,
  KeyProfile,
  MouldConfig,
  OuterBlockShape,
  PartingAxis,
  PresetFigureId,
  ViewMode,
  VinylSwatchId,
} from '../types/mould';

interface ControlDockProps {
  config: MouldConfig;
  result: GeneratedMouldResult | null;
  activeTab: DockTab;
  collapsed: boolean;
  onToggleCollapse: () => void;
  onChangeTab: (tab: DockTab) => void;
  onUpdateConfig: (patch: Partial<MouldConfig>) => void;
  onSelectPreset: (preset: PresetFigureId) => void;
  onTriggerUpload: () => void;
  onSelectCamera: (preset: CameraPreset) => void;
  onExportPart: (part: 'halfA' | 'halfB' | 'plug' | 'plate') => void;
  onOpenExeCompiler: () => void;
}

const TABS: Array<{ id: DockTab; label: string }> = [
  { id: 'figure', label: 'Figure & Block' },
  { id: 'split_keys', label: 'Split & Keys' },
  { id: 'bolts', label: 'Side Bolts' },
  { id: 'pour_plug', label: 'Pour & Plug' },
  { id: 'surface', label: 'Surface Finish' },
  { id: 'export', label: 'Export STLs' },
];

function SliderField({
  label,
  value,
  min,
  max,
  step,
  unit,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit: string;
  onChange: (val: number) => void;
}) {
  return (
    <label className="flex flex-col gap-1.5 min-w-0">
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="text-slate-300 truncate">{label}</span>
        <span className="font-mono-cad text-amber-300 shrink-0">
          {Number.isInteger(step) ? value : value.toFixed(step < 0.1 ? 2 : 1)} {unit}
        </span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(parseFloat(e.target.value))}
        className="cad-slider w-full"
      />
    </label>
  );
}

export default function ControlDock({
  config,
  result,
  activeTab,
  collapsed,
  onToggleCollapse,
  onChangeTab,
  onUpdateConfig,
  onSelectPreset,
  onTriggerUpload,
  onSelectCamera,
  onExportPart,
  onOpenExeCompiler,
}: ControlDockProps) {
  const stats = result?.stats;

  return (
    <div
      className="fixed bottom-3 inset-x-0 mx-auto z-20 flex flex-col items-center w-[min(960px,95vw)] pointer-events-none transition-transform duration-200 ease-out"
      style={{
        transform: collapsed ? 'translateY(calc(100% - 20px))' : 'translateY(0)',
      }}
    >
      {/* Top edge collapse toggle + quick Exploded slider */}
      <div className="pointer-events-auto flex items-center gap-3 mb-1.5">
        <button
          type="button"
          onClick={onToggleCollapse}
          className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md bg-[#181d25] border border-white/12 text-xs font-medium text-slate-200 hover:text-amber-300 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          {collapsed ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          <span>{collapsed ? 'Show Controls (H)' : 'Hide Controls (H)'}</span>
        </button>

        {!collapsed && (
          <div className="hidden sm:flex items-center gap-2.5 px-3 py-1 rounded-md bg-[#181d25] border border-white/12 text-xs text-slate-300">
            <span className="whitespace-nowrap">Explode</span>
            <input
              type="range"
              min={0}
              max={1}
              step={0.02}
              value={config.explodedFactor}
              onChange={(e) =>
                onUpdateConfig({
                  explodedFactor: parseFloat(e.target.value),
                  viewMode: config.viewMode === 'cast_preview' || config.viewMode === 'print_plate' ? 'assembly' : config.viewMode,
                })
              }
              className="cad-slider w-24"
              aria-label="Exploded view separation"
            />
            <span className="font-mono-cad text-slate-400 w-9 text-right">
              {Math.round(config.explodedFactor * 100)}%
            </span>
          </div>
        )}

        <DesktopAppControl onOpenExeCompiler={onOpenExeCompiler} />

        <button
          type="button"
          onClick={onOpenExeCompiler}
          className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md bg-[#181d25] border border-white/12 text-xs font-medium text-slate-200 hover:text-amber-300 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Github className="w-3.5 h-3.5 text-amber-400" />
          <span>Compile .EXE</span>
        </button>
      </div>

      {/* Main Engineering Dock Surface (Solid opaque dark graphite, zero backdrop-blur) */}
      <section className="pointer-events-auto w-full rounded-xl bg-[#161b22] border border-white/12 shadow-2xl overflow-hidden">
        {/* Clean unboxed metadata + tab bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 border-b border-white/8 bg-[#12161c]">
          <div className="flex items-center gap-1 overflow-x-auto">
            {TABS.map((tab) => {
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => onChangeTab(tab.id)}
                  className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    isActive
                      ? 'bg-amber-500 text-slate-950 font-semibold'
                      : 'text-slate-400 hover:text-slate-100 hover:bg-white/5'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          {/* Static CAD Spec Readout (no pills, unboxed tabular text with · separators) */}
          {stats && (
            <div className="hidden lg:flex items-center gap-2 text-[11px] font-mono-cad text-slate-400 whitespace-nowrap">
              <span>
                Block {stats.blockBoundsMm[0]}×{stats.blockBoundsMm[1]}×{stats.blockBoundsMm[2]} mm
              </span>
              <span aria-hidden="true">·</span>
              <span>
                {stats.keyCountPlaced} Keys
              </span>
              {stats.boltCountPlaced > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>
                    {stats.boltCountPlaced}× {config.boltSize} Bolts
                  </span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span className="text-slate-200">
                {config.surfaceMode === 'matte' ? 'Matte Cast' : 'Gloss Finish'}
              </span>
            </div>
          )}
        </div>

        {/* Active Tab Controls */}
        <div className="p-4 max-h-[260px] overflow-y-auto cad-scroll">
          {activeTab === 'figure' && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
              {/* Column 1: Source Figure & STL Upload */}
              <div className="flex flex-col gap-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-200">Source Figure STL</span>
                  <span className="text-[11px] font-mono-cad text-slate-400 truncate max-w-[140px]">
                    {config.figureName}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-1.5 p-1 rounded-lg bg-[#101318] border border-white/8">
                  {(['kaiju', 'bot', 'mochi'] as PresetFigureId[]).map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => onSelectPreset(preset)}
                      className={`px-2 py-1.5 rounded text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                        config.presetId === preset
                          ? 'bg-slate-800 text-amber-300'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {preset === 'kaiju' ? 'Kaiju' : preset === 'bot' ? 'Mecha' : 'Mochi'}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={onTriggerUpload}
                  className="inline-flex items-center justify-center gap-2 px-3 py-2 rounded-lg bg-[#1e242e] hover:bg-[#262e3b] border border-white/10 text-xs font-medium text-slate-100 transition-colors cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5 text-amber-400" />
                  <span>Load Custom .STL File</span>
                </button>
              </div>

              {/* Column 2: Figure Scale & Orientation */}
              <div className="flex flex-col gap-3">
                <SliderField
                  label="Target Figure Height"
                  value={config.figureHeightMm}
                  min={50}
                  max={220}
                  step={2}
                  unit="mm"
                  onChange={(v) => onUpdateConfig({ figureHeightMm: v })}
                />
                <div className="flex items-center justify-between gap-2 pt-1">
                  <span className="text-xs text-slate-300">Orient STL Upright</span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onUpdateConfig({ rotXDeg: (config.rotXDeg + 90) % 360 })}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#101318] border border-white/10 text-[11px] font-mono-cad text-slate-300 hover:text-amber-300 cursor-pointer"
                    >
                      <RotateCw className="w-3 h-3" /> X {config.rotXDeg}°
                    </button>
                    <button
                      type="button"
                      onClick={() => onUpdateConfig({ rotYDeg: (config.rotYDeg + 90) % 360 })}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#101318] border border-white/10 text-[11px] font-mono-cad text-slate-300 hover:text-amber-300 cursor-pointer"
                    >
                      <RotateCw className="w-3 h-3" /> Y {config.rotYDeg}°
                    </button>
                    <button
                      type="button"
                      onClick={() => onUpdateConfig({ rotZDeg: (config.rotZDeg + 90) % 360 })}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#101318] border border-white/10 text-[11px] font-mono-cad text-slate-300 hover:text-amber-300 cursor-pointer"
                    >
                      <RotateCw className="w-3 h-3" /> Z {config.rotZDeg}°
                    </button>
                  </div>
                </div>
                <label className="flex items-center justify-between text-xs text-slate-300 cursor-pointer pt-0.5">
                  <span>Show Cavity Figure Preview</span>
                  <input
                    type="checkbox"
                    checked={config.showGhostFigure}
                    onChange={(e) => onUpdateConfig({ showGhostFigure: e.target.checked })}
                    className="accent-amber-500 w-4 h-4 cursor-pointer"
                  />
                </label>
              </div>

              {/* Column 3: Outer Block Geometry */}
              <div className="flex flex-col gap-3">
                <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-[#101318] border border-white/8">
                  {(
                    [
                      { id: 'rectangular', label: 'Block' },
                      { id: 'chamfered', label: 'Chamfer' },
                      { id: 'cylindrical', label: 'Drum' },
                    ] as Array<{ id: OuterBlockShape; label: string }>
                  ).map((shape) => (
                    <button
                      key={shape.id}
                      type="button"
                      onClick={() => onUpdateConfig({ blockShape: shape.id })}
                      className={`px-2 py-1.5 rounded text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                        config.blockShape === shape.id
                          ? 'bg-slate-800 text-amber-300'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {shape.label}
                    </button>
                  ))}
                </div>
                <SliderField
                  label="Outer Wall Clearance"
                  value={config.wallThicknessMm}
                  min={10}
                  max={36}
                  step={1}
                  unit="mm"
                  onChange={(v) => onUpdateConfig({ wallThicknessMm: v })}
                />
                {config.blockShape === 'chamfered' ? (
                  <SliderField
                    label="Corner Chamfer"
                    value={config.blockChamferMm}
                    min={4}
                    max={24}
                    step={1}
                    unit="mm"
                    onChange={(v) => onUpdateConfig({ blockChamferMm: v })}
                  />
                ) : (
                  <label className="flex items-center justify-between text-xs text-slate-300 cursor-pointer">
                    <span>Amend Tightly to Figure Footprint</span>
                    <input
                      type="checkbox"
                      checked={config.conformTightly}
                      onChange={(e) => onUpdateConfig({ conformTightly: e.target.checked })}
                      className="accent-amber-500 w-4 h-4 cursor-pointer"
                    />
                  </label>
                )}
              </div>
            </div>
          )}

          {activeTab === 'split_keys' && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
              {/* Column 1: Parting Plane */}
              <div className="flex flex-col gap-3">
                <span className="text-xs font-semibold text-slate-200">Parting Plane Split</span>
                <div className="grid grid-cols-2 gap-1.5 p-1 rounded-lg bg-[#101318] border border-white/8">
                  {(
                    [
                      { id: 'z', label: 'Front / Back (Z)' },
                      { id: 'x', label: 'Left / Right (X)' },
                    ] as Array<{ id: PartingAxis; label: string }>
                  ).map((ax) => (
                    <button
                      key={ax.id}
                      type="button"
                      onClick={() => onUpdateConfig({ partingAxis: ax.id })}
                      className={`px-2 py-1.5 rounded text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                        config.partingAxis === ax.id
                          ? 'bg-slate-800 text-amber-300'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {ax.label}
                    </button>
                  ))}
                </div>
                <SliderField
                  label="Parting Seam Offset"
                  value={config.partingOffsetMm}
                  min={-20}
                  max={20}
                  step={0.5}
                  unit="mm"
                  onChange={(v) => onUpdateConfig({ partingOffsetMm: v })}
                />
              </div>

              {/* Column 2: Self-Aligning Registration Key Profile */}
              <div className="flex flex-col gap-3">
                <span className="text-xs font-semibold text-slate-200">Registration Key Geometry</span>
                <div className="grid grid-cols-2 gap-1.5 p-1 rounded-lg bg-[#101318] border border-white/8">
                  {(
                    [
                      { id: 'conical', label: 'Conical Pin' },
                      { id: 'dovetail', label: 'Dovetail' },
                      { id: 'hemisphere', label: 'Dome Key' },
                      { id: 'stepped', label: 'Stepped Dowel' },
                    ] as Array<{ id: KeyProfile; label: string }>
                  ).map((kp) => (
                    <button
                      key={kp.id}
                      type="button"
                      onClick={() => onUpdateConfig({ keyProfile: kp.id })}
                      className={`px-2 py-1.5 rounded text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                        config.keyProfile === kp.id
                          ? 'bg-slate-800 text-amber-300'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {kp.label}
                    </button>
                  ))}
                </div>
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-300">Key Count</span>
                  <div className="flex gap-1">
                    {([4, 6, 8] as const).map((cnt) => (
                      <button
                        key={cnt}
                        type="button"
                        onClick={() => onUpdateConfig({ keyCount: cnt })}
                        className={`px-2.5 py-1 rounded font-mono-cad cursor-pointer ${
                          config.keyCount === cnt
                            ? 'bg-amber-500 text-slate-950 font-semibold'
                            : 'bg-[#101318] text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {cnt}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Column 3: Tolerance & Dimensions */}
              <div className="flex flex-col gap-3">
                <SliderField
                  label="Key Diameter"
                  value={config.keyDiameterMm}
                  min={5}
                  max={14}
                  step={0.5}
                  unit="mm"
                  onChange={(v) => onUpdateConfig({ keyDiameterMm: v })}
                />
                <SliderField
                  label="Print Tolerance Gap"
                  value={config.keyToleranceMm}
                  min={0.08}
                  max={0.45}
                  step={0.02}
                  unit="mm"
                  onChange={(v) => onUpdateConfig({ keyToleranceMm: v })}
                />
                <label className="flex items-center justify-between text-xs text-slate-300 cursor-pointer">
                  <span>Asymmetric Foolproof Indexing</span>
                  <input
                    type="checkbox"
                    checked={config.pokaYokeOffset}
                    onChange={(e) => onUpdateConfig({ pokaYokeOffset: e.target.checked })}
                    className="accent-amber-500 w-4 h-4 cursor-pointer"
                  />
                </label>
              </div>
            </div>
          )}

          {activeTab === 'bolts' && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
              {/* Column 1: Enable & Hardware Size */}
              <div className="flex flex-col gap-3">
                <label className="flex items-center justify-between text-xs font-semibold text-slate-200 cursor-pointer">
                  <span>Enable Side Boltable Fixtures</span>
                  <input
                    type="checkbox"
                    checked={config.enableBoltFixtures}
                    onChange={(e) => onUpdateConfig({ enableBoltFixtures: e.target.checked })}
                    className="accent-amber-500 w-4 h-4 cursor-pointer"
                  />
                </label>

                <div className="flex flex-col gap-1.5">
                  <span className="text-xs text-slate-300">Metric Bolt Hardware</span>
                  <div className="grid grid-cols-4 gap-1 p-1 rounded-lg bg-[#101318] border border-white/8">
                    {(['M4', 'M5', 'M6', 'M8'] as BoltSize[]).map((sz) => (
                      <button
                        key={sz}
                        type="button"
                        disabled={!config.enableBoltFixtures}
                        onClick={() => onUpdateConfig({ boltSize: sz })}
                        className={`px-2 py-1.5 rounded text-xs font-mono-cad transition-colors cursor-pointer disabled:opacity-40 ${
                          config.boltSize === sz
                            ? 'bg-slate-800 text-amber-300 font-semibold'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {sz}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Column 2: Lug Count & Flange Reach */}
              <div className="flex flex-col gap-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-300">Bolt Lugs Per Side</span>
                  <div className="flex gap-1">
                    {([2, 3] as const).map((cnt) => (
                      <button
                        key={cnt}
                        type="button"
                        disabled={!config.enableBoltFixtures}
                        onClick={() => onUpdateConfig({ boltCountPerSide: cnt })}
                        className={`px-3 py-1 rounded font-mono-cad cursor-pointer disabled:opacity-40 ${
                          config.boltCountPerSide === cnt
                            ? 'bg-amber-500 text-slate-950 font-semibold'
                            : 'bg-[#101318] text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {cnt} ({cnt * 2} total)
                      </button>
                    ))}
                  </div>
                </div>

                <SliderField
                  label="Side Flange Width"
                  value={config.boltFlangeWidthMm}
                  min={12}
                  max={26}
                  step={1}
                  unit="mm"
                  onChange={(v) => onUpdateConfig({ boltFlangeWidthMm: v })}
                />
              </div>

              {/* Column 3: Captive Nut Pocket & Info */}
              <div className="flex flex-col gap-3">
                <label className="flex items-center justify-between text-xs text-slate-300 cursor-pointer">
                  <span>Captive Hex Nut &amp; Head Pockets</span>
                  <input
                    type="checkbox"
                    disabled={!config.enableBoltFixtures}
                    checked={config.boltCaptiveNutPocket}
                    onChange={(e) => onUpdateConfig({ boltCaptiveNutPocket: e.target.checked })}
                    className="accent-amber-500 w-4 h-4 cursor-pointer"
                  />
                </label>

                <p className="text-[11px] leading-relaxed text-slate-400">
                  {config.boltCaptiveNutPocket
                    ? `Adds socket-head counterbores on Half A and captive ${config.boltSize} hex-nut capture pockets on Half B for single-wrench clamping during rotocasting.`
                    : `Drills clean ${config.boltSize} clearance through-bores across both clamping flange halves for standard bolt and washer assembly.`}
                </p>
              </div>
            </div>
          )}

          {activeTab === 'pour_plug' && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
              <div className="flex flex-col gap-3">
                <SliderField
                  label="Open Pour Bore Diameter"
                  value={config.pourDiameterMm}
                  min={16}
                  max={56}
                  step={1}
                  unit="mm"
                  onChange={(v) => onUpdateConfig({ pourDiameterMm: v })}
                />
                <SliderField
                  label="Pour Draft Taper Angle"
                  value={config.pourTaperDeg}
                  min={1}
                  max={10}
                  step={0.5}
                  unit="°"
                  onChange={(v) => onUpdateConfig({ pourTaperDeg: v })}
                />
              </div>

              <div className="flex flex-col gap-3">
                <SliderField
                  label="Base Wall Depth"
                  value={config.baseThicknessMm}
                  min={10}
                  max={34}
                  step={1}
                  unit="mm"
                  onChange={(v) => onUpdateConfig({ baseThicknessMm: v })}
                />
                <SliderField
                  label="Pour Funnel Flare"
                  value={config.pourFunnelFlareMm}
                  min={0}
                  max={8}
                  step={0.5}
                  unit="mm"
                  onChange={(v) => onUpdateConfig({ pourFunnelFlareMm: v })}
                />
              </div>

              <div className="flex flex-col gap-3">
                <SliderField
                  label="Plug Radial Clearance"
                  value={config.plugToleranceMm}
                  min={0.08}
                  max={0.45}
                  step={0.02}
                  unit="mm"
                  onChange={(v) => onUpdateConfig({ plugToleranceMm: v })}
                />
                <div className="flex items-center justify-between pt-1">
                  <span className="text-xs text-slate-400">Inspect Bottom Pour Seat</span>
                  <button
                    type="button"
                    onClick={() => onSelectCamera('pour_bottom')}
                    className="px-3 py-1.5 rounded-md bg-[#1e242e] hover:bg-[#262e3b] border border-white/10 text-xs text-amber-300 cursor-pointer"
                  >
                    Focus Pour Opening
                  </button>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'surface' && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
              {/* Column 1: Matte Cast vs Gloss Finish selector */}
              <div className="flex flex-col gap-3">
                <span className="text-xs font-semibold text-slate-200">Casting Surface Option</span>
                <div className="grid grid-cols-2 gap-1.5 p-1 rounded-lg bg-[#101318] border border-white/8">
                  <button
                    type="button"
                    onClick={() => onUpdateConfig({ surfaceMode: 'matte' })}
                    className={`px-3 py-2 rounded text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                      config.surfaceMode === 'matte'
                        ? 'bg-amber-500 text-slate-950 font-semibold'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    Matte Cast
                  </button>
                  <button
                    type="button"
                    onClick={() => onUpdateConfig({ surfaceMode: 'gloss' })}
                    className={`px-3 py-2 rounded text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                      config.surfaceMode === 'gloss'
                        ? 'bg-amber-500 text-slate-950 font-semibold'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    Gloss Finish
                  </button>
                </div>
                <p className="text-[11px] leading-relaxed text-slate-400">
                  {config.surfaceMode === 'matte'
                    ? 'Applies continuous 3D FBM micro-stipple displacement on cavity walls for a velvety sofubi matte vinyl finish.'
                    : 'Applies Taubin volume-preserving smoothing and clearcoat resin allowance for mirror-gloss casts.'}
                </p>
              </div>

              {/* Column 2: Active finish topology controls */}
              {config.surfaceMode === 'matte' ? (
                <div className="flex flex-col gap-3">
                  <SliderField
                    label="Micro-Stipple Depth"
                    value={config.matteStippleDepthMm}
                    min={0.04}
                    max={0.28}
                    step={0.02}
                    unit="mm"
                    onChange={(v) => onUpdateConfig({ matteStippleDepthMm: v })}
                  />
                  <SliderField
                    label="Grain Density"
                    value={config.matteGrainFrequency}
                    min={0.8}
                    max={3.5}
                    step={0.1}
                    unit="cyc"
                    onChange={(v) => onUpdateConfig({ matteGrainFrequency: v })}
                  />
                  <label className="flex items-center justify-between text-xs text-slate-300 cursor-pointer">
                    <span>Bake Micro-Texture into STL Cavity</span>
                    <input
                      type="checkbox"
                      checked={config.matteApplyGeometryTexture}
                      onChange={(e) => onUpdateConfig({ matteApplyGeometryTexture: e.target.checked })}
                      className="accent-amber-500 w-4 h-4 cursor-pointer"
                    />
                  </label>
                </div>
              ) : (
                <div className="flex flex-col gap-3">
                  <SliderField
                    label="Taubin Smooth Passes"
                    value={config.glossSmoothIterations}
                    min={0}
                    max={8}
                    step={1}
                    unit="passes"
                    onChange={(v) => onUpdateConfig({ glossSmoothIterations: v })}
                  />
                  <SliderField
                    label="Resin / Lacquer Coat Allowance"
                    value={config.glossCoatAllowanceMm}
                    min={0}
                    max={0.2}
                    step={0.02}
                    unit="mm"
                    onChange={(v) => onUpdateConfig({ glossCoatAllowanceMm: v })}
                  />
                  <SliderField
                    label="Gloss Clearcoat Sheen"
                    value={config.glossClearcoatLevel}
                    min={0.5}
                    max={1.0}
                    step={0.05}
                    unit=""
                    onChange={(v) => onUpdateConfig({ glossClearcoatLevel: v })}
                  />
                </div>
              )}

              {/* Column 3: Cast Toy Preview & Vinyl Colorway */}
              <div className="flex flex-col gap-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-200">Preview Surface</span>
                  <div className="flex gap-1">
                    {(
                      [
                        { id: 'cutaway', label: 'Cavity' },
                        { id: 'cast_preview', label: 'Cast Toy' },
                      ] as Array<{ id: ViewMode; label: string }>
                    ).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => onUpdateConfig({ viewMode: m.id })}
                        className={`px-2.5 py-1 rounded text-[11px] font-medium cursor-pointer ${
                          config.viewMode === m.id
                            ? 'bg-slate-800 text-amber-300'
                            : 'bg-[#101318] text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-xs text-slate-300">Vinyl Test Color</span>
                  <div className="flex items-center gap-2">
                    {(
                      [
                        { id: 'cream', hex: '#eae2d3' },
                        { id: 'charcoal', hex: '#262a33' },
                        { id: 'vermilion', hex: '#e04f26' },
                        { id: 'mint', hex: '#74c7b0' },
                        { id: 'cobalt', hex: '#2b5ec7' },
                      ] as Array<{ id: VinylSwatchId; hex: string }>
                    ).map((sw) => (
                      <button
                        key={sw.id}
                        type="button"
                        onClick={() =>
                          onUpdateConfig({ vinylSwatch: sw.id, viewMode: 'cast_preview' })
                        }
                        aria-label={`Vinyl swatch ${sw.id}`}
                        className={`w-5 h-5 rounded-full border transition-transform cursor-pointer ${
                          config.vinylSwatch === sw.id
                            ? 'border-amber-400 scale-115'
                            : 'border-white/25 hover:scale-105'
                        }`}
                        style={{ backgroundColor: sw.hex }}
                      />
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'export' && (
            <div className="flex flex-col gap-3">
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
                <button
                  type="button"
                  disabled={!result}
                  onClick={() => onExportPart('halfA')}
                  className="flex flex-col items-start gap-1 p-3 rounded-lg bg-[#1e242e] hover:bg-[#262e3b] disabled:opacity-40 border border-white/10 text-left transition-colors cursor-pointer"
                >
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-100">
                    <Download className="w-3.5 h-3.5 text-amber-400" />
                    Mould Half A
                  </span>
                  <span className="text-[11px] font-mono-cad text-slate-400">
                    {stats ? `${stats.halfATriangles.toLocaleString()} tris · Male keys` : 'Ready'}
                  </span>
                </button>

                <button
                  type="button"
                  disabled={!result}
                  onClick={() => onExportPart('halfB')}
                  className="flex flex-col items-start gap-1 p-3 rounded-lg bg-[#1e242e] hover:bg-[#262e3b] disabled:opacity-40 border border-white/10 text-left transition-colors cursor-pointer"
                >
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-100">
                    <Download className="w-3.5 h-3.5 text-amber-400" />
                    Mould Half B
                  </span>
                  <span className="text-[11px] font-mono-cad text-slate-400">
                    {stats ? `${stats.halfBTriangles.toLocaleString()} tris · Female sockets` : 'Ready'}
                  </span>
                </button>

                <button
                  type="button"
                  disabled={!result}
                  onClick={() => onExportPart('plug')}
                  className="flex flex-col items-start gap-1 p-3 rounded-lg bg-[#1e242e] hover:bg-[#262e3b] disabled:opacity-40 border border-white/10 text-left transition-colors cursor-pointer"
                >
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-100">
                    <Download className="w-3.5 h-3.5 text-amber-400" />
                    Pour Plug
                  </span>
                  <span className="text-[11px] font-mono-cad text-slate-400">
                    {stats ? `${stats.plugTriangles.toLocaleString()} tris · Tapered stop` : 'Ready'}
                  </span>
                </button>

                <button
                  type="button"
                  disabled={!result}
                  onClick={() => onExportPart('plate')}
                  className="flex flex-col items-start gap-1 p-3 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-left transition-colors cursor-pointer"
                >
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-950">
                    <Download className="w-3.5 h-3.5" />
                    All 3 on Plate
                  </span>
                  <span className="text-[11px] font-mono-cad text-slate-900">
                    {stats ? `${stats.estimatedVolumeCm3} cm³ · Z-up STL` : 'Z-up STL'}
                  </span>
                </button>
              </div>

              {stats && stats.keyWarnings.length > 0 && (
                <p className="text-xs text-amber-300">
                  Warning: {stats.keyWarnings[0]}
                </p>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono-cad text-slate-400 pt-0.5">
                <span>
                  Parts exported Z-up with flat outer walls on Z = 0 for support-free FDM/SLA printing.
                </span>
                {stats && <span>Build time {stats.buildTimeMs} ms</span>}
              </div>

              {/* GitHub Actions Cloud .EXE Compiler Card */}
              <div className="mt-1 pt-3 border-t border-white/8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 p-3 rounded-lg bg-[#101318] border border-white/8">
                <div className="flex items-center gap-2.5">
                  <div className="p-2 rounded-lg bg-[#181d25] border border-white/10 text-amber-400 shrink-0">
                    <Github className="w-4 h-4" />
                  </div>
                  <div>
                    <span className="text-xs font-semibold text-slate-100 block">
                      GitHub Actions Cloud .EXE Compiler
                    </span>
                    <span className="text-[11px] text-slate-400">
                      Compile standalone Windows NSIS installers and portable executables with free GitHub Windows runners.
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onOpenExeCompiler}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1e242e] hover:bg-[#262e3b] border border-white/10 text-xs font-medium text-amber-300 hover:text-amber-200 transition-colors whitespace-nowrap cursor-pointer shrink-0"
                >
                  <Cpu className="w-3.5 h-3.5" />
                  <span>Open .EXE Compiler</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
