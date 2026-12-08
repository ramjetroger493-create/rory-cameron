@echo off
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
