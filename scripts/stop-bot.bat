@echo off
rem Stops only the bot started from THIS folder (production or `npm run dev`).
for %%I in ("%~dp0..") do set "BOT_ROOT=%%~fI"
echo Stopping Anti-Impulse Finance Bot in %BOT_ROOT% ...
powershell -NoProfile -Command "$root = $env:BOT_ROOT; $found = $false; Get-CimInstance Win32_Process -Filter \"Name='node.exe'\" | Where-Object { $_.CommandLine -and $_.CommandLine.Contains($root) -and ($_.CommandLine -like '*dist\index.js*' -or $_.CommandLine -like '*src/index.ts*') } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue; Write-Host 'Stopped process' $_.ProcessId; $found = $true }; if (-not $found) { Write-Host 'The bot is not running.' }"
echo Done.
pause
