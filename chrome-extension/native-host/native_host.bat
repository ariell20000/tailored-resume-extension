@echo off
where python >nul 2>&1
if %errorlevel%==0 (
  python "%~dp0native_host.py"
) else (
  py "%~dp0native_host.py"
)
