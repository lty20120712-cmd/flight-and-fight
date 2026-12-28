@echo off
chcp 65001 >nul
title FAF 地图编辑器
cd /d "%~dp0"
where node >nul 2>nul || (echo 没找到 node，请先安装 Node.js：https://nodejs.org & pause & exit /b 1)
node serve.js --open || pause
