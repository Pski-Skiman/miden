@echo off
setlocal
cd /d "%~dp0" || exit /b 1

REM Prefer the project environment, then try Python installations already on PATH.
call :try_launch "%~dp0.venv\Scripts\python.exe"
if not errorlevel 1 exit /b 0

for /f "delims=" %%I in ('where.exe $PATH:python.exe 2^>nul') do (
  call :try_launch "%%I"
  if not errorlevel 1 exit /b 0
)

echo MIDEN could not find Python 3.12+ with the desktop dependencies installed.
echo From the MIDEN directory, run:
echo   py -3.12 -m venv .venv
echo   .venv\Scripts\python.exe -m pip install -r app\desktop\requirements.txt
pause
exit /b 1

:try_launch
REM Probe with console Python, then use the matching pythonw.exe for the desktop window.
if not exist "%~dp1pythonw.exe" exit /b 1
"%~1" -B -c "import sys; sys.path.insert(0, r'app\desktop\lib'); import webview; sys.exit(0 if sys.version_info >= (3, 12) else 1)" >nul 2>&1
if errorlevel 1 exit /b 1
start "" "%~dp1pythonw.exe" "%~dp0desktop_client.py"
exit /b %errorlevel%
