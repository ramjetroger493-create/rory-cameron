# GitHub Actions .EXE Compiler for Rotocast Studio

This repository is pre-configured with a complete cloud compilation pipeline that turns the Rotocast Studio codebase into standalone Windows `.exe` executables using free GitHub Actions runners (`windows-latest`).

## How It Works

1. **Push or Upload Code to GitHub**:
   - The `.github/workflows/compile-windows-exe.yml` workflow is automatically recognized by GitHub.
2. **Cloud Compilation**:
   - A dedicated `windows-latest` cloud runner checks out the repo, compiles the Vite web bundle, installs Electron, and executes `electron-builder`.
3. **Artifact Generation**:
   - Outputs both:
     - **NSIS Setup Wizard (`Rotocast Studio Setup.exe`)**: Traditional installer with desktop/start menu shortcuts.
     - **Portable Executable (`Rotocast Studio-Portable.exe`)**: Standalone `.exe` that launches immediately without requiring administrator installation.
4. **SHA-256 Checksums**:
   - Cryptographic hashes are generated automatically for security and integrity verification.

## 1-Click Manual Compilation (Via GitHub Web UI)

1. Navigate to your repository on [GitHub.com](https://github.com).
2. Click the **Actions** tab at the top.
3. In the left sidebar, click **Compile Windows EXE**.
4. Click the **Run workflow** dropdown button on the right.
5. Select:
   - Target: `both (Installer + Portable)`, `nsis`, or `portable`
   - CPU Architecture: `x64` or `arm64`
   - Optional: Toggle **Publish as GitHub Release**
6. Click **Run workflow**.
7. Wait ~2-3 minutes. When the green checkmark appears, click the completed workflow run.
8. Scroll to the **Artifacts** section at the bottom and download `Rotocast-Studio-Windows-x64-EXE.zip`. Extract it to get your `.exe`!

## Automatic Triggering

- **On Git Push**: Any push to `main` or `master` triggers a build test.
- **On Version Tag**: Pushing a tag (e.g., `git tag v1.0.0 && git push --tags`) automatically compiles the binaries and creates a published GitHub Release with the `.exe` files attached.
