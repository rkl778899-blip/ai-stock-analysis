@echo off
start cmd /k "cd /d "%~dp0backend" && start_backend.bat"
timeout /t 5 >nul
start cmd /k "cd /d "%~dp0frontend" && start_frontend.bat"
timeout /t 8 >nul
start http://localhost:5173
