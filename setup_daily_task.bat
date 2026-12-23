@echo off
title Setup Daily 8 AM Chess Report
setlocal

set "TASK_NAME=ChessReview-Daily-8AM"
set "SCRIPT_PATH=%~dp0backend\run_daily_report.py"

for /f "delims=" %%I in ('where python') do (
    set "PYTHON_EXE=%%I"
    goto :found_python
)

:found_python
if not defined PYTHON_EXE (
    echo ERROR: Python was not found in PATH.
    pause
    exit /b 1
)

echo Registering daily 8:00 AM Windows Task Scheduler job: %TASK_NAME%
echo Python: %PYTHON_EXE%
echo Script: %SCRIPT_PATH%
echo.

schtasks /Create /TN "%TASK_NAME%" /SC DAILY /ST 08:00 /TR "\"%PYTHON_EXE%\" \"%SCRIPT_PATH%\"" /F

if %errorlevel% equ 0 (
    echo.
    echo SUCCESS! Your daily chess analysis will run automatically every day at 8:00 AM.
    echo Reports are saved in the Daily tab of the app and inside the reports\ folder.
) else (
    echo.
    echo Could not create the scheduled task. Try right-clicking this file and choosing "Run as administrator".
)
echo.
pause
