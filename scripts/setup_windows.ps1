# HumanSim AI - one-time Windows setup (PowerShell).
# Usage:  powershell -ExecutionPolicy Bypass -File scripts\setup_windows.ps1 [-VenvPath C:\venvs\humansim]
# The venv lives OUTSIDE the repo by default: Windows' 260-character path limit breaks pip
# inside deep folders unless long paths are enabled (see README > Troubleshooting).
param(
    [string]$VenvPath = "C:\venvs\humansim"
)
$ErrorActionPreference = "Stop"
$Repo = Split-Path -Parent $PSScriptRoot

Write-Host "==> Creating Python 3.12 venv at $VenvPath"
py -3.12 -m venv $VenvPath
$Py = Join-Path $VenvPath "Scripts\python.exe"
& $Py -m pip install --upgrade pip

Write-Host "==> Installing CPU PyTorch"
& $Py -m pip install torch==2.15.0 --index-url https://download.pytorch.org/whl/cpu

Write-Host "==> Installing HumanSim AI (editable) with dev + research extras"
& $Py -m pip install -e "$Repo[dev,research]"

Write-Host "==> Generating city layout"
Push-Location $Repo
& $Py -m scripts.export_city --seed 7
& $Py -m scripts.export_city --seed 7 --theme british
Pop-Location

Write-Host "==> Installing frontend dependencies"
Push-Location (Join-Path $Repo "frontend")
npm ci
Pop-Location

Write-Host "==> Running tests"
Push-Location $Repo
& $Py -m pytest
Pop-Location

Write-Host ""
Write-Host "Done. Activate with:  $VenvPath\Scripts\Activate.ps1"
Write-Host "Start the 3D client:  cd frontend; npm run dev   (then open http://localhost:5173)"
