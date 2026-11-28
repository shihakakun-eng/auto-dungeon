@echo off
cd /d "%~dp0"
set PY=python
where py >nul 2>nul && set PY=py
%PY% -m pip install -r requirements.txt pyinstaller || goto fail
%PY% -m PyInstaller --noconfirm --clean --onefile --noconsole --name AutoDungeon --icon app.ico --add-data "ui;ui" app.py || goto fail
echo.
echo Done: dist\AutoDungeon.exe
pause
exit /b 0
:fail
echo Build failed.
pause
exit /b 1
