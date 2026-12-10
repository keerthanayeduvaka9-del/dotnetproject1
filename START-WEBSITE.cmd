@echo off
setlocal
cd /d "%~dp0"
echo.
echo Starting Keerthan's Home Food...
echo Keep this window open while using the website.
echo Then open: http://localhost:5088
echo.
dotnet run --launch-profile HomeFood
