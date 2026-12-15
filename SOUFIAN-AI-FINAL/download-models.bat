@echo off
cd /d "%~dp0"
if not exist "public\models" mkdir "public\models"
echo Downloading the optional high-quality background model (176 MB, one time).
echo Each file is checked with SHA-256 and deleted if it does not match.
powershell -NoProfile -Command "[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12; function Get-Model($url,$file,$sha){ if (Test-Path $file) { if ((Get-FileHash $file -Algorithm SHA256).Hash.ToLower() -eq $sha) { Write-Host ('Already installed and verified: ' + $file); return } else { Remove-Item $file -Force } }; try { Invoke-WebRequest -UseBasicParsing -Uri $url -OutFile ($file + '.tmp'); if ((Get-FileHash ($file + '.tmp') -Algorithm SHA256).Hash.ToLower() -eq $sha) { Move-Item ($file + '.tmp') $file -Force; Write-Host ('OK: ' + $file) } else { Remove-Item ($file + '.tmp') -Force; Write-Host ('FAILED (checksum): ' + $file) } } catch { if (Test-Path ($file + '.tmp')) { Remove-Item ($file + '.tmp') -Force }; Write-Host ('FAILED (download): ' + $file + ' - ' + $_.Exception.Message) } }; Get-Model 'https://github.com/danielgatis/rembg/releases/download/v0.0.0/u2net.onnx' 'public\models\u2net.onnx' '8d10d2f3bb75ae3b6d527c77944fc5e7dcd94b29809d47a739a7a728a912b491'"
pause
