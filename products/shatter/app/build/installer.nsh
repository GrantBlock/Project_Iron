; T6: put the `shatter` command on the PATH for this user (A, Grant checks on Windows). The command itself is
; resources\bin\shatter.cmd (electron-builder extraResources). %LOCALAPPDATA%\Microsoft\WindowsApps is on every
; user's PATH on Windows 10 and 11, so a small shim there calls it; the user's PATH is never edited.
; Review round 1: line 2 of the shim is a marker; a shatter.cmd without it (not Shatter's) is never overwritten or
; deleted.
!define SHATTER_SHIM "$LOCALAPPDATA\Microsoft\WindowsApps\shatter.cmd"
!define SHATTER_MARK "rem Shatter: the shatter command (removed when Shatter is uninstalled)"

; $R9 = "1" when the shim is missing or is Shatter's own. `id` keeps the labels unique per use.
!macro shatterShimIsOurs id
  StrCpy $R9 "1"
  IfFileExists "${SHATTER_SHIM}" 0 shatterOurs_${id}
  StrCpy $R9 "0"
  FileOpen $R8 "${SHATTER_SHIM}" r
  FileRead $R8 $R7
  FileRead $R8 $R7
  FileClose $R8
  StrCmp $R7 "${SHATTER_MARK}$\r$\n" 0 shatterOurs_${id}
  StrCpy $R9 "1"
  shatterOurs_${id}:
!macroend

!macro customInstall
  !insertmacro shatterShimIsOurs install
  StrCmp $R9 "1" 0 shatterInstallDone
  CreateDirectory "$LOCALAPPDATA\Microsoft\WindowsApps"
  FileOpen $R8 "${SHATTER_SHIM}" w
  FileWrite $R8 "@echo off$\r$\n"
  FileWrite $R8 "${SHATTER_MARK}$\r$\n"
  FileWrite $R8 '"$INSTDIR\resources\bin\shatter.cmd" %*$\r$\n'
  FileClose $R8
  shatterInstallDone:
!macroend

!macro customUnInstall
  IfFileExists "${SHATTER_SHIM}" 0 shatterUninstallDone
  !insertmacro shatterShimIsOurs uninstall
  StrCmp $R9 "1" 0 shatterUninstallDone
  Delete "${SHATTER_SHIM}"
  shatterUninstallDone:
!macroend
