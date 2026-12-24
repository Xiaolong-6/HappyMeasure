@echo off
setlocal
title HappyMeasure - 8 hour simulator test
if not exist "%~dp0HappyMeasure.Engine.exe" (
  echo Extract the entire HappyMeasure folder before running this check.
  pause
  exit /b 1
)
if not defined LOCALAPPDATA (
  echo No local application data folder is available.
  pause
  exit /b 1
)
set "REPORT=%LOCALAPPDATA%\HappyMeasure\validation\sim-%RANDOM%-%RANDOM%"
mkdir "%REPORT%" || (
  echo Could not create a new report folder.
  pause
  exit /b 1
)
echo HappyMeasure - 8 hours of simulated acquisition and a save / reopen check.
echo No physical instrument or serial port will be used.
echo Keep this window open and the computer awake.
echo A progress record is added each minute to:
echo "%REPORT%\progress.jsonl"
"%~dp0HappyMeasure.Engine.exe" --endurance soak 28800 --progress "%REPORT%\progress.jsonl" > "%REPORT%\result.json" 2> "%REPORT%\errors.txt"
if errorlevel 1 (
  echo The test did not pass. See errors.txt and progress.jsonl in:
  echo "%REPORT%"
  pause
  exit /b 1
)
echo The simulator completed the test. The result is in:
echo "%REPORT%\result.json"
type "%REPORT%\result.json"
pause
exit /b 0
