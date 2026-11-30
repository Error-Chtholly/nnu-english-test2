@echo off
chcp 65001 >nul
title 学术英语翻译 · 刷题系统
cd /d "%~dp0"
echo.
echo   正在用默认浏览器打开刷题系统……
echo   （如果没反应，就手动双击 index.html）
echo.
start "" "index.html"
timeout /t 3 >nul
exit
