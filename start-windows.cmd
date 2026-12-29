@echo off
chcp 65001 >nul
cd /d "%~dp0"
where node >nul 2>&1 || (echo 请先从 https://nodejs.org 安装 Node.js 24 或更新的长期支持版。 & pause & exit /b 1)
node tools\launch.mjs
if errorlevel 1 pause
