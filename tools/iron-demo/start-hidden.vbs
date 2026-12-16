' Project Iron demo launcher: starts tools/iron-demo/launcher.mjs with no window (Windows).
' Put a shortcut to this file in the Startup folder (README.md, "Start with Windows"). Output goes to launcher.log
' beside this file (*.log is git-ignored). Needs Node 20+ on PATH. Nothing here comes from a request or the network.
Option Explicit
Dim fso, shell, here, cmd
Set fso = CreateObject("Scripting.FileSystemObject")
Set shell = CreateObject("WScript.Shell")
here = fso.GetParentFolderName(WScript.ScriptFullName)
shell.CurrentDirectory = here
' cmd /s strips the outer quotes: cmd.exe /d /s /c "node "<here>\launcher.mjs" >> "<here>\launcher.log" 2>&1"
cmd = "cmd.exe /d /s /c """ & "node """ & here & "\launcher.mjs"" >> """ & here & "\launcher.log"" 2>&1" & """"
' 0 = hidden window, False = do not wait
shell.Run cmd, 0, False
