param(
  [Parameter(Mandatory = $true)][string]$SourceIcon,
  [Parameter(Mandatory = $true)][string]$SidebarPath,
  [Parameter(Mandatory = $true)][string]$HeaderPath,
  [string]$IconOutPath,
  [string]$PreviewPngPath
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
  $bitmap = [System.Drawing.Bitmap]::new($image.Width, $image.Height, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $g = [System.Drawing.Graphics]::FromImage($bitmap)
  try {
    $g.DrawImage($image, 0, 0, $image.Width, $image.Height)
  } finally {
    $g.Dispose()
    $image.Dispose()
    $stream.Dispose()
  }
  return $bitmap
}

function Get-OpaqueBoundingBox([System.Drawing.Bitmap]$Bitmap, [int]$AlphaThreshold = 12) {
  $width = $Bitmap.Width
  $height = $Bitmap.Height
  $rect = [System.Drawing.Rectangle]::new(0, 0, $width, $height)
  $data = $Bitmap.LockBits($rect, [System.Drawing.Imaging.ImageLockMode]::ReadOnly, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  try {
    $stride = $data.Stride
    $byteCount = [Math]::Abs($stride) * $height
    $pixels = New-Object byte[] $byteCount
    [System.Runtime.InteropServices.Marshal]::Copy($data.Scan0, $pixels, 0, $byteCount)

    $minX = $width
    $minY = $height
    $maxX = -1
    $maxY = -1

    for ($y = 0; $y -lt $height; $y++) {
      $rowOffset = $y * $stride
      for ($x = 0; $x -lt $width; $x++) {
        $alpha = $pixels[$rowOffset + ($x * 4) + 3]
        if ($alpha -gt $AlphaThreshold) {
          if ($x -lt $minX) { $minX = $x }
          if ($x -gt $maxX) { $maxX = $x }
          if ($y -lt $minY) { $minY = $y }
          if ($y -gt $maxY) { $maxY = $y }
        }
      }
    }

    if ($maxX -lt $minX -or $maxY -lt $minY) {
      return [System.Drawing.Rectangle]::new(0, 0, $width, $height)
    }

    return [System.Drawing.Rectangle]::new($minX, $minY, ($maxX - $minX + 1), ($maxY - $minY + 1))
  } finally {
    $Bitmap.UnlockBits($data)
  }
}

function New-CleanGraphics([System.Drawing.Bitmap]$Bitmap) {
  $graphics = [System.Drawing.Graphics]::FromImage($Bitmap)
  $graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $graphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $graphics.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  $graphics.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality
  return $graphics
}

function New-ScaledSquareBitmap([System.Drawing.Bitmap]$CroppedBitmap, [int]$TargetSize, [double]$FillRatio = 0.92) {
  $canvas = [System.Drawing.Bitmap]::new($TargetSize, $TargetSize, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $graphics = New-CleanGraphics $canvas
  $attrs = [System.Drawing.Imaging.ImageAttributes]::new()
  try {
    $graphics.Clear([System.Drawing.Color]::Transparent)
    $attrs.SetWrapMode([System.Drawing.Drawing2D.WrapMode]::TileFlipXY)

    $maxSide = [Math]::Max($CroppedBitmap.Width, $CroppedBitmap.Height)
    $scale = ($TargetSize * $FillRatio) / $maxSide
    $drawW = [float]($CroppedBitmap.Width * $scale)
    $drawH = [float]($CroppedBitmap.Height * $scale)
    $drawX = [float](($TargetSize - $drawW) / 2.0)
    $drawY = [float](($TargetSize - $drawH) / 2.0)

    $destPoints = [System.Drawing.PointF[]]@(
      [System.Drawing.PointF]::new($drawX, $drawY),
      [System.Drawing.PointF]::new($drawX + $drawW, $drawY),
      [System.Drawing.PointF]::new($drawX, $drawY + $drawH)
    )
    $srcRect = [System.Drawing.RectangleF]::new(0, 0, [float]$CroppedBitmap.Width, [float]$CroppedBitmap.Height)
    $graphics.DrawImage($CroppedBitmap, $destPoints, $srcRect, [System.Drawing.GraphicsUnit]::Pixel, $attrs)
  } finally {
    $attrs.Dispose()
    $graphics.Dispose()
  }
  return $canvas
}

function Convert-BitmapToPngBytes([System.Drawing.Bitmap]$Bitmap) {
  $ms = [System.IO.MemoryStream]::new()
  try {
    $Bitmap.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
    return ,$ms.ToArray()
  } finally {
    $ms.Dispose()
  }
}

function Write-MultiSizeIco([string]$OutPath, [array]$Entries) {
  $outDir = Split-Path -Parent $OutPath
  if ($outDir -and -not (Test-Path $outDir)) {
    New-Item -ItemType Directory -Path $outDir -Force | Out-Null
  }

  $ms = [System.IO.MemoryStream]::new()
  $writer = [System.IO.BinaryWriter]::new($ms)
  try {
    # ICONDIR header
    $writer.Write([UInt16]0)
    $writer.Write([UInt16]1)
    $writer.Write([UInt16]$Entries.Count)

    $offset = [UInt32](6 + ($Entries.Count * 16))
    foreach ($entry in $Entries) {
      [byte[]]$pngBytes = $entry.Bytes
      $dimByte = if ($entry.Size -ge 256) { [byte]0 } else { [byte]$entry.Size }
      $writer.Write($dimByte)            # width
      $writer.Write($dimByte)            # height
      $writer.Write([byte]0)             # color count
      $writer.Write([byte]0)             # reserved
      $writer.Write([UInt16]1)           # planes
      $writer.Write([UInt16]32)          # bitCount
      $writer.Write([UInt32]$pngBytes.Length)
      $writer.Write($offset)
      $offset += [UInt32]$pngBytes.Length
    }

    foreach ($entry in $Entries) {
      [byte[]]$pngBytes = $entry.Bytes
      $writer.Write($pngBytes)
    }

    $writer.Flush()
    [System.IO.File]::WriteAllBytes($OutPath, $ms.ToArray())
  } finally {
    $writer.Dispose()
    $ms.Dispose()
  }
}

$sourceBitmap = Get-LargestIconImage $SourceIcon
$croppedBitmap = $null
$sidebarIcon = $null
$headerIcon = $null
$sidebar = $null
$header = $null
$sidebarGraphics = $null
$headerGraphics = $null
$gradient = $null
$edgePen = $null
try {
  $bounds = Get-OpaqueBoundingBox -Bitmap $sourceBitmap -AlphaThreshold 12
  $croppedBitmap = $sourceBitmap.Clone($bounds, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)

  Write-Output ("[render-installer-assets] Source={0}x{1}, Crop=({2},{3}) {4}x{5}" -f `
    $sourceBitmap.Width, $sourceBitmap.Height, $bounds.X, $bounds.Y, $bounds.Width, $bounds.Height)

  if ($IconOutPath -or $PreviewPngPath) {
    $sizes = @(16, 24, 32, 48, 64, 128, 256)
    $icoEntries = @()
    $preview256Bytes = $null

    foreach ($sz in $sizes) {
      if (-not $IconOutPath -and $sz -ne 256) { continue }
      $scaled = New-ScaledSquareBitmap -CroppedBitmap $croppedBitmap -TargetSize $sz -FillRatio 0.92
      try {
        $pngBytes = Convert-BitmapToPngBytes -Bitmap $scaled
      } finally {
        $scaled.Dispose()
      }
      if ($IconOutPath) {
        $icoEntries += @{ Size = $sz; Bytes = $pngBytes }
      }
      if ($sz -eq 256) {
        $preview256Bytes = $pngBytes
      }
    }

    if ($IconOutPath) {
      Write-MultiSizeIco -OutPath $IconOutPath -Entries $icoEntries
      Write-Output "[render-installer-assets] Wrote multi-size ICO ($($sizes -join ',')) to $IconOutPath"
    }

    if ($PreviewPngPath -and $preview256Bytes) {
      $previewDir = Split-Path -Parent $PreviewPngPath
      if ($previewDir -and -not (Test-Path $previewDir)) {
        New-Item -ItemType Directory -Path $previewDir -Force | Out-Null
      }
      [System.IO.File]::WriteAllBytes($PreviewPngPath, $preview256Bytes)
      Write-Output "[render-installer-assets] Wrote 256x256 preview PNG to $PreviewPngPath"
    }
  }

  $sidebarIcon = New-ScaledSquareBitmap -CroppedBitmap $croppedBitmap -TargetSize 74 -FillRatio 0.92
  $sidebar = [System.Drawing.Bitmap]::new(164, 314)
  $sidebarGraphics = New-CleanGraphics $sidebar
  $gradient = [System.Drawing.Drawing2D.LinearGradientBrush]::new(
    [System.Drawing.Rectangle]::new(0, 0, 164, 314),
    [System.Drawing.Color]::FromArgb(15, 20, 37),
    [System.Drawing.Color]::FromArgb(28, 31, 55),
    90.0
  )
  $sidebarGraphics.FillRectangle($gradient, 0, 0, 164, 314)
  $sidebarGraphics.DrawImage($sidebarIcon, 45, 52, 74, 74)
  $edgePen = [System.Drawing.Pen]::new([System.Drawing.Color]::FromArgb(42, 55, 76), 1)
  $sidebarGraphics.DrawLine($edgePen, 163, 0, 163, 314)
  $sidebar.Save($SidebarPath, [System.Drawing.Imaging.ImageFormat]::Bmp)

  $headerIcon = New-ScaledSquareBitmap -CroppedBitmap $croppedBitmap -TargetSize 32 -FillRatio 0.92
  $header = [System.Drawing.Bitmap]::new(150, 57)
  $headerGraphics = New-CleanGraphics $header
  $headerGraphics.Clear([System.Drawing.Color]::White)
  $headerGraphics.DrawImage($headerIcon, 112, 12, 32, 32)
  $header.Save($HeaderPath, [System.Drawing.Imaging.ImageFormat]::Bmp)
} finally {
  if ($edgePen) { $edgePen.Dispose() }
  if ($gradient) { $gradient.Dispose() }
  if ($sidebarGraphics) { $sidebarGraphics.Dispose() }
  if ($headerGraphics) { $headerGraphics.Dispose() }
  if ($sidebar) { $sidebar.Dispose() }
  if ($header) { $header.Dispose() }
  if ($sidebarIcon) { $sidebarIcon.Dispose() }
  if ($headerIcon) { $headerIcon.Dispose() }
  if ($croppedBitmap) { $croppedBitmap.Dispose() }
  if ($sourceBitmap) { $sourceBitmap.Dispose() }
}

Write-Output "[render-installer-assets] Used the largest source image from $SourceIcon"
