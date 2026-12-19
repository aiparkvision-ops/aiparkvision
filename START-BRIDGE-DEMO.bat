@echo off
title Park-Vision Bridge (DEMO)
cd /d "%~dp0bridge"
if not exist node_modules call npm install
node bridge.js --demo
pause
