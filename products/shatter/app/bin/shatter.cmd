@echo off
rem T6: the `shatter` command on Windows. Runs bin\shatter.mjs with Node when it is installed, else with Shatter's
rem own runtime (Electron as Node). Installed in <install folder>\resources\bin\ (electron-builder extraResources).
setlocal
where node >nul 2>nul
if %errorlevel%==0 (
  node "%~dp0shatter.mjs" %*
) else (
  set ELECTRON_RUN_AS_NODE=1
  "%~dp0..\..\Shatter.exe" "%~dp0shatter.mjs" %*
)
exit /b %errorlevel%
