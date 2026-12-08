<#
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

Write-Host "`n=======================================================" -ForegroundColor Cyan
Write-Host "   Rotocast Studio - Direct Local .EXE Compiler" -ForegroundColor Yellow
Write-Host "=======================================================`n" -ForegroundColor Cyan

# 1. Check Node
if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
    Write-Host "[ERROR] Node.js not found in PATH! Please install Node.js 18+ from https://nodejs.org" -ForegroundColor Red
    exit 1
}

# 2. Run dependencies
Write-Host "[1/3] Verifying npm dependencies..." -ForegroundColor Green
npm install --no-audit

# 3. Compile
Write-Host "`n[2/3] Executing compiler script ($Target / $Arch)..." -ForegroundColor Green
$targetFlag = ""
if ($Target -eq "portable") { $targetFlag = "--portable" }
if ($Target -eq "nsis") { $targetFlag = "--nsis" }

node scripts/build-local-exe.cjs $targetFlag "--arch=$Arch"

if ($LASTEXITCODE -eq 0) {
    Write-Host "`n[3/3] Done! Executables generated in .\release\" -ForegroundColor Green
    if (Test-Path .\release) {
        Invoke-Item .\release
    }
} else {
    Write-Host "`n[ERROR] Build failed with exit code $LASTEXITCODE" -ForegroundColor Red
    exit $LASTEXITCODE
}
