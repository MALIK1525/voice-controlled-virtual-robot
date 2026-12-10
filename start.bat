@echo off
REM Intelligent Voice-Controlled Virtual Robot - Windows launcher
cd /d "%~dp0"
where python >nul 2>nul
if errorlevel 1 (
  echo Python was not found on PATH. Install Python 3.9+ from python.org
  pause
  exit /b 1
)
if not exist ".deps-ok" (
  echo Installing dependencies...
  python -m pip install -r requirements.txt
  if errorlevel 1 (
    echo Dependency installation failed. Try:  py -m pip install -r requirements.txt
    pause
    exit /b 1
  )
  echo ok > .deps-ok
)
python app.py
pause
