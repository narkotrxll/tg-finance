@echo off
rem Builds and runs the bot, writing all output to logs\bot.log (used by autostart).
cd /d "%~dp0.."
if not exist "logs" mkdir "logs"

echo ================================================== >> "logs\bot.log"
echo [START] %date% %time% >> "logs\bot.log"
echo ================================================== >> "logs\bot.log"

call npm run build >> "logs\bot.log" 2>&1
if errorlevel 1 (
    echo [ERROR] Build failed, see messages above. >> "logs\bot.log"
    exit /b 1
)

rem Absolute path lets stop-bot.bat find exactly this bot process
node "%CD%\dist\index.js" >> "logs\bot.log" 2>&1
