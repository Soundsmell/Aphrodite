param([Parameter(Mandatory = $true)][string]$MsiPath)

$ErrorActionPreference = 'Stop'
$msiViewModifyUpdate = 2

if (-not (Test-Path -LiteralPath $MsiPath)) {
  throw "[patch-msi-font] MSI not found: $MsiPath"
}

# WiX's ko-kr localization supplies the standard dialog strings. These values
# are authored directly into electron-builder's template, so localize them here.
$fonts = @{
  'WixUI_Font_Normal' = 'Segoe UI'
  'WixUI_Font_Bigger' = 'Segoe UI'
  'WixUI_Font_Title'  = 'Segoe UI'
}

$sizes = @{
  'WixUI_Font_Normal' = 9
  'WixUI_Font_Bigger' = 12
  'WixUI_Font_Title'  = 10
}

$properties = @{
  'WIXUI_EXITDIALOGOPTIONALCHECKBOXTEXT' = 'Aphrodite 실행'
  'ProductLanguage'                      = '1042'
}

$conditionMessages = @{
  'Installed OR VersionNT >= 601' = 'Windows 7 이상이 필요합니다.'
  'NOT WIX_DOWNGRADE_DETECTED'    = '더 새로운 버전의 "[ProductName]"이(가) 이미 설치되어 있습니다.'
}

# WiX's built-in license RTF is English Lorem ipsum. Use an RTF Unicode escape
# sequence so the RichEdit control renders Korean regardless of MSI codepage.
$licenseRtf = '{\rtf1\ansi\ansicpg1252\deff0\nouicompat\deflang1033{\fonttbl{\f0\fswiss\fprq2\fcharset0 Segoe UI;}}{\*\generator Riched20 10.0.19041}\viewkind4\uc1 \pard\sa200\sl276\slmult1\f0\fs18 Aphrodite \u-18564?\u-14476?\u-16096?\u-15708? \u-15032?\u-20300?\par' + "`n" +
  '\par' + "`n" +
  '\u-14476? \u-15988?\u-11004?\u-11592?\u-14616?\u-14924?\u-19820? \u-21476?\u-17380? \u-14063?\u-14472? \u-16884?\u-18564?\u-14672?\u-14336?\u-14459?\u-19768?\u-19740?. \u-16092?\u-12712?\u-18052? \u-21308?\u-15987?\u-10920?\u-17804? \u-10748?\u-14420? \u-14308?\u-21259?\u-19432?\u-19820? \u-20944?\u-19803?\u-21252? \u-14308?\u-10916?\u-14524? \u-10667?\u-14472?\u-10916? \u-21373?\u-14532?\u-18340? \u-21500?\u-14084?\u-19415?\u-19768?\u-19740?.\par' + "`n" +
  '}'

$installer = $null
$db = $null
$view = $null
$updated = 0

try {
  $installer = New-Object -ComObject WindowsInstaller.Installer
  $db = $installer.OpenDatabase($MsiPath, 1)

  $view = $db.OpenView('SELECT TextStyle, FaceName, Size FROM TextStyle')
  $view.Execute()
  while (($rec = $view.Fetch()) -ne $null) {
    $id = $rec.StringData(1)
    if ($fonts.ContainsKey($id)) {
      $rec.StringData(2) = $fonts[$id]
      $rec.IntegerData(3) = $sizes[$id]
      $view.Modify($msiViewModifyUpdate, $rec)
      $updated += 1
    }
    [void][System.Runtime.InteropServices.Marshal]::ReleaseComObject($rec)
  }
  $view.Close()
  [void][System.Runtime.InteropServices.Marshal]::ReleaseComObject($view)
  $view = $null

  $view = $db.OpenView('SELECT Property, Value FROM Property')
  $view.Execute()
  while (($rec = $view.Fetch()) -ne $null) {
    $id = $rec.StringData(1)
    if ($properties.ContainsKey($id)) {
      $rec.StringData(2) = $properties[$id]
      $view.Modify($msiViewModifyUpdate, $rec)
      $updated += 1
    }
    [void][System.Runtime.InteropServices.Marshal]::ReleaseComObject($rec)
  }
  $view.Close()
  [void][System.Runtime.InteropServices.Marshal]::ReleaseComObject($view)
  $view = $null

  $view = $db.OpenView('SELECT * FROM LaunchCondition')
  $view.Execute()
  while (($rec = $view.Fetch()) -ne $null) {
    $condition = $rec.StringData(1)
    if ($conditionMessages.ContainsKey($condition)) {
      $rec.StringData(2) = $conditionMessages[$condition]
      $view.Modify($msiViewModifyUpdate, $rec)
      $updated += 1
    }
    [void][System.Runtime.InteropServices.Marshal]::ReleaseComObject($rec)
  }
  $view.Close()
  [void][System.Runtime.InteropServices.Marshal]::ReleaseComObject($view)
  $view = $null

  $view = $db.OpenView('SELECT Dialog_, Control, Text FROM Control')
  $view.Execute()
  while (($rec = $view.Fetch()) -ne $null) {
    if ($rec.StringData(2) -eq 'LicenseText') {
      $rec.StringData(3) = $licenseRtf
      $view.Modify($msiViewModifyUpdate, $rec)
      $updated += 1
    }
    [void][System.Runtime.InteropServices.Marshal]::ReleaseComObject($rec)
  }
  $view.Close()
  [void][System.Runtime.InteropServices.Marshal]::ReleaseComObject($view)
  $view = $null

  $db.Commit()
  Write-Output "[patch-msi-font] Updated $updated MSI rows in $MsiPath"
} finally {
  if ($view) { [void][System.Runtime.InteropServices.Marshal]::ReleaseComObject($view) }
  if ($db) { [void][System.Runtime.InteropServices.Marshal]::ReleaseComObject($db) }
  if ($installer) { [void][System.Runtime.InteropServices.Marshal]::ReleaseComObject($installer) }
}
