@echo off
setlocal enabledelayedexpansion

set "SCRIPT_DIR=%~dp0"
set "CMD_FILE=%SCRIPT_DIR%cmd.txt"
set "OUT_FILE=%SCRIPT_DIR%stdout.txt"
set "ERR_FILE=%SCRIPT_DIR%stderr.txt"

:loop
if not exist "%CMD_FILE%" (
    echo cmd.txt not found, exiting.
    goto :eof
)

set "CMD="
for /f "usebackq delims= eol=" %%a in ("%CMD_FILE%") do (
    if not defined CMD if not "%%a"=="" set "CMD=%%a"
)

if not defined CMD (
    echo cmd.txt is empty, exiting.
    goto :eof
)

echo Running: !CMD!
cmd /c "!CMD!" >"%OUT_FILE%" 2>"%ERR_FILE%"

if not exist "%CMD_FILE%" (
    echo cmd.txt removed, exiting.
    goto :eof
)
goto :loop