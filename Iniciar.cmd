@echo off
chcp 65001 >nul
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Necesitas Node.js 24 o posterior.
  pause
  exit /b 1
)
node servidor.mjs
if errorlevel 1 pause
