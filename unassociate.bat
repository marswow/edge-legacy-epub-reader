@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo ================================================================
echo   Edge Legacy EPUB Reader - Remove .epub File Associations
echo ================================================================
echo.
node scripts\register-file-assoc.js --uninstall
echo.
pause
