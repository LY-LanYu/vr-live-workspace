[CmdletBinding()]
param([string]$SkinRoot)

$ErrorActionPreference = 'Stop'
$deployment = Join-Path $env:LOCALAPPDATA 'VRChatPersonalStreaming'
$destination = Join-Path $deployment 'Open-Live-Workspace'
$dashboardName = -join (0x76F4, 0x64AD, 0x4E2D, 0x63A7, 0x53F0 | ForEach-Object { [char]$_ })
$legacyName = 'OBS-' + (-join (0x89C2, 0x4F17, 0x5F39, 0x5E55 | ForEach-Object { [char]$_ })) + '.html'
$utf8 = [Text.UTF8Encoding]::new($false)

if (-not $SkinRoot) {
    $skinBase = Join-Path $deployment 'skins'
    if (Test-Path -LiteralPath $skinBase -PathType Container) {
        $candidates = @(Get-ChildItem -LiteralPath $skinBase -Directory | Where-Object {
            Test-Path -LiteralPath (Join-Path $_.FullName "chat\$legacyName") -PathType Leaf
        })
        if ($candidates.Count -eq 1) { $SkinRoot = $candidates[0].FullName }
    }
}

if ($SkinRoot) {
    $SkinRoot = (Resolve-Path -LiteralPath $SkinRoot).ProviderPath
    $legacy = Join-Path $SkinRoot "chat\$legacyName"
    if (-not (Test-Path -LiteralPath (Split-Path -Parent $legacy))) {
        New-Item -ItemType Directory -Path (Split-Path -Parent $legacy) -Force | Out-Null
    }
    $backup = $legacy + '.before-open-workspace'
    if ((Test-Path -LiteralPath $legacy) -and -not (Test-Path -LiteralPath $backup)) {
        Copy-Item -LiteralPath $legacy -Destination $backup
    }
    $temporary = $legacy + '.new'
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'legacy-chat.html') -Destination $temporary -Force
    Move-Item -LiteralPath $temporary -Destination $legacy -Force
}

New-Item -ItemType Directory -Path $destination -Force | Out-Null
New-Item -ItemType Directory -Path (Join-Path $destination $dashboardName) -Force | Out-Null
foreach ($file in 'Start-VRChatStreaming.ps1', 'Start-OpenWorkspace.cmd', 'Install-Catbus.ps1') {
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot $file) -Destination $destination -Force
}
$dashboard = Join-Path $PSScriptRoot $dashboardName
Get-ChildItem -LiteralPath $dashboard -File | Copy-Item -Destination (Join-Path $destination $dashboardName) -Force
if ($SkinRoot) {
    [IO.File]::WriteAllText((Join-Path $destination 'skin-root.local.txt'), $SkinRoot, $utf8)
}
$rooms = Join-Path $deployment 'rooms.local.json'
if (-not (Test-Path -LiteralPath $rooms)) {
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'rooms.example.json') -Destination $rooms
}

$desktopPlus = Join-Path $deployment 'DesktopPlus\DesktopPlus\config.ini'
if (Test-Path -LiteralPath $desktopPlus -PathType Leaf) {
    $config = [IO.File]::ReadAllText($desktopPlus)
    $updated = [regex]::Replace($config, '(?m)^(BrowserURL(?:UserLast)?=)file:[^\r\n]*/chat/OBS-[^\r\n]*#vr(?=\r?$)',
        '${1}http://127.0.0.1:7332/chat/vr')
    if ($updated -ne $config) {
        if (Get-Process -Name DesktopPlus -ErrorAction SilentlyContinue) {
            Write-Warning 'Desktop+ is running. Close it and rerun the installer to update the saved palm URL.'
        } else {
            $plusBackup = $desktopPlus + '.before-open-workspace'
            if (-not (Test-Path -LiteralPath $plusBackup)) { Copy-Item -LiteralPath $desktopPlus -Destination $plusBackup }
            $plusTemporary = $desktopPlus + '.new'
            [IO.File]::WriteAllText($plusTemporary, $updated, $utf8)
            Move-Item -LiteralPath $plusTemporary -Destination $desktopPlus -Force
        }
    }
}
Write-Host "Dashboard launcher: $(Join-Path $destination 'Start-OpenWorkspace.cmd')"
Write-Host "Room configuration: $rooms"
Write-Host 'Dashboard http://127.0.0.1:7332/   VR chat http://127.0.0.1:7332/chat/vr'
