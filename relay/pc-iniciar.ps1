# Relay gratis en tu PC (IP residencial de Chile) + tunel HTTPS de Cloudflare.
# Uso: doble clic o  powershell -ExecutionPolicy Bypass -File pc-iniciar.ps1
# Requiere: Node.js y (si falta) winget para instalar cloudflared.
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
  Write-Host 'Falta Node.js. Instalalo desde https://nodejs.org y vuelve a ejecutar.'
  Read-Host 'Enter para salir'; exit 1
}
if (-not (Get-Command cloudflared -ErrorAction SilentlyContinue)) {
  Write-Host 'Instalando cloudflared (tunel Cloudflare) con winget...'
  winget install --id Cloudflare.cloudflared -e --accept-source-agreements --accept-package-agreements
  $env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User')
}

$relay = Start-Process -FilePath 'node' -ArgumentList 'server.cjs' -WorkingDirectory $PSScriptRoot -PassThru -WindowStyle Hidden
Start-Sleep -Seconds 2
Write-Host 'Relay local activo en http://localhost:8787'
Write-Host 'Abriendo tunel HTTPS gratis. Copia la URL https://....trycloudflare.com que aparezca y agregala a config.js:'
Write-Host "  'https://LA-URL.trycloudflare.com/?url='"
Write-Host 'Deja esta ventana abierta mientras reproduces. Ctrl+C para cerrar el tunel.'
try {
  cloudflared tunnel --url http://localhost:8787 --edge-ip-version 4
} finally {
  if ($relay -and -not $relay.HasExited) { Stop-Process -Id $relay.Id -Force -ErrorAction SilentlyContinue }
}
