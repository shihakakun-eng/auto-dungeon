@echo off
cd /d "%~dp0"
set PY=python
where py >nul 2>nul && set PY=py
%PY% --version >nul 2>nul || goto nopython
%PY% -c "import cv2, numpy, mss, webview" >nul 2>nul || %PY% -m pip install -r requirements.txt
%PY% app.py
if errorlevel 1 pause
exit /b
:nopython
echo Python not found. Install Python 3.13 from python.org
echo and tick "Add python.exe to PATH", then open start.bat again.
pause
