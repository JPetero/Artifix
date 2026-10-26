@echo off
rem Artifix Studio local tools installer: double-click to start.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0ArtifixSetup.ps1" %*
echo.
pause
