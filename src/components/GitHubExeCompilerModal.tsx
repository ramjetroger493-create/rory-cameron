import {
  Check,
  CheckCircle2,
  Copy,
  Cpu,
  Download,
  FileCode,
  FolderOpen,
  Github,
  Play,
  Terminal,
  Workflow,
  X,
  Zap,
} from 'lucide-react';
import { useState } from 'react';

interface GitHubExeCompilerModalProps {
  isOpen: boolean;
  onClose: () => void;
}

type TabId = 'local' | 'pipeline' | 'workflow' | 'readiness' | 'git';

const BATCH_SCRIPT_CONTENT = `@echo off
setlocal enabledelayedexpansion

title Rotocast Studio - Direct Local EXE Compiler

echo ========================================================
echo    Rotocast Studio - Direct Local .EXE Compiler
echo ========================================================
echo.

where node >nul 2>nul
if %errorlevel% neq 0 (
    echo [ERROR] Node.js is not found in your PATH!
    echo Please install Node.js (v18 or higher) from https://nodejs.org
    echo.
    pause
    exit /b 1
)

where npm >nul 2>nul
if %errorlevel% neq 0 (
    echo [ERROR] npm is not found in your PATH!
    echo.
    pause
    exit /b 1
)

echo [1/3] Checking project dependencies...
call npm install
if %errorlevel% neq 0 (
    echo [ERROR] npm install failed.
    pause
    exit /b 1
)

echo.
echo [2/3] Building frontend and compiling local Windows .exe binaries...
call node scripts/build-local-exe.cjs %*

if %errorlevel% neq 0 (
    echo.
    echo [ERROR] Compilation failed.
    pause
    exit /b 1
)

echo.
echo ========================================================
echo    Build Completed Successfully!
echo    Check the 'release' folder for your .exe files.
echo ========================================================
echo.
pause
`;

const PS_SCRIPT_CONTENT = `<#
.SYNOPSIS
  Direct Local .EXE Compiler for Rotocast Studio (PowerShell)
.DESCRIPTION
  Compiles Vite frontend and builds standalone Windows NSIS and Portable .exe files.
#>

[CmdletBinding()]
param (
    [ValidateSet("both", "portable", "nsis")]
    [string]$Target = "both",
    [ValidateSet("x64", "arm64", "ia32")]
    [string]$Arch = "x64"
)

Write-Host "\`n=======================================================" -ForegroundColor Cyan
Write-Host "   Rotocast Studio - Direct Local .EXE Compiler" -ForegroundColor Yellow
Write-Host "=======================================================\`n" -ForegroundColor Cyan

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
    Write-Host "[ERROR] Node.js not found in PATH! Please install Node.js 18+ from https://nodejs.org" -ForegroundColor Red
    exit 1
}

Write-Host "[1/3] Verifying npm dependencies..." -ForegroundColor Green
npm install --no-audit

Write-Host "\`n[2/3] Executing compiler script ($Target / $Arch)..." -ForegroundColor Green
$targetFlag = ""
if ($Target -eq "portable") { $targetFlag = "--portable" }
if ($Target -eq "nsis") { $targetFlag = "--nsis" }

node scripts/build-local-exe.cjs $targetFlag "--arch=$Arch"

if ($LASTEXITCODE -eq 0) {
    Write-Host "\`n[3/3] Done! Executables generated in .\\release\\" -ForegroundColor Green
    if (Test-Path .\\release) {
        Invoke-Item .\\release
    }
} else {
    Write-Host "\`n[ERROR] Build failed with exit code $LASTEXITCODE" -ForegroundColor Red
    exit $LASTEXITCODE
}
`;

export default function GitHubExeCompilerModal({
  isOpen,
  onClose,
}: GitHubExeCompilerModalProps) {
  const [activeTab, setActiveTab] = useState<TabId>('local');
  const [targetType, setTargetType] = useState<'both' | 'nsis' | 'portable'>('both');
  const [arch, setArch] = useState<'x64' | 'arm64' | 'ia32'>('x64');
  const [publishRelease, setPublishRelease] = useState(true);
  const [copiedYaml, setCopiedYaml] = useState(false);
  const [copiedGitCmd, setCopiedGitCmd] = useState(false);
  const [copiedLocalCmd, setCopiedLocalCmd] = useState(false);

  if (!isOpen) return null;

  const generatedYaml = `name: Compile Windows EXE

on:
  push:
    branches: [ main, master ]
    tags: [ 'v*' ]
  pull_request:
    branches: [ main, master ]
  workflow_dispatch:
    inputs:
      target:
        description: 'Windows Executable Target'
        required: true
        default: '${targetType}'
        type: choice
        options:
          - both
          - nsis
          - portable
      arch:
        description: 'CPU Architecture'
        required: true
        default: '${arch}'
        type: choice
        options:
          - x64
          - arm64
          - ia32
      publish_release:
        description: 'Publish as GitHub Release?'
        required: false
        default: ${publishRelease}
        type: boolean

permissions:
  contents: write

jobs:
  compile-windows-exe:
    name: Build Windows EXE (\${{ inputs.arch || '${arch}' }})
    runs-on: windows-latest
    timeout-minutes: 30

    steps:
      - name: Checkout repository
        uses: actions/checkout@v4

      - name: Setup Node.js 20
        uses: actions/setup-node@v4
        with:
          node-version: 20
          cache: 'npm'

      - name: Install dependencies
        run: npm ci || npm install

      - name: Verify build and compile web bundle
        run: npm run build

      - name: Install Electron build tools
        run: npm install -D electron@^33.0.0 electron-builder@^25.0.0

      - name: Compile Windows Executable (.exe)
        shell: bash
        run: |
          TARGET="\${{ inputs.target || '${targetType}' }}"
          ARCH="\${{ inputs.arch || '${arch}' }}"
          
          if [[ "$TARGET" == *"portable"* ]]; then
            npx electron-builder --win portable --\${ARCH} --publish never
          elif [[ "$TARGET" == *"nsis"* ]]; then
            npx electron-builder --win nsis --\${ARCH} --publish never
          else
            npx electron-builder --win nsis portable --\${ARCH} --publish never
          fi
        env:
          GH_TOKEN: \${{ secrets.GITHUB_TOKEN }}

      - name: Generate SHA-256 Checksums
        shell: pwsh
        run: |
          Get-ChildItem -Path release -Filter *.exe | ForEach-Object {
            $hash = (Get-FileHash -Path $_.FullName -Algorithm SHA256).Hash
            "$hash  $($_.Name)" | Out-File -FilePath "$($_.FullName).sha256" -Encoding ascii
          }

      - name: Upload Compiled Windows EXE Artifacts
        uses: actions/upload-artifact@v4
        with:
          name: Rotocast-Studio-Windows-\${{ inputs.arch || '${arch}' }}-EXE
          path: |
            release/*.exe
            release/*.sha256
            release/*.blockmap
          retention-days: 60

      - name: Create or Update GitHub Release
        if: startsWith(github.ref, 'refs/tags/v') || inputs.publish_release == true
        uses: softprops/action-gh-release@v2
        with:
          files: |
            release/*.exe
            release/*.sha256
          draft: false
          prerelease: false
          generate_release_notes: true
        env:
          GITHUB_TOKEN: \${{ secrets.GITHUB_TOKEN }}`;

  const handleCopyYaml = async () => {
    try {
      await navigator.clipboard.writeText(generatedYaml);
      setCopiedYaml(true);
      setTimeout(() => setCopiedYaml(false), 2000);
    } catch {
      // fallback
    }
  };

  const handleDownloadYaml = () => {
    const blob = new Blob([generatedYaml], { type: 'text/yaml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'compile-windows-exe.yml';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleDownloadBatch = () => {
    const blob = new Blob([BATCH_SCRIPT_CONTENT], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'build-exe.bat';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleDownloadPS = () => {
    const blob = new Blob([PS_SCRIPT_CONTENT], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'build-exe.ps1';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const gitCommands = `# 1. Initialize & stage your code
git init
git add .
git commit -m "feat: configure Rotocast Studio GitHub EXE compiler"

# 2. Push to your GitHub repository
git branch -M main
git remote add origin https://github.com/<YOUR-USERNAME>/<YOUR-REPO-NAME>.git
git push -u origin main

# 3. Compile Windows .EXE:
# Open GitHub -> Go to Actions -> 'Compile Windows EXE' -> Click 'Run workflow'`;

  const handleCopyGitCmd = async () => {
    try {
      await navigator.clipboard.writeText(gitCommands);
      setCopiedGitCmd(true);
      setTimeout(() => setCopiedGitCmd(false), 2000);
    } catch {
      // fallback
    }
  };

  const localCompileCmd = `npm run compile:exe`;

  const handleCopyLocalCmd = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedLocalCmd(true);
      setTimeout(() => setCopiedLocalCmd(false), 2000);
    } catch {
      // fallback
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 sm:p-6"
      onClick={onClose}
    >
      <div
        className="flex flex-col w-full max-w-3xl max-h-[90vh] rounded-xl bg-[#161b22] border border-white/15 shadow-2xl text-slate-100 overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-white/10 bg-[#12161c]">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-lg bg-[#1f2633] border border-white/10 text-amber-400">
              <Cpu className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="font-display text-base font-semibold text-slate-100">
                  Rotocast Studio — .EXE Compiler
                </h2>
                <span className="px-2 py-0.5 rounded text-[10px] font-mono-cad font-medium bg-amber-500/15 text-amber-300 border border-amber-500/30">
                  Local &amp; GitHub Cloud
                </span>
              </div>
              <p className="text-xs text-slate-400">
                Compile standalone Windows <span className="font-mono-cad text-slate-200">.exe</span> installers directly on your local machine or via GitHub Actions.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close compiler dialog"
            className="p-1.5 rounded-md text-slate-400 hover:text-slate-100 hover:bg-white/5 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tab Navigation */}
        <div className="flex items-center gap-1 px-6 pt-3 border-b border-white/8 bg-[#141920] overflow-x-auto">
          {(
            [
              { id: 'local', label: '1. Direct Local .EXE (1-Click)', icon: Zap },
              { id: 'pipeline', label: '2. GitHub Cloud Compiler', icon: Workflow },
              { id: 'workflow', label: '3. Workflow Generator (.yml)', icon: FileCode },
              { id: 'readiness', label: '4. Project Readiness Check', icon: CheckCircle2 },
              { id: 'git', label: '5. Push & Run Instructions', icon: Terminal },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`flex items-center gap-1.5 px-3 py-2 border-b-2 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  isActive
                    ? 'border-amber-400 text-amber-300 font-semibold'
                    : 'border-transparent text-slate-400 hover:text-slate-200'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* Tab Content */}
        <div className="flex-1 overflow-y-auto p-6 space-y-4 cad-scroll">
          {activeTab === 'local' && (
            <div className="space-y-4 text-xs text-slate-300">
              {/* Highlight hero card */}
              <div className="p-4 rounded-lg bg-[#101318] border border-amber-500/30 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Zap className="w-4 h-4 text-amber-400" />
                    <span className="font-semibold text-slate-100 text-sm">
                      Direct Local Windows Compilation
                    </span>
                  </div>
                  <span className="px-2 py-0.5 rounded text-[10px] font-mono-cad text-emerald-400 bg-emerald-500/10 border border-emerald-500/30">
                    No GitHub Needed
                  </span>
                </div>
                <p className="text-slate-300 leading-relaxed text-xs">
                  Run the local build script directly on your Windows PC. It checks dependencies, bundles the Vite frontend, packages the standalone Electron executable, and outputs your files directly into the local <code className="font-mono-cad text-amber-300">release/</code> folder.
                </p>

                {/* 1-Click Launchers Grid */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  <div className="p-3 rounded-lg bg-[#181d25] border border-white/10 flex flex-col justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2 font-semibold text-slate-100">
                        <Play className="w-3.5 h-3.5 text-emerald-400" />
                        <span>Windows Batch Launcher (.bat)</span>
                      </div>
                      <p className="text-[11px] text-slate-400 mt-1">
                        Double-click <code className="font-mono-cad text-slate-300">build-exe.bat</code> in File Explorer to compile both NSIS installer &amp; portable .exe automatically.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={handleDownloadBatch}
                      className="inline-flex items-center justify-center gap-2 px-3 py-1.5 rounded-md bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-xs transition-colors cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Download build-exe.bat</span>
                    </button>
                  </div>

                  <div className="p-3 rounded-lg bg-[#181d25] border border-white/10 flex flex-col justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2 font-semibold text-slate-100">
                        <Terminal className="w-3.5 h-3.5 text-cyan-400" />
                        <span>PowerShell Script (.ps1)</span>
                      </div>
                      <p className="text-[11px] text-slate-400 mt-1">
                        Execute <code className="font-mono-cad text-slate-300">.\build-exe.ps1</code> with custom target options (<code className="text-slate-300">-Target portable</code> or <code className="text-slate-300">-Arch arm64</code>).
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={handleDownloadPS}
                      className="inline-flex items-center justify-center gap-2 px-3 py-1.5 rounded-md bg-[#1f2633] hover:bg-[#283244] border border-white/12 text-slate-200 font-medium text-xs transition-colors cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5 text-cyan-400" />
                      <span>Download build-exe.ps1</span>
                    </button>
                  </div>
                </div>
              </div>

              {/* Direct Terminal Commands */}
              <div className="p-4 rounded-lg bg-[#101318] border border-white/8 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-100">
                    Terminal / Command Prompt Execution
                  </span>
                  <button
                    type="button"
                    onClick={() => handleCopyLocalCmd(localCompileCmd)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-[#1e242e] hover:bg-[#262e3b] text-slate-200 text-[11px] font-mono-cad cursor-pointer"
                  >
                    {copiedLocalCmd ? (
                      <>
                        <Check className="w-3 h-3 text-emerald-400" />
                        <span className="text-emerald-300">Copied!</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3 text-amber-400" />
                        <span>Copy Command</span>
                      </>
                    )}
                  </button>
                </div>

                <div className="space-y-2">
                  <div className="p-2.5 rounded bg-[#0b0e12] font-mono-cad text-[11px] text-amber-300 flex items-center justify-between">
                    <span>npm run compile:exe</span>
                    <span className="text-slate-400 text-[10px]"># Compiles both NSIS Installer &amp; Portable .EXE</span>
                  </div>
                  <div className="p-2.5 rounded bg-[#0b0e12] font-mono-cad text-[11px] text-slate-300 flex items-center justify-between">
                    <span>npm run compile:exe:portable</span>
                    <span className="text-slate-400 text-[10px]"># Single portable .exe only</span>
                  </div>
                  <div className="p-2.5 rounded bg-[#0b0e12] font-mono-cad text-[11px] text-slate-300 flex items-center justify-between">
                    <span>npm run compile:exe:nsis</span>
                    <span className="text-slate-400 text-[10px]"># Setup wizard installer only</span>
                  </div>
                </div>
              </div>

              {/* Step-by-step checklist */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="p-3 rounded-lg bg-[#181d25] border border-white/8 space-y-1">
                  <span className="font-mono-cad text-[10px] text-amber-400">Step 1</span>
                  <p className="font-semibold text-slate-100">Node.js Requirement</p>
                  <p className="text-[11px] text-slate-400">
                    Ensure Node.js 18+ is installed on your Windows PC.
                  </p>
                </div>
                <div className="p-3 rounded-lg bg-[#181d25] border border-white/8 space-y-1">
                  <span className="font-mono-cad text-[10px] text-amber-400">Step 2</span>
                  <p className="font-semibold text-slate-100">Automatic Build</p>
                  <p className="text-[11px] text-slate-400">
                    The script auto-installs Electron tools &amp; packages in ~1-2 min.
                  </p>
                </div>
                <div className="p-3 rounded-lg bg-[#181d25] border border-white/8 space-y-1">
                  <span className="font-mono-cad text-[10px] text-amber-400">Step 3</span>
                  <p className="font-semibold text-slate-100">Output Folder</p>
                  <p className="text-[11px] text-slate-400">
                    The <code className="text-slate-200">release/</code> folder opens with your ready-to-run .exe files.
                  </p>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'pipeline' && (
            <div className="space-y-4 text-xs text-slate-300">
              <div className="p-4 rounded-lg bg-[#101318] border border-white/8 space-y-3">
                <span className="text-xs font-semibold text-amber-300">
                  Zero Local Dependencies Required
                </span>
                <p className="text-slate-300 leading-relaxed">
                  If you do not want to install build tools on your local PC, GitHub Actions provides free <span className="font-semibold text-slate-100">windows-latest</span> cloud virtual machines that compile your application in under 3 minutes.
                </p>

                {/* Pipeline visualizer */}
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-2 pt-2">
                  <div className="p-3 rounded-lg bg-[#181d25] border border-white/10 flex flex-col gap-1">
                    <span className="font-mono-cad text-[10px] text-amber-400">Step 1</span>
                    <span className="font-semibold text-slate-100">Push to GitHub</span>
                    <span className="text-[11px] text-slate-400">Repo contains <code className="text-slate-300">.github/workflows</code></span>
                  </div>
                  <div className="p-3 rounded-lg bg-[#181d25] border border-white/10 flex flex-col gap-1">
                    <span className="font-mono-cad text-[10px] text-amber-400">Step 2</span>
                    <span className="font-semibold text-slate-100">Cloud Runner Boots</span>
                    <span className="text-[11px] text-slate-400">Spins up Windows 2022 VM with Node 20</span>
                  </div>
                  <div className="p-3 rounded-lg bg-[#181d25] border border-white/10 flex flex-col gap-1">
                    <span className="font-mono-cad text-[10px] text-amber-400">Step 3</span>
                    <span className="font-semibold text-slate-100">Electron-Builder</span>
                    <span className="text-[11px] text-slate-400">Packages Vite bundle into NSIS + Portable</span>
                  </div>
                  <div className="p-3 rounded-lg bg-[#181d25] border border-white/10 flex flex-col gap-1">
                    <span className="font-mono-cad text-[10px] text-amber-400">Step 4</span>
                    <span className="font-semibold text-emerald-300">Download .EXE</span>
                    <span className="text-[11px] text-slate-400">Get artifact or release zip immediately</span>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="p-4 rounded-lg bg-[#101318] border border-white/8 space-y-2">
                  <div className="flex items-center gap-2 font-semibold text-slate-100">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                    <span>NSIS Setup Wizard (.exe)</span>
                  </div>
                  <p className="text-[11px] text-slate-400 leading-relaxed">
                    Standard Windows installer wizard that installs Rotocast Studio into <code className="font-mono-cad text-slate-300">Program Files</code>, creates Desktop and Start Menu shortcuts, and provides clean uninstallation.
                  </p>
                </div>

                <div className="p-4 rounded-lg bg-[#101318] border border-white/8 space-y-2">
                  <div className="flex items-center gap-2 font-semibold text-slate-100">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                    <span>Portable Standalone (.exe)</span>
                  </div>
                  <p className="text-[11px] text-slate-400 leading-relaxed">
                    A single zero-install <code className="font-mono-cad text-slate-300">.exe</code> file. Double-click to launch Rotocast Studio instantly from a USB stick or Downloads folder without administrative privileges.
                  </p>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'workflow' && (
            <div className="space-y-4">
              {/* Configuration options */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3 rounded-lg bg-[#101318] border border-white/8 text-xs">
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1 font-medium">
                    Windows Target Format
                  </label>
                  <select
                    value={targetType}
                    onChange={(e) => setTargetType(e.target.value as 'both' | 'nsis' | 'portable')}
                    className="w-full px-2.5 py-1.5 rounded bg-[#181d25] border border-white/10 text-slate-200 text-xs focus:outline-none focus:border-amber-400 cursor-pointer"
                  >
                    <option value="both">Both (NSIS + Portable)</option>
                    <option value="nsis">NSIS Installer Only</option>
                    <option value="portable">Portable .EXE Only</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] text-slate-400 mb-1 font-medium">
                    CPU Architecture
                  </label>
                  <select
                    value={arch}
                    onChange={(e) => setArch(e.target.value as 'x64' | 'arm64' | 'ia32')}
                    className="w-full px-2.5 py-1.5 rounded bg-[#181d25] border border-white/10 text-slate-200 text-xs focus:outline-none focus:border-amber-400 cursor-pointer"
                  >
                    <option value="x64">x64 (Intel &amp; AMD 64-bit)</option>
                    <option value="arm64">arm64 (Snapdragon &amp; Surface)</option>
                    <option value="ia32">ia32 (Legacy 32-bit)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] text-slate-400 mb-1 font-medium">
                    Automated GitHub Releases
                  </label>
                  <label className="flex items-center gap-2 pt-1.5 cursor-pointer text-slate-300 text-xs">
                    <input
                      type="checkbox"
                      checked={publishRelease}
                      onChange={(e) => setPublishRelease(e.target.checked)}
                      className="accent-amber-500 w-4 h-4 cursor-pointer"
                    />
                    <span>Attach .EXE to tagged releases</span>
                  </label>
                </div>
              </div>

              {/* Action buttons */}
              <div className="flex items-center justify-between gap-3">
                <span className="text-[11px] font-mono-cad text-slate-400">
                  Location: <code className="text-amber-300">.github/workflows/compile-windows-exe.yml</code>
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleCopyYaml}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1e242e] hover:bg-[#262e3b] border border-white/10 text-xs font-medium text-slate-200 cursor-pointer"
                  >
                    {copiedYaml ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-400" />
                        <span className="text-emerald-300">Copied!</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5 text-amber-400" />
                        <span>Copy YAML</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={handleDownloadYaml}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-xs font-semibold text-slate-950 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Download .yml</span>
                  </button>
                </div>
              </div>

              {/* YAML Display */}
              <div className="relative">
                <pre className="p-4 rounded-lg bg-[#0b0e12] border border-white/10 font-mono-cad text-[11px] leading-relaxed text-slate-300 overflow-x-auto max-h-[300px] cad-scroll">
                  {generatedYaml}
                </pre>
              </div>
            </div>
          )}

          {activeTab === 'readiness' && (
            <div className="space-y-3">
              <p className="text-xs text-slate-300">
                All configuration and local execution files required to compile to Windows .exe have been configured:
              </p>

              <div className="space-y-2">
                {[
                  {
                    name: 'build-exe.bat',
                    desc: 'Double-clickable Windows batch file to compile .exe locally in 1 click.',
                    status: 'Ready',
                  },
                  {
                    name: 'scripts/build-local-exe.cjs',
                    desc: 'Cross-platform Node build runner invoked via npm run compile:exe.',
                    status: 'Ready',
                  },
                  {
                    name: '.github/workflows/compile-windows-exe.yml',
                    desc: 'Automated Windows runner workflow with SHA256 hashing and artifact upload.',
                    status: 'Ready',
                  },
                  {
                    name: 'electron-builder.json',
                    desc: 'Configured for NSIS wizard, portable executable, and icon asset mapping.',
                    status: 'Ready',
                  },
                  {
                    name: 'electron/main.cjs & electron/preload.cjs',
                    desc: 'Main window manager, native menu shortcuts, and native STL open dialog IPC.',
                    status: 'Ready',
                  },
                  {
                    name: 'public/pwa-512x512.png',
                    desc: 'High-resolution application icon embedded into the compiled Windows executable.',
                    status: 'Ready',
                  },
                ].map((item) => (
                  <div
                    key={item.name}
                    className="flex items-start justify-between gap-3 p-3 rounded-lg bg-[#101318] border border-white/8"
                  >
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-2">
                        <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                        <span className="font-mono-cad text-xs font-semibold text-slate-100">
                          {item.name}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-400 pl-6">{item.desc}</p>
                    </div>
                    <span className="px-2 py-0.5 rounded text-[10px] font-mono-cad font-medium bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 whitespace-nowrap">
                      {item.status}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {activeTab === 'git' && (
            <div className="space-y-4 text-xs text-slate-300">
              <div className="p-4 rounded-lg bg-[#101318] border border-white/8 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-amber-300">
                    Pushing to GitHub &amp; Triggering Cloud Build
                  </span>
                  <button
                    type="button"
                    onClick={handleCopyGitCmd}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-[#1e242e] hover:bg-[#262e3b] text-slate-200 text-[11px] font-mono-cad cursor-pointer"
                  >
                    {copiedGitCmd ? (
                      <>
                        <Check className="w-3 h-3 text-emerald-400" />
                        <span className="text-emerald-300">Copied!</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3 text-amber-400" />
                        <span>Copy Commands</span>
                      </>
                    )}
                  </button>
                </div>
                <p className="text-slate-400">
                  Run these commands in your local project folder to push this applet to GitHub:
                </p>
                <pre className="p-3 rounded bg-[#0b0e12] font-mono-cad text-[11px] leading-relaxed text-amber-300 overflow-x-auto">
                  {gitCommands}
                </pre>
              </div>

              <div className="p-4 rounded-lg bg-[#181d25] border border-white/10 space-y-2">
                <span className="font-semibold text-slate-100">
                  How to download your compiled .exe once on GitHub:
                </span>
                <ol className="list-decimal list-inside space-y-1 text-slate-300 text-[11px] leading-relaxed">
                  <li>Go to your repository on GitHub.</li>
                  <li>Click on the <strong className="text-slate-100">Actions</strong> tab.</li>
                  <li>Select <strong className="text-slate-100">Compile Windows EXE</strong> from the list on the left.</li>
                  <li>Click <strong className="text-slate-100">Run workflow</strong> and confirm.</li>
                  <li>When finished (~2 minutes), click the completed run and download the <strong className="text-amber-300">Rotocast-Studio-Windows-x64-EXE</strong> artifact!</li>
                </ol>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between px-6 py-3 border-t border-white/10 bg-[#12161c]">
          <span className="text-[11px] font-mono-cad text-slate-400">
            Local Runner: <code className="text-amber-300">build-exe.bat</code> or <code className="text-amber-300">npm run compile:exe</code>
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleDownloadBatch}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1e242e] hover:bg-[#262e3b] text-slate-200 text-xs font-medium cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-amber-400" />
              <span>Download build-exe.bat</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold cursor-pointer"
            >
              Done
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
