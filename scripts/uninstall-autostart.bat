@echo off
echo Removing Anti-Impulse Finance Bot from Windows Startup...
powershell -NoProfile -Command "if (Test-Path \"$env:APPDATA\Microsoft\Windows\Start Menu\Programs\Startup\AntiImpulseBot.lnk\") { Remove-Item \"$env:APPDATA\Microsoft\Windows\Start Menu\Programs\Startup\AntiImpulseBot.lnk\" -Force; Write-Host 'Autostart shortcut removed.' } else { Write-Host 'Autostart was not configured.' }"
pause
