#!/usr/bin/env node

/**
 * Direct Local .EXE Compiler for Rotocast Studio
 * Compiles Vite frontend and bundles standalone Windows .exe binaries locally.
 */

const { execSync, spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const rootDir = path.resolve(__dirname, '..');
const args = process.argv.slice(2);

console.log('\n=====================================================');
console.log('   Rotocast Studio — Direct Local .EXE Compiler');
console.log('=====================================================\n');

function runStep(title, command) {
  console.log(`[>>] ${title}...`);
  try {
    execSync(command, {
      cwd: rootDir,
      stdio: 'inherit',
      env: { ...process.env, CI: 'false' },
    });
    console.log(`[OK] ${title} completed.\n`);
  } catch (err) {
    console.error(`\n[ERROR] Failed during: ${title}`);
    console.error(err.message);
    process.exit(1);
  }
}

// 1. Verify Node.js and npm
console.log(`[i] Node.js version: ${process.version}`);
console.log(`[i] Platform: ${process.platform} (${process.arch})`);

// 2. Check if electron & electron-builder are present
const hasElectron = fs.existsSync(path.join(rootDir, 'node_modules', 'electron'));
const hasBuilder = fs.existsSync(path.join(rootDir, 'node_modules', 'electron-builder'));

if (!hasElectron || !hasBuilder) {
  console.log('[i] Local build dependencies missing. Installing Electron & electron-builder...');
  runStep(
    'Installing Electron and electron-builder locally',
    'npm install -D electron@^33.0.0 electron-builder@^25.0.0'
  );
}

// 3. Compile Web Bundle
runStep('Compiling production Vite web bundle', 'npm run build');

// 4. Determine compilation targets
const isPortableOnly = args.includes('--portable');
const isNsisOnly = args.includes('--nsis');
const archFlag = args.find((a) => a.startsWith('--arch=')) || '--x64';
const arch = archFlag.replace('--arch=', '').replace('--', '');

let targetFlags = 'nsis portable';
if (isPortableOnly) targetFlags = 'portable';
if (isNsisOnly) targetFlags = 'nsis';

const builderCmd = `npx electron-builder --win ${targetFlags} --${arch} --publish never`;

runStep(
  `Compiling Windows ${targetFlags.toUpperCase()} .EXE (${arch})`,
  builderCmd
);

// 5. Inspect output
const releaseDir = path.join(rootDir, 'release');
if (fs.existsSync(releaseDir)) {
  const files = fs.readdirSync(releaseDir).filter((f) => f.endsWith('.exe'));
  console.log('=====================================================');
  console.log('   Local Compilation Succeeded! Deliverables:');
  console.log('=====================================================');
  files.forEach((f) => {
    const stat = fs.statSync(path.join(releaseDir, f));
    const sizeMb = (stat.size / (1024 * 1024)).toFixed(1);
    console.log(`  -> ${f}  (${sizeMb} MB)`);
  });
  console.log(`\nLocation: ${releaseDir}`);

  // Open Explorer if on Windows
  if (process.platform === 'win32' && !args.includes('--no-open')) {
    try {
      spawnSync('explorer.exe', [releaseDir], { detached: true, stdio: 'ignore' });
    } catch {
      // ignore
    }
  }
}
console.log('\nDone!\n');
