@echo off
REM Desktop entry point. Resolve paths from this script so it can be launched from Explorer or a terminal.
cd /d "%~dp0"
call "%~dp0start_studio.bat"
