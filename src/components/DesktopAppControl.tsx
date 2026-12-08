import { MonitorDown, WifiOff, X } from 'lucide-react';
import { useState } from 'react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export function OfflineBanner() {
  const { isOnline } = usePWAInstall();
  if (isOnline) return null;

  return (
    <div className="fixed top-14 right-4 z-30 flex items-center gap-2 rounded-md bg-[#181d25] border border-amber-500/40 px-3 py-1.5 text-xs font-medium text-amber-200 shadow-lg">
      <WifiOff className="w-3.5 h-3.5 text-amber-400" />
      <span>Offline Mode — Local CAD engine active</span>
    </div>
  );
}

interface DesktopAppControlProps {
  onOpenExeCompiler?: () => void;
}

export default function DesktopAppControl({ onOpenExeCompiler }: DesktopAppControlProps = {}) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      const accepted = await install();
      if (!accepted) {
        setShowGuide(true);
      }
      return;
    }
    setShowGuide(true);
  };

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md bg-[#181d25] border border-white/12 text-xs font-medium text-slate-200 hover:text-amber-300 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
      >
        <MonitorDown className="w-3.5 h-3.5 text-amber-400" />
        <span>Desktop App</span>
      </button>

      {showGuide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          onClick={() => setShowGuide(false)}
        >
          <div
            className="w-full max-w-md rounded-xl bg-[#161b22] border border-white/15 p-6 shadow-2xl text-slate-100"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 className="font-display text-lg font-semibold text-slate-100">
                  Install Rotocast Studio Desktop App
                </h2>
                <p className="mt-1 text-xs text-slate-400">
                  Run offline in a dedicated window with full STL and CSG tooling.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                aria-label="Close desktop install dialog"
                className="p-1 rounded-md text-slate-400 hover:text-slate-100 hover:bg-white/5 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {isIOS ? (
              <div className="mt-4 space-y-2 text-xs text-slate-300 leading-relaxed">
                <p>1. Tap the Share button in Safari.</p>
                <p>2. Select Add to Home Screen to launch Rotocast Studio standalone.</p>
              </div>
            ) : (
              <div className="mt-4 space-y-3 text-xs text-slate-300 leading-relaxed">
                <div className="p-3 rounded-lg bg-[#101318] border border-white/8 space-y-1.5">
                  <p className="font-semibold text-amber-300">Option 1: One-Click Browser Desktop App</p>
                  <p>
                    Open the app directly in its own browser tab (outside the embedded preview frame),
                    then click the Install icon in the Chrome or Edge address bar—or choose
                    <span className="text-slate-100 font-medium"> Save and share → Install Rotocast Studio</span>.
                  </p>
                </div>

                <div className="p-3 rounded-lg bg-[#101318] border border-white/8 space-y-1.5">
                  <p className="font-semibold text-slate-100">Option 2: Native Electron Executable (.exe / .dmg / .AppImage)</p>
                  <p className="text-slate-400">
                    The project includes <span className="font-mono-cad text-slate-200">electron/main.cjs</span> and{' '}
                    <span className="font-mono-cad text-slate-200">electron-builder.json</span>. Locally run:
                  </p>
                  <pre className="p-2 rounded bg-[#0b0e12] text-[11px] font-mono-cad text-amber-300 overflow-x-auto">
                    npm install -D electron electron-builder{'\n'}npm run desktop:build
                  </pre>
                </div>

                <div className="p-3 rounded-lg bg-[#101318] border border-amber-500/25 space-y-1.5">
                  <div className="flex items-center justify-between">
                    <p className="font-semibold text-amber-300">Option 3: GitHub Actions Cloud .EXE Compiler</p>
                    {onOpenExeCompiler && (
                      <button
                        type="button"
                        onClick={() => {
                          setShowGuide(false);
                          onOpenExeCompiler();
                        }}
                        className="text-xs text-amber-400 hover:text-amber-300 font-medium underline cursor-pointer"
                      >
                        Open Compiler →
                      </button>
                    )}
                  </div>
                  <p className="text-slate-400">
                    Push to GitHub and compile standalone Windows <code className="font-mono-cad text-slate-200">.exe</code> packages using free cloud runners—no local toolchain required.
                  </p>
                </div>
              </div>
            )}

            <div className="mt-5 flex justify-end gap-2">
              {isInstallable && (
                <button
                  type="button"
                  onClick={() => void install()}
                  className="px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold cursor-pointer"
                >
                  Install Now
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="px-4 py-2 rounded-lg bg-[#1e242e] hover:bg-[#262e3b] text-slate-200 text-xs font-medium cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
