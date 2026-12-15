@echo off
cd /d "%~dp0"
if not exist node_modules call npm install
start "" cmd /c "timeout /t 6 >nul & start http://localhost:5173"
call npm run dev
