@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>&1 || (echo Install Node.js 22 or later. & pause & exit /b 1)
node server.mjs --demo
pause
