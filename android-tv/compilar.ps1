# Compila el APK de IPTV para Android TV sin Gradle. Requiere JDK 17 y el SDK de Android (plataforma 34 y build-tools 34.0.0).
# Uso:  powershell -File android-tv\compilar.ps1     -> genera android-tv\salida\IPTV-TV.apk (firmado con la clave de depuracion)
$ErrorActionPreference = 'Stop'
$aqui = Split-Path -Parent $MyInvocation.MyCommand.Path
$jdk = (Get-ChildItem 'C:\Program Files\Eclipse Adoptium' -Directory | Where-Object Name -like 'jdk-17*' | Select-Object -First 1).FullName
$sdk = if ($env:ANDROID_HOME) { $env:ANDROID_HOME } else { "$env:LOCALAPPDATA\Android\Sdk" }
$bt = "$sdk\build-tools\34.0.0"; $jar = "$sdk\platforms\android-34\android.jar"
$env:JAVA_HOME = $jdk; $env:Path = "$jdk\bin;$env:Path"
$o = "$aqui\salida"; $t = "$aqui\trabajo"
foreach ($d in $o, $t) { if (Test-Path $d) { Remove-Item $d -Recurse -Force }; New-Item -ItemType Directory $d | Out-Null }
New-Item -ItemType Directory "$t\gen", "$t\clases", "$t\dex" | Out-Null

& "$bt\aapt2.exe" compile --dir "$aqui\res" -o "$t\res.zip"; if ($LASTEXITCODE) { throw 'aapt2 compile' }
& "$bt\aapt2.exe" link -o "$t\base.apk" -I $jar --manifest "$aqui\AndroidManifest.xml" --min-sdk-version 21 --target-sdk-version 34 --version-code 1 --version-name 1.0 --java "$t\gen" "$t\res.zip"; if ($LASTEXITCODE) { throw 'aapt2 link' }
$fuentes = @(Get-ChildItem "$aqui\src" -Recurse -Filter *.java | ForEach-Object FullName) + @(Get-ChildItem "$t\gen" -Recurse -Filter *.java | ForEach-Object FullName)
& javac -encoding UTF-8 -source 8 -target 8 -Xlint:-options -cp $jar -d "$t\clases" $fuentes; if ($LASTEXITCODE) { throw 'javac' }
$clases = @(Get-ChildItem "$t\clases" -Recurse -Filter *.class | ForEach-Object FullName)
& "$bt\d8.bat" --lib $jar --min-api 21 --output "$t\dex" $clases; if ($LASTEXITCODE) { throw 'd8' }

Add-Type -AssemblyName System.IO.Compression.FileSystem
$z = [System.IO.Compression.ZipFile]::Open("$t\base.apk", 'Update')
[void][System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($z, "$t\dex\classes.dex", 'classes.dex', 'Optimal')
$z.Dispose()

& "$bt\zipalign.exe" -f -p 4 "$t\base.apk" "$t\alineado.apk"; if ($LASTEXITCODE) { throw 'zipalign' }
$ks = "$env:USERPROFILE\.android\debug.keystore"
if (-not (Test-Path $ks)) {
  New-Item -ItemType Directory -Force (Split-Path $ks) | Out-Null
  & keytool -genkeypair -keystore $ks -storepass android -keypass android -alias androiddebugkey -keyalg RSA -keysize 2048 -validity 10000 -dname 'CN=Android Debug,O=Android,C=US'
}
& "$bt\apksigner.bat" sign --ks $ks --ks-pass pass:android --key-pass pass:android --ks-key-alias androiddebugkey --out "$o\IPTV-TV.apk" "$t\alineado.apk"; if ($LASTEXITCODE) { throw 'apksigner' }
& "$bt\apksigner.bat" verify "$o\IPTV-TV.apk"; if ($LASTEXITCODE) { throw 'verify' }
Remove-Item $t -Recurse -Force
"APK listo: $o\IPTV-TV.apk (" + [math]::Round((Get-Item "$o\IPTV-TV.apk").Length / 1KB) + " KB)"
