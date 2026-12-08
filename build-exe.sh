#!/usr/bin/env bash
set -e

echo "======================================================="
echo "   Rotocast Studio - Direct Local .EXE Compiler"
echo "======================================================="
echo ""

if ! command -v node &> /dev/null; then
    echo "[ERROR] Node.js is not installed. Please install Node.js 18+ from https://nodejs.org"
    exit 1
fi

echo "[1/2] Checking npm dependencies..."
npm install

echo "[2/2] Running local EXE compiler..."
node scripts/build-local-exe.cjs "$@"
