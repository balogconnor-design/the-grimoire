# Makes the Android app's launcher icons and splash screens from the logo (replacing Capacitor's defaults).
# Run from the repo root after changing the logo:  powershell -ExecutionPolicy Bypass -File scripts/make-android-icons.ps1
param([string]$Logo = 'src/assets/grimoire-logo.png', [string]$Background = '#141414')
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$root = Split-Path -Parent $PSScriptRoot
$src = [System.Drawing.Image]::FromFile((Resolve-Path (Join-Path $root $Logo)))
$res = Join-Path $root 'android/app/src/main/res'

function Save-Png([int]$w, [int]$h, [double]$scale, [string]$bg, [string]$path) {
  $bmp = New-Object System.Drawing.Bitmap $w, $h
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
  $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  if ($bg) { $g.Clear([System.Drawing.ColorTranslator]::FromHtml($bg)) }
  $d = [int]([Math]::Min($w, $h) * $scale)
  $g.DrawImage($src, [int](($w - $d) / 2), [int](($h - $d) / 2), $d, $d)
  $g.Dispose()
  $bmp.Save($path, [System.Drawing.Imaging.ImageFormat]::Png)
  $bmp.Dispose()
}

# Launcher icons: legacy (logo on the dark background) and adaptive foreground (logo inside the safe zone).
$densities = @{ 'mdpi' = 48; 'hdpi' = 72; 'xhdpi' = 96; 'xxhdpi' = 144; 'xxxhdpi' = 192 }
foreach ($d in $densities.Keys) {
  $size = $densities[$d]
  $dir = Join-Path $res "mipmap-$d"
  Save-Png $size $size 0.82 $Background (Join-Path $dir 'ic_launcher.png')
  Save-Png $size $size 0.82 $Background (Join-Path $dir 'ic_launcher_round.png')
  $fg = [int]($size * 108 / 48)
  Save-Png $fg $fg 0.58 $null (Join-Path $dir 'ic_launcher_foreground.png')
  Write-Host "  mipmap-$d"
}
Set-Content (Join-Path $res 'values/ic_launcher_background.xml') "<?xml version=`"1.0`" encoding=`"utf-8`"?>`n<resources>`n    <color name=`"ic_launcher_background`">$Background</color>`n</resources>`n"

# Splash screens: every existing splash.png, same size, logo centered on the dark background.
Get-ChildItem $res -Recurse -Filter 'splash.png' | ForEach-Object {
  $old = [System.Drawing.Image]::FromFile($_.FullName); $w = $old.Width; $h = $old.Height; $old.Dispose()
  Save-Png $w $h 0.28 $Background $_.FullName
  Write-Host "  $($_.Directory.Name)/splash.png"
}
$src.Dispose()
