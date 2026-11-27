@echo off
title Asena Music (no-install mode)
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 goto nonode

if exist node_modules\ws goto run
echo Installing - first run only, takes about 30 seconds...
call npm install --omit=dev --no-fund --no-audit
if errorlevel 1 goto failed

:run
node server.js --share
echo.
echo Asena Music stopped.
pause
exit /b

:nonode
echo Node.js is not installed. Get it from https://nodejs.org and run this again.
echo (Or use the installer in the dist folder instead - it needs nothing else.)
pause
exit /b

:failed
echo Install failed. Check your internet connection and try again.
pause
