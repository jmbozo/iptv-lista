# Servicio automatico del relay IP Chile + tunel Cloudflare.
# Mantiene relay (puerto 8787) y cloudflared vivos; si cambia la URL del tunel,
# actualiza config.js en GitHub automaticamente (usa el token local de gh CLI).
# Se ejecuta al iniciar sesion mediante la tarea programada IPTV-Relay.
$ErrorActionPreference = 'SilentlyContinue'
Set-Location $PSScriptRoot
$log = Join-Path $PSScriptRoot 'auto.log'
$urlFile = Join-Path $PSScriptRoot 'tunnel-url.txt'
$node = 'C:\Program Files\nodejs\node.exe'
$cf = 'C:\Program Files (x86)\cloudflared\cloudflared.exe'
$gh = (Get-Command gh -ErrorAction SilentlyContinue).Source
if (-not $gh) { $gh = 'C:\Program Files\GitHub CLI\gh.exe' }

function Log($m) { Add-Content -Path $log -Value ((Get-Date -Format 'yyyy-MM-dd HH:mm:ss') + ' ' + $m) -Encoding UTF8 }

function RelayVivo {
  try {
    $c = New-Object Net.Sockets.TcpClient
    $ok = $c.ConnectAsync('127.0.0.1', 8787).Wait(800)
    $c.Close()
    return $ok
  } catch { return $false }
}

function ActualizarConfig([string]$url) {
  try {
    $tok = (& $gh auth token 2>$null | Out-String).Trim()
    if (-not $tok) { Log 'sin token de gh'; return $false }
    $headers = @{ Authorization = "Bearer $tok"; Accept = 'application/vnd.github+json'; 'X-GitHub-Api-Version' = '2022-11-28' }
    $api = 'https://api.github.com/repos/jmbozo/iptv-lista/contents/config.js'
    $cur = Invoke-RestMethod -Uri $api -Headers $headers -Method Get
    $reg = '{}'
    $regF = Join-Path $PSScriptRoot 'regiones.json'
    if (Test-Path $regF) { try { $reg = ((Get-Content $regF -Raw) -replace "`r?`n", ' ').Trim() } catch {} }
    # Conserva los proxies fijos ya configurados (p. ej. el relay de la VM); solo se reemplaza el tunel temporal.
    $extras = @()
    try {
      $curTxt = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String(($cur.content -replace '\s', '')))
      $extras = @([regex]::Matches($curTxt, "'(https://[^']+/\?url=)'") | ForEach-Object { $_.Groups[1].Value } | Where-Object { $_ -notmatch 'trycloudflare|workers\.dev' } | Select-Object -Unique)
    } catch {}
    $proxyLineas = @()
    foreach ($e in $extras) { $proxyLineas += "  '$e'," }
    $proxyLineas += "  '${url}/?url=',"
    $lineas = @(
      '// Configuracion del reproductor (actualizada automaticamente por relay/auto-servicio.ps1).',
      "window.IPTV_PROXY = 'https://iptv-proxy.jmbacevedo.workers.dev/?url=';",
      'window.IPTV_PROXIES = [',
      ($proxyLineas -join "`n"),
      "  'https://iptv-proxy.jmbacevedo.workers.dev/?url='",
      '];',
      "window.IPTV_PROXIES_POR_REGION = $reg;",
      ''
    )
    $content = ($lineas -join "`n")
    $b64 = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($content))
    $body = @{ message = 'Auto: actualizar URL del tunel del relay'; content = $b64; sha = $cur.sha; branch = 'main' } | ConvertTo-Json
    Invoke-RestMethod -Method Put -Uri $api -Headers $headers -Body $body -ContentType 'application/json' | Out-Null
    Log "config.js actualizado con $url"
    return $true
  } catch {
    Log ('error actualizando config: ' + $_.Exception.Message + ' linea ' + $_.InvocationInfo.ScriptLineNumber)
    return $false
  }
}

Log 'servicio iniciado'
while ($true) {
  try {
    if (-not (RelayVivo)) {
      Start-Process -FilePath $node -ArgumentList 'server.cjs' -WorkingDirectory $PSScriptRoot -WindowStyle Hidden | Out-Null
      Log 'relay iniciado'
      Start-Sleep -Seconds 2
    }
    if (-not (Get-Process cloudflared -ErrorAction SilentlyContinue)) {
      Remove-Item (Join-Path $PSScriptRoot 'tunnel-out.log'), (Join-Path $PSScriptRoot 'tunnel-err.log') -Force -ErrorAction SilentlyContinue
      Start-Process -FilePath $cf -ArgumentList 'tunnel', '--url', 'http://localhost:8787', '--edge-ip-version', '4' -WorkingDirectory $PSScriptRoot -RedirectStandardOutput (Join-Path $PSScriptRoot 'tunnel-out.log') -RedirectStandardError (Join-Path $PSScriptRoot 'tunnel-err.log') -WindowStyle Hidden | Out-Null
      Log 'tunnel iniciado'
    }
    if (-not (Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -match 'verificar-proxy' })) {
      Start-Process -FilePath $node -ArgumentList 'verificar-proxy.cjs' -WorkingDirectory $PSScriptRoot -WindowStyle Hidden | Out-Null
      Log 'verificador de canales iniciado'
    }
    $txt = [string](Get-Content (Join-Path $PSScriptRoot 'tunnel-out.log') -Raw -ErrorAction SilentlyContinue) + [string](Get-Content (Join-Path $PSScriptRoot 'tunnel-err.log') -Raw -ErrorAction SilentlyContinue)
    $m = [regex]::Match($txt, 'https://[a-z0-9-]+\.trycloudflare\.com')
    if ($m.Success) {
      $u = [string]$m.Value
      $prev = Get-Content $urlFile -ErrorAction SilentlyContinue | Select-Object -First 1
      if ($null -eq $prev) { $prev = '' }
      $prev = ([string]$prev).Trim()
      if ($u.Trim() -ne $prev) {
        $code = (& curl.exe -s -o NUL -w '%{http_code}' -H 'Origin: https://jmbozo.github.io' --max-time 20 ($u + '/?url=' + [uri]::EscapeDataString('https://iptv-org.github.io/iptv/countries/cl.m3u')) | Out-String).Trim()
        if ($code -eq '200') {
          if (ActualizarConfig $u) { Set-Content -Path $urlFile -Value $u -Encoding UTF8 }
        } else { Log ('tunel responde ' + $code) }
      }
    } else { Log 'esperando url del tunel' }
  } catch { Log ('bucle: ' + $_.Exception.Message + ' linea ' + $_.InvocationInfo.ScriptLineNumber) }
  Start-Sleep -Seconds 15
}
