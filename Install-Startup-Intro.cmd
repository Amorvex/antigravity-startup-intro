@echo off
powershell.exe -NoLogo -NoProfile -File "%~dp0scripts\Manage-Startup-Intro.ps1" -Action Install
set "result=%errorlevel%"
echo.
pause
exit /b %result%
