@echo off
chcp 65001 >nul
cd /d "%~dp0"
if "%~1"=="" (
  node server\index.js --open-app
) else (
  node server\index.js --open-app "%~1"
)
