@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo ================================================================
echo   Edge Legacy EPUB Reader - Register Browser Association (.epub)
echo ================================================================
echo.
echo Select browser for .epub files:
echo   [1] Microsoft Edge
echo   [2] Google Chrome
echo   [3] Auto detect (prefer Edge)
echo.
set "choice=1"
set /p choice=Enter choice [1/2/3] (default 1): 
set "browser=edge"
if "%choice%"=="2" set "browser=chrome"
if "%choice%"=="3" set "browser=auto"
echo.
if not exist "public\Assets\EdgeLegacyEPUB.ico" (
  node scripts\build-launcher.js
)
node scripts\register-file-assoc.js --mode browser --browser %browser% --open-settings
echo.
pause
