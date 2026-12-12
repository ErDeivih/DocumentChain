@echo off
REM Arranca DocumentChain evitando el bloqueo de scripts .ps1 de Windows.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0iniciar.ps1"
pause
