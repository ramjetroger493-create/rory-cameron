import { Upload } from 'lucide-react';
import type { CameraPreset, ViewMode } from '../types/mould';

interface TopBarProps {
  viewMode: ViewMode;
  onChangeViewMode: (mode: ViewMode) => void;
  onSelectCamera: (preset: CameraPreset) => void;
  onTriggerUpload: () => void;
}

export default function TopBar({
  viewMode,
  onChangeViewMode,
  onSelectCamera,
  onTriggerUpload,
}: TopBarProps) {
  const viewItems: Array<{ id: ViewMode; label: string }> = [
    { id: 'assembly', label: 'Assembly' },
    { id: 'cutaway', label: 'Cutaway' },
    { id: 'cast_preview', label: 'Cast Toy' },
    { id: 'print_plate', label: 'Print Plate' },
  ];

  return (
    <header className="relative z-20 flex items-center justify-between gap-8 px-6 py-3 bg-[#14181f] border-b border-white/10">
      {/* Zone 1: Single-element brand wordmark */}
      <span className="font-display text-lg font-semibold tracking-tight text-slate-100 whitespace-nowrap shrink-0">
        Rotocast Studio
      </span>

      {/* Zone 2: Concise single-line viewport navigation */}
      <nav className="hidden md:flex items-center gap-6 text-sm font-medium">
        {viewItems.map((item) => {
          const active = viewMode === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onChangeViewMode(item.id)}
              className={`whitespace-nowrap shrink-0 pb-0.5 border-b transition-colors cursor-pointer ${
                active
                  ? 'text-amber-400 border-amber-400'
                  : 'text-slate-400 border-transparent hover:text-slate-100 hover:border-slate-500'
              }`}
            >
              {item.label}
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => onSelectCamera('pour_bottom')}
          className="whitespace-nowrap shrink-0 pb-0.5 border-b border-transparent text-slate-400 hover:text-slate-100 hover:border-slate-500 transition-colors cursor-pointer"
        >
          Pour View
        </button>
      </nav>

      {/* Zone 3: Single primary action CTA */}
      <div className="flex items-center shrink-0">
        <button
          type="button"
          onClick={onTriggerUpload}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-amber-300"
        >
          <Upload className="w-3.5 h-3.5" />
          <span>Upload STL</span>
        </button>
      </div>
    </header>
  );
}
