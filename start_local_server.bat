@echo off
REM ============================================================================
REM VAI TRÒ FILE: start_local_server.bat (Script khởi chạy máy chủ web cục bộ)
REM - Tự động mở HTTP server trên cổng 8000 (http://localhost:8000) bằng Python
REM   trên Windows để trình duyệt tải được ES Modules và file cấu hình JSON.
REM ============================================================================

@echo off
setlocal
cd /d "%~dp0"
echo Starting Chemcraft AI at http://localhost:8000
echo Keep this window open while playing. Press Ctrl+C to stop.
where py >nul 2>nul
if %errorlevel%==0 (
  py -m http.server 8000
) else (
  python -m http.server 8000
)
pause
