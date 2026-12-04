@echo off
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$url = 'http://127.0.0.1:3456';" ^
  "function Test-Anpec { try { $r = Invoke-RestMethod -Uri ($url + '/api/health') -TimeoutSec 1; return ($r.ok -eq $true -and $r.app -eq 'cronograma-anpec') } catch { return $false } }" ^
  "if (Test-Anpec) { Start-Process $url; exit 0 }" ^
  "$proc = Start-Process -FilePath 'node' -ArgumentList 'server.mjs' -WindowStyle Hidden -PassThru;" ^
  "for ($i = 0; $i -lt 20; $i++) {" ^
  "  Start-Sleep -Milliseconds 250;" ^
  "  if ($proc.HasExited) { Write-Host 'Erro: falha ao iniciar o servidor na porta 3456 (porta em uso ou erro no Node.js).'; exit 1 }" ^
  "  if (Test-Anpec) { Start-Process $url; exit 0 }" ^
  "}" ^
  "Write-Host 'Erro: o servidor Cronograma ANPEC nao respondeu a tempo.'; exit 1"
if errorlevel 1 pause
