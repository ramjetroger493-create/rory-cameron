# Direct Local .EXE Compiler for Rotocast Studio

You can compile Rotocast Studio directly on your local machine into standalone Windows `.exe` binaries without pushing to GitHub.

## Quick 1-Click Method (Windows)

1. Open the project root folder in Windows File Explorer.
2. Double-click **`build-exe.bat`**.
3. The script will:
   - Verify that Node.js 18+ is installed.
   - Run `npm install` if dependencies are missing.
   - Automatically install `electron` and `electron-builder` if needed.
   - Compile the production web frontend (`npm run build`).
   - Run `electron-builder` to package both:
     - **`release/Rotocast Studio-Setup.exe`** (NSIS Installation Wizard)
     - **`release/Rotocast Studio-Portable.exe`** (Single-file Portable executable)
   - Automatically open the `release\` folder in File Explorer when finished!

## Command Line Execution

From Command Prompt, PowerShell, or Windows Terminal:

```cmd
# Compile both NSIS installer & Portable .exe
npm run compile:exe

# Compile Portable .exe only (Single-file executable)
npm run compile:exe:portable

# Compile NSIS Setup Wizard installer only
npm run compile:exe:nsis
```

### Using PowerShell Script

```powershell
# Default (compiles both x64 targets)
.\build-exe.ps1

# Portable executable only
.\build-exe.ps1 -Target portable

# ARM64 Windows (Surface Pro / Snapdragon X)
.\build-exe.ps1 -Arch arm64
```

### Using Bash / macOS / Linux / WSL

```bash
chmod +x build-exe.sh
./build-exe.sh
```

## Generated Executables

All compiled binaries are placed in the `./release/` directory:
- **`Rotocast Studio-0.0.0-Setup.exe`**: Standard installer with desktop & start menu shortcuts, uninstaller, and custom install directory selection.
- **`Rotocast Studio-Portable.exe`**: Instant zero-install executable that runs on any 64-bit Windows computer without admin rights.
