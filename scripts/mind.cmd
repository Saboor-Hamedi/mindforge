@echo off
REM MINDFORGE IDE — Windows CLI launcher (`mind .`)
REM Place scripts\ in PATH or copy mind.cmd to a folder in PATH.
setlocal

set "TARGET=%~1"
if "%TARGET%"=="" set "TARGET=%CD%"
for %%I in ("%TARGET%") do set "RESOLVED=%%~fI"

where mindforge.exe >nul 2>nul
if %ERRORLEVEL%==0 (
  start "" mindforge.exe "%RESOLVED%"
  exit /b 0
)

if exist "%LOCALAPPDATA%\MINDFORGE\mindforge.exe" (
  start "" "%LOCALAPPDATA%\MINDFORGE\mindforge.exe" "%RESOLVED%"
  exit /b 0
)

echo MindForge launcher target: %RESOLVED%
echo Add mindforge.exe to PATH, or run "mind ." directly inside MindForge's built-in Bash terminal.
exit /b 1
