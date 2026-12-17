@echo off
setlocal
cd /d "%~dp0"
set "PATH=%~dp0.venv-win\Scripts;%PATH%"
set "PYTHONUTF8=1"
where ffmpeg >nul 2>nul || (echo FFmpeg is required on PATH. & goto fail)
where ffprobe >nul 2>nul || (echo FFprobe is required on PATH. & goto fail)
if not exist ".venv-win\Scripts\python.exe" (
    where py >nul 2>nul
    if errorlevel 1 (
        python -m venv .venv-win
    ) else (
        py -3 -m venv .venv-win
    )
    if errorlevel 1 goto fail
)
.venv-win\Scripts\python.exe -c "import sys; assert sys.version_info >= (3,10)" || goto fail
if not exist .venv-win\ready (
    .venv-win\Scripts\python.exe -m pip install -r requirements.txt || goto fail
    echo ready>.venv-win\ready
)
if not exist "node_modules\@playwright\mcp\cli.js" set "NEED_NPM=1"
if not exist "node_modules\three\build\three.cjs" set "NEED_NPM=1"
if defined NEED_NPM (
    where npm >nul 2>nul && call npm ci --ignore-scripts --no-audit --no-fund
)
echo Open http://127.0.0.1:8766 when startup completes.
.venv-win\Scripts\python.exe run.py --open
if errorlevel 1 goto fail
exit /b
:fail
echo Check Python 3.10+, FFmpeg, and the messages above.
pause
exit /b 1
