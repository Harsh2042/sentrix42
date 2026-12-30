@echo off
setlocal EnableExtensions
title SENTRIX Start Demo

cd /d "%~dp0"
set "ROOT=%CD%"

echo ========================================
echo   SENTRIX - Local Demo Launcher
echo ========================================
echo Folder: "%ROOT%"
echo.

where node >nul 2>&1
if errorlevel 1 (
  echo ERROR: Node.js is not installed or not on PATH.
  echo Install Node.js 22.5+ and run this file again.
  goto :fail
)

if not exist "%ROOT%\pretend-rover\node_modules\ws" (
  echo ERROR: Missing pretend-rover packages.
  echo Run: npm --prefix pretend-rover install
  goto :fail
)

if not exist "%ROOT%\server\node_modules\ws" (
  echo ERROR: Missing server packages.
  echo Run: npm --prefix server install
  goto :fail
)

if not exist "%ROOT%\web\node_modules\vite" (
  echo ERROR: Missing web packages.
  echo Run: npm --prefix web install
  goto :fail
)

if not exist "%ROOT%\ai\.venv\Scripts\python.exe" (
  echo ERROR: Missing Python virtual environment at ai\.venv\Scripts\python.exe
  echo See README.md section 6 to create ai\.venv and install ai\requirements.txt.
  goto :fail
)

if not exist "%ROOT%\ai\models\yolo26n.pt" (
  echo ERROR: Missing AI model file at ai\models\yolo26n.pt
  echo Run: ai\.venv\Scripts\python.exe ai\download_model.py
  goto :fail
)

if not exist "%ROOT%\server\data\users.json" (
  echo ERROR: No Admin account found in server\data\users.json.
  echo Run: cd server ^&^& npm run setup-admin
  goto :fail
)

echo [1/6] Stopping any old SENTRIX copies...
call "%ROOT%\stop-demo.bat" --quiet

echo [2/6] Preparing random session tokens...
set "AI_INGEST_TOKEN="
for /f "usebackq delims=" %%T in (`node -e "console.log(require('crypto').randomBytes(24).toString('base64url'))"`) do set "AI_INGEST_TOKEN=%%T"
if not defined AI_INGEST_TOKEN (
  echo ERROR: Failed to generate session AI token.
  goto :fail
)
set "ROVER_AUTH_TOKEN="
for /f "usebackq delims=" %%R in (`node -e "console.log(require('crypto').randomBytes(24).toString('base64url'))"`) do set "ROVER_AUTH_TOKEN=%%R"
if not defined ROVER_AUTH_TOKEN (
  echo ERROR: Failed to generate session rover token.
  set "AI_INGEST_TOKEN="
  goto :fail
)

set "CAMERA_URL=http://127.0.0.1:4003"
set "SERVER_URL=http://127.0.0.1:3001"

echo [3/6] Starting pretend rover, webcam server, backend server, and web app...
start "SENTRIX - Pretend Rover" /D "%ROOT%" cmd /k "npm --prefix pretend-rover start"
start "SENTRIX - Webcam Server" /D "%ROOT%" cmd /k "ai\.venv\Scripts\python.exe ai/webcam_server.py"
start "SENTRIX - Backend Server" /D "%ROOT%" cmd /k "npm --prefix server start"
start "SENTRIX - Web App" /D "%ROOT%" cmd /k "npm --prefix web run dev"

echo [4/6] Waiting for server, webcam, and web app to become ready...
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$srvOk = $false; $webOk = $false; $camOk = $false;" ^
  "for ($i = 0; $i -lt 50; $i++) {" ^
  "  if (-not $srvOk) { try { $h = Invoke-RestMethod 'http://127.0.0.1:3001/health' -TimeoutSec 2; if ($h.roverLinkState -eq 'connected') { $srvOk = $true } } catch {} }" ^
  "  if (-not $camOk) { try { $c = Invoke-RestMethod 'http://127.0.0.1:4003/health' -TimeoutSec 2; $camOk = $true } catch {} }" ^
  "  if (-not $webOk) { try { $w = Invoke-WebRequest 'http://localhost:5173/' -UseBasicParsing -TimeoutSec 2; if ($w.StatusCode -eq 200) { $webOk = $true } } catch {} }" ^
  "  if ($srvOk -and $camOk -and $webOk) { break }" ^
  "  Start-Sleep -Milliseconds 500" ^
  "}" ^
  "Write-Host ('  Rover+Server: ' + $srvOk + ' | Webcam: ' + $camOk + ' | Web: ' + $webOk);" ^
  "if (-not ($srvOk -and $webOk)) { exit 1 }"
if errorlevel 1 (
  echo.
  echo ERROR: Server or web app did not become ready in time.
  echo Check the open SENTRIX windows for error messages.
  set "AI_INGEST_TOKEN="
  set "ROVER_AUTH_TOKEN="
  goto :fail
)

echo [5/6] Starting AI object detector...
start "SENTRIX - AI Detector" /D "%ROOT%" cmd /k "ai\.venv\Scripts\python.exe ai/detector.py"

set "AI_INGEST_TOKEN="
set "ROVER_AUTH_TOKEN="

echo [6/6] Opening http://localhost:5173 ...
if not defined SENTRIX_NO_BROWSER start "" "http://localhost:5173"

echo.
echo ========================================
echo   SENTRIX Demo is running!
echo   URL: http://localhost:5173
echo   AI:  http://localhost:5173/#/ai-intelligence
echo.
echo   Note: Open your laptop camera privacy
echo   shutter if the AI view looks solid grey.
echo   Run stop-demo.bat when finished.
echo ========================================
echo.
if not defined SENTRIX_NO_PAUSE pause
endlocal & exit /b 0

:fail
echo.
if not defined SENTRIX_NO_PAUSE pause
endlocal & exit /b 1
