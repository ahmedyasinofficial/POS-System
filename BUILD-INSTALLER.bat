@echo off
title Pets Life Care POS — Builder
color 0A

echo.
echo  =====================================================
echo   PETS' LIFE CARE POS — Desktop App Builder
echo   Developed by Ahmed Yasin
echo  =====================================================
echo.

:: Check if Node.js is installed
node --version >nul 2>&1
if errorlevel 1 (
    color 0C
    echo  [ERROR] Node.js is not installed!
    echo.
    echo  Please install Node.js from: https://nodejs.org
    echo  Download the LTS version, install it, then run this again.
    echo.
    pause
    exit /b 1
)

echo  [OK] Node.js found: 
node --version
echo.

echo  Step 1/3: Installing dependencies (first time may take a few minutes)...
echo.
call npm install
if errorlevel 1 (
    color 0C
    echo.
    echo  [ERROR] npm install failed. Check your internet connection and try again.
    pause
    exit /b 1
)

echo.
echo  Step 2/3: Building Windows installer...
echo.
call npm run build-win
if errorlevel 1 (
    color 0C
    echo.
    echo  [ERROR] Build failed. See error above.
    pause
    exit /b 1
)

echo.
echo  =====================================================
echo   BUILD COMPLETE!
echo  =====================================================
echo.
echo  Your installer is in the "dist" folder:
echo  → "Pets Life Care POS Setup 4.0.0.exe"
echo.
echo  Run it to install on any Windows PC.
echo.

:: Open the dist folder automatically
if exist "dist" (
    start "" "dist"
)

pause
