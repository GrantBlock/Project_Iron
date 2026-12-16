@echo off
rem Jolt Demo launcher (Grant 2026-12-16): starts Jolt Demo with --jolt-demo, so the sample data and the "Demo data" badge load.
rem Keep this file in the same folder as "Jolt Demo.exe" (installed demo) or Jolt-Demo-*-portable.exe (portable demo).
if exist "%~dp0Jolt Demo.exe" (
  start "" "%~dp0Jolt Demo.exe" --jolt-demo
  exit /b 0
)
for %%f in ("%~dp0Jolt-Demo-*-portable.exe") do (
  start "" "%%~ff" --jolt-demo
  exit /b 0
)
echo Jolt Demo was not found next to this file.
pause
exit /b 1
