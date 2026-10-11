@echo off
rem AZ-305 study app launcher (used by logon autostart and manual start)
rem Sets PORT=3210 and runs the server, logging to server.log
cd /d "%~dp0.."
set "PORT=3210"
set "NODE=C:\Program Files\nodejs\node.exe"
if not exist "%NODE%" set "NODE=node"
"%NODE%" server.js >> server.log 2>&1
