param(
  [Parameter(Mandatory = $true)][string]$SourceIcon,
  [Parameter(Mandatory = $true)][string]$SidebarPath,
  [Parameter(Mandatory = $true)][string]$HeaderPath
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing

function Get-LargestIconImage([string]$Path) {
  $bytes = [System.IO.File]::ReadAllBytes($Path)
  $count = [BitConverter]::ToUInt16($bytes, 4)
  $bestOffset = 0
  $bestLength = 0
  $bestArea = 0

  for ($i = 0; $i -lt $count; $i++) {
    $entry = 6 + ($i * 16)
    $width = if ($bytes[$entry] -eq 0) { 256 } else { [int]$bytes[$entry] }
    $height = if ($bytes[$entry + 1] -eq 0) { 256 } else { [int]$bytes[$entry + 1] }
    $length = [BitConverter]::ToUInt32($bytes, $entry + 8)
    $offset = [BitConverter]::ToUInt32($bytes, $entry + 12)
    $area = $width * $height
    if ($area -gt $bestArea) {
      $bestArea = $area
      $bestOffset = $offset
      $bestLength = $length
    }
  }
  if ($bestLength -le 0) { throw "No image found in $Path" }

  $stream = [System.IO.MemoryStream]::new($bytes, $bestOffset, $bestLength)
  $image = [System.Drawing.Image]::FromStream($stream)
  return @{ Image = $image; Stream = $stream }
}

function New-CleanGraphics([System.Drawing.Bitmap]$Bitmap) {
  $graphics = [System.Drawing.Graphics]::FromImage($Bitmap)
  $graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $graphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $graphics.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  $graphics.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality
  return $graphics
}

$source = Get-LargestIconImage $SourceIcon
$sidebar = $null
$header = $null
$sidebarGraphics = $null
$headerGraphics = $null
$gradient = $null
$edgePen = $null
try {
  $sidebar = [System.Drawing.Bitmap]::new(164, 314)
  $sidebarGraphics = New-CleanGraphics $sidebar
  $gradient = [System.Drawing.Drawing2D.LinearGradientBrush]::new(
    [System.Drawing.Rectangle]::new(0, 0, 164, 314),
    [System.Drawing.Color]::FromArgb(15, 20, 37),
    [System.Drawing.Color]::FromArgb(28, 31, 55),
    90.0
  )
  $sidebarGraphics.FillRectangle($gradient, 0, 0, 164, 314)
  $sidebarGraphics.DrawImage($source.Image, 45, 52, 74, 74)
  $edgePen = [System.Drawing.Pen]::new([System.Drawing.Color]::FromArgb(42, 55, 76), 1)
  $sidebarGraphics.DrawLine($edgePen, 163, 0, 163, 314)
  $sidebar.Save($SidebarPath, [System.Drawing.Imaging.ImageFormat]::Bmp)

  $header = [System.Drawing.Bitmap]::new(150, 57)
  $headerGraphics = New-CleanGraphics $header
  $headerGraphics.Clear([System.Drawing.Color]::White)
  $headerGraphics.DrawImage($source.Image, 112, 12, 32, 32)
  $header.Save($HeaderPath, [System.Drawing.Imaging.ImageFormat]::Bmp)
} finally {
  if ($edgePen) { $edgePen.Dispose() }
  if ($gradient) { $gradient.Dispose() }
  if ($sidebarGraphics) { $sidebarGraphics.Dispose() }
  if ($headerGraphics) { $headerGraphics.Dispose() }
  if ($sidebar) { $sidebar.Dispose() }
  if ($header) { $header.Dispose() }
  $source.Image.Dispose()
  $source.Stream.Dispose()
}

Write-Output "[render-installer-assets] Used the largest source image from $SourceIcon"
