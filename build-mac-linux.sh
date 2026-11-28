#!/bin/bash

echo ""
echo "  ====================================================="
echo "   PETS' LIFE CARE POS — Desktop App Builder"
echo "   Developed by Ahmed Yasin"
echo "  ====================================================="
echo ""

# Check Node.js
if ! command -v node &> /dev/null; then
    echo "  [ERROR] Node.js is not installed."
    echo "  Install from: https://nodejs.org"
    exit 1
fi

echo "  [OK] Node.js: $(node --version)"
echo ""

echo "  Step 1/2: Installing dependencies..."
npm install || { echo "  [ERROR] npm install failed."; exit 1; }

echo ""
echo "  Step 2/2: Detecting OS and building..."

OS="$(uname -s)"
case "${OS}" in
    Darwin*)
        echo "  Building for macOS..."
        npm run build-mac
        ;;
    Linux*)
        echo "  Building for Linux..."
        npm run build-linux
        ;;
    *)
        echo "  Unknown OS. Try: npm run build-win / build-mac / build-linux"
        exit 1
        ;;
esac

echo ""
echo "  ====================================================="
echo "   BUILD COMPLETE! Check the 'dist' folder."
echo "  ====================================================="
echo ""
