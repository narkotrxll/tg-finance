@echo off
cd /d "%~dp0"
echo Setting up autostart for Anti-Impulse Finance Bot...
powershell -NoProfile -ExecutionPolicy Bypass -Command "$ws = New-Object -ComObject WScript.Shell; $startup = [System.Environment]::GetFolderPath('Startup'); $lnkPath = Join-Path $startup 'AntiImpulseBot.lnk'; $s = $ws.CreateShortcut($lnkPath); $s.TargetPath = 'wscript.exe'; $vbs = (Resolve-Path 'start-silent.vbs').Path; $s.Arguments = \"`\"$vbs`\"\"; $s.WorkingDirectory = (Resolve-Path '..').Path; $s.Description = 'Anti-Impulse Telegram Finance Bot Autostart'; $s.Save(); Write-Host 'Autostart shortcut successfully created in Startup folder!'"
echo.
echo [SUCCESS] Bot will now start automatically when Windows boots up in the background.
pause
