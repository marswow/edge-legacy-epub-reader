@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo ================================================================
echo   Edge Legacy EPUB Reader - Register App Association (.epub)
echo ================================================================
echo.
if not exist "launcher\EdgeLegacyEpub.exe" (
  node scripts\build-launcher.js
)
node scripts\register-file-assoc.js --mode app --open-settings
echo.
pause
