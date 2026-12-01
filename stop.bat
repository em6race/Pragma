@echo off
set "PID_FILE=%APPDATA%\Pragma\pragma.pid"
if exist "%PID_FILE%" (
    set /p PRAGMA_PID=<"%PID_FILE%"
    if defined PRAGMA_PID (
        taskkill /F /PID %PRAGMA_PID% >nul 2>&1
    )
    del /F /Q "%PID_FILE%" >nul 2>&1
    echo Pragma зупинена.
) else (
    echo Pragma не запущена ^(PID-файл не знайдено^).
)
timeout /t 2 >nul
