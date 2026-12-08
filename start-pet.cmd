@echo off
rem Start the session cat (add --demo to see sample sessions)
start "" "%~dp0node_modules\electron\dist\electron.exe" "%~dp0." %*
