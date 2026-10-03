@echo off
cd /d "%~dp0.."
if not exist "logs\bot.log" (
    echo [INFO] Log file logs\bot.log does not exist yet.
    pause
    exit /b
)
echo ========================================================
echo Streaming live logs from logs\bot.log (Press Ctrl+C to exit)
echo ========================================================
powershell -NoProfile -Command "Get-Content -Path 'logs\bot.log' -Wait -Tail 30"
