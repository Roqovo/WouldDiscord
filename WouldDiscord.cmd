@echo off
cd /d "%~dp0"
if "%1"=="--launch" (
    powershell -NoProfile -WindowStyle Hidden -Command "Start-Process -FilePath 'node' -ArgumentList 'src\launcher\launcher.mjs','--launch' -WorkingDirectory '%~dp0' -WindowStyle Hidden"
) else (
    powershell -NoProfile -WindowStyle Hidden -Command "Start-Process -FilePath 'node' -ArgumentList 'src\launcher\app.mjs' -WorkingDirectory '%~dp0' -WindowStyle Hidden"
)
