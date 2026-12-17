@echo off
setlocal EnableExtensions
rem morpheFlow launcher for Windows.
rem Double-click start.vbs to run with no terminal window, or start.bat for a visible console.
rem Flags: --background (quiet logging to logs\launcher.log), --stop (stop a running instance).
title morpheFlow
cd /d "%~dp0"

if /i "%~1"=="--stop" (
  curl -fsS -X POST http://127.0.0.1:5174/api/system/shutdown >nul 2>nul
  if errorlevel 1 (
    echo morpheFlow is not running.
  ) else (
    echo Stopped morpheFlow.
  )
  exit /b 0
)

set "MF_BG=0"
if /i "%~1"=="--background" set "MF_BG=1"

curl -fsS --max-time 1 http://127.0.0.1:5173 >nul 2>nul
if not errorlevel 1 (
  if not defined MF_NO_BROWSER start "" http://127.0.0.1:5173
  exit /b 0
)

where node >nul 2>nul
if errorlevel 1 (
  if "%MF_BG%"=="1" (
    mshta vbscript:Execute("msgbox ""Node.js is not installed. Get it from https://nodejs.org and try again."",16,""morpheFlow"":close")
  ) else (
    echo Node.js is not installed. Get it from https://nodejs.org and run this again.
    pause
  )
  exit /b 1
)

if not exist logs mkdir logs

if not exist node_modules (
  if "%MF_BG%"=="1" (
    call npm install >logs\launcher.log 2>&1
  ) else (
    echo First run: installing dependencies...
    call npm install
  )
  if errorlevel 1 (
    if "%MF_BG%"=="1" (
      mshta vbscript:Execute("msgbox ""First-run npm install failed. Check logs\launcher.log for details."",16,""morpheFlow"":close")
    ) else (
      echo npm install failed. See the messages above.
      pause
    )
    exit /b 1
  )
)

rem Open the browser once the Vite server responds (up to ~20s).
if not defined MF_NO_BROWSER (
  start "" /min cmd /c "for /L %%i in (1,1,40) do (curl -fsS --max-time 1 http://127.0.0.1:5173 >nul 2>nul && (start "" http://127.0.0.1:5173 & exit /b 0) || timeout /t 1 /nobreak >nul)"
)

if "%MF_BG%"=="1" (
  call npm run dev >>logs\launcher.log 2>&1
) else (
  echo Starting morpheFlow at http://127.0.0.1:5173 ^(close this window or use Ctrl+K -^> Stop morpheFlow server^)
  call npm run dev
)
