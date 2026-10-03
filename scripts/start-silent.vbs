Set WshShell = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
scriptDir = fso.GetParentFolderName(WScript.ScriptFullName)
batPath = scriptDir & "\run-bot.bat"

' Run hidden (0 = hide window, False = don't wait for completion)
WshShell.Run """" & batPath & """", 0, False
