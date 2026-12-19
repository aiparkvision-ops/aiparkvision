@echo off
title Park-Vision Bridge
cd /d "%~dp0bridge"
if not exist node_modules (
  echo Pehli baar: packages install ho rahe hain...
  call npm install
)
if not exist config.json (
  echo.
  echo config.json nahi mili. config.example.json ko copy karke config.json banao
  echo aur usme siteUrl aur key bharo. Guide ka section dekho.
  pause
  exit /b
)
node bridge.js
pause
