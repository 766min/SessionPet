@echo off
rem Start the session cat (add --demo to see sample sessions)
start "" "%~dp0..\node_modules\electron\dist\electron.exe" "%~dp0.." %*
