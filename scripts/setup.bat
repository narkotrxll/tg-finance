@echo off
chcp 65001 >nul
cd /d "%~dp0.."

where node >nul 2>nul
if errorlevel 1 (
    echo [ERROR] Node.js not found. Install Node.js 22+ from https://nodejs.org and run this file again.
    pause
    exit /b 1
)

if not exist "node_modules" (
    echo Installing dependencies, please wait...
    call npm install
    if errorlevel 1 (
        pause
        exit /b 1
    )
)

node scripts\setup.mjs
pause
