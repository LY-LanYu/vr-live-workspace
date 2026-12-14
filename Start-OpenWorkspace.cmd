@echo off
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -File "%~dp0Start-VRChatStreaming.ps1" -Dashboard
if errorlevel 1 pause
