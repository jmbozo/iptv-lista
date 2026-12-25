# Mantiene un tunel de Cloudflare hacia el receptor (puerto 8780) y guarda su direccion en ..\tunel-receptor.txt para que el generador la publique en nucleo.json.
# Reinicia el tunel si se cae. Uso: powershell -File tunel-receptor.ps1   (lo lanza la tarea IPTV-Receptor-Tunel)
$cf = 'C:\Program Files (x86)\cloudflared\cloudflared.exe'
$salida = Join-Path (Split-Path $PSScriptRoot -Parent) 'tunel-receptor.txt'
$err = Join-Path $PSScriptRoot 'tunel.log'
while ($true) {
  Remove-Item $err -ErrorAction SilentlyContinue
  $p = Start-Process -FilePath $cf -ArgumentList 'tunnel','--url','http://localhost:8780','--edge-ip-version','4','--no-autoupdate' -RedirectStandardError $err -WindowStyle Hidden -PassThru
  $url = $null
  for ($i = 0; $i -lt 60 -and -not $url -and -not $p.HasExited; $i++) {
    Start-Sleep 1
    if (Test-Path $err) { $m = Select-String -Path $err -Pattern 'https://[a-z0-9-]+\.trycloudflare\.com' | Select-Object -First 1; if ($m) { $url = $m.Matches[0].Value } }
  }
  if ($url) { Set-Content -Path $salida -Value $url -Encoding ascii }
  $p.WaitForExit()
  Start-Sleep 10
}
