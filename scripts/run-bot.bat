@echo off
rem Builds and runs the bot, writing all output to logs\bot.log (used by autostart).
cd /d "%~dp0.."
if not exist "logs" mkdir "logs"

echo ================================================== >> "logs\bot.log"
echo [START] %date% %time% >> "logs\bot.log"
echo ================================================== >> "logs\bot.log"

rem After an update (git pull) the dependencies may have changed: install them when the lock file is newer
node -e "const f=require('fs');process.exit(!f.existsSync('node_modules/.package-lock.json')||f.statSync('package-lock.json').mtimeMs>f.statSync('node_modules/.package-lock.json').mtimeMs?1:0)"
if errorlevel 1 (
    echo [INFO] Installing dependencies... >> "logs\bot.log"
    call npm install --no-audit --no-fund >> "logs\bot.log" 2>&1
    if errorlevel 1 (
        echo [ERROR] npm install failed, see messages above. >> "logs\bot.log"
        exit /b 1
    )
)

call npm run build >> "logs\bot.log" 2>&1
if errorlevel 1 (
    echo [ERROR] Build failed, see messages above. >> "logs\bot.log"
    exit /b 1
)

rem Absolute path lets stop-bot.bat find exactly this bot process
node "%CD%\dist\index.js" >> "logs\bot.log" 2>&1
