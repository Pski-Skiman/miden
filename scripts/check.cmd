@echo off
rem 本机没有 PowerShell 7（pwsh）或执行策略受限时用这个入口，
rem 等价于 pwsh -NoProfile -File scripts/check.ps1。参数原样透传。
setlocal
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0check.ps1" %*
exit /b %ERRORLEVEL%
