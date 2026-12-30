@echo off
setlocal EnableExtensions
title SENTRIX Stop Demo

set "QUIET="
if /i "%~1"=="--quiet" set "QUIET=1"

if not defined QUIET (
  echo ========================================
  echo   SENTRIX - Stopping Demo Services
  echo ========================================
)

powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$ErrorActionPreference = 'SilentlyContinue';" ^
  "$ports = 3001,4001,4002,4003,5173;" ^
  "Get-NetTCPConnection -State Listen -LocalPort $ports | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force };" ^
  "Get-CimInstance Win32_Process | Where-Object { $_.ProcessId -ne $PID -and $_.Name -match 'python' -and $_.CommandLine -match 'webcam_server\.py|detector\.py' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force };" ^
  "Get-CimInstance Win32_Process | Where-Object { $_.ProcessId -ne $PID -and $_.Name -eq 'node.exe' -and $_.CommandLine -match 'pretend-rover|pretend-camera|sentrix.*server|vite' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }"

taskkill /FI "WINDOWTITLE eq SENTRIX - Pretend Rover*" /T /F >nul 2>&1
taskkill /FI "WINDOWTITLE eq SENTRIX - Webcam Server*" /T /F >nul 2>&1
taskkill /FI "WINDOWTITLE eq SENTRIX - Backend Server*" /T /F >nul 2>&1
taskkill /FI "WINDOWTITLE eq SENTRIX - Web App*" /T /F >nul 2>&1
taskkill /FI "WINDOWTITLE eq SENTRIX - AI Detector*" /T /F >nul 2>&1

ping -n 2 127.0.0.1 >nul

powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$ports = 3001,4001,4002,4003,5173;" ^
  "$leftPorts = @(Get-NetTCPConnection -State Listen -LocalPort $ports -ErrorAction SilentlyContinue | Select-Object -ExpandProperty LocalPort -Unique);" ^
  "$leftPy = @(Get-CimInstance Win32_Process | Where-Object { $_.ProcessId -ne $PID -and $_.Name -match 'python' -and $_.CommandLine -match 'webcam_server\.py|detector\.py' });" ^
  "if ($leftPorts.Count -gt 0 -or $leftPy.Count -gt 0) {" ^
  "  Write-Host ('WARNING: Still running - ports: ' + ($leftPorts -join ',') + ' python: ' + $leftPy.Count);" ^
  "  exit 1" ^
  "} else {" ^
  "  Write-Host 'ALL STOPPED - camera and ports released.'" ^
  "}"
set "STOP_RC=%ERRORLEVEL%"

if not defined QUIET (
  echo.
  if not defined SENTRIX_NO_PAUSE pause
)

endlocal & exit /b %STOP_RC%
