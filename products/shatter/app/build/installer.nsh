; T6: put the `shatter` command on the PATH for this user (A, Grant checks on Windows). The command itself is
; resources\bin\shatter.cmd (electron-builder extraResources). %LOCALAPPDATA%\Microsoft\WindowsApps is on every
; user's PATH on Windows 10 and 11, so a small shim there calls it; the user's PATH is never edited.
!macro customInstall
  CreateDirectory "$LOCALAPPDATA\Microsoft\WindowsApps"
  FileOpen $0 "$LOCALAPPDATA\Microsoft\WindowsApps\shatter.cmd" w
  FileWrite $0 "@echo off$\r$\n"
  FileWrite $0 "rem Shatter: the shatter command (removed when Shatter is uninstalled)$\r$\n"
  FileWrite $0 '"$INSTDIR\resources\bin\shatter.cmd" %*$\r$\n'
  FileClose $0
!macroend

!macro customUnInstall
  Delete "$LOCALAPPDATA\Microsoft\WindowsApps\shatter.cmd"
!macroend
