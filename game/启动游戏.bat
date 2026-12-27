@echo off
chcp 65001 >nul
cd /d "%~dp0"
where node >nul 2>nul || (echo 没找到 node，请先安装 Node.js：https://nodejs.org & pause & exit /b 1)
node serve.js --open
pause
