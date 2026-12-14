[CmdletBinding(SupportsShouldProcess)]
param(
    [switch]$ObsOnly,
    [switch]$Dashboard,
    [switch]$StartWorkspace,
    [ValidateSet('all', 'obs', 'bilibili', 'xiaohongshu', 'douyin', 'editor', 'hostchat', 'desktopplus')]
    [string]$Application = 'all'
)

$ErrorActionPreference = 'Stop'
$obsExecutable = Join-Path $env:LOCALAPPDATA 'VRChatPersonalStreaming\OBS\bin\64bit\obs64.exe'
$shortcutDirectory = Join-Path ([Environment]::GetFolderPath('Desktop')) '直播准备'
if (-not $env:LIVE_WORKSPACE_SKINS) {
    $skinRootFile = Join-Path $PSScriptRoot 'skin-root.local.txt'
    if (Test-Path -LiteralPath $skinRootFile -PathType Leaf) {
        $env:LIVE_WORKSPACE_SKINS = (Get-Content -LiteralPath $skinRootFile -Raw -Encoding UTF8).Trim()
    } else {
        $env:LIVE_WORKSPACE_SKINS = Join-Path $env:LOCALAPPDATA 'VRChatPersonalStreaming\skins\default'
    }
}

function Open-WorkspaceWindow([string]$Url) {
    $edge = (Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\msedge.exe' -ErrorAction SilentlyContinue).'(default)'
    if ($edge -and (Test-Path -LiteralPath $edge -PathType Leaf)) {
        Start-Process -FilePath $edge -ArgumentList ('--app="' + $Url + '"')
    } else {
        Start-Process $Url
    }
}

if ($Dashboard -or $StartWorkspace) {
    $url = 'http://127.0.0.1:7332'
    $operation = if ($StartWorkspace) { '启动直播工作台' } else { '打开直播中控台' }
    if (-not $PSCmdlet.ShouldProcess($url, $operation)) { return }
    try {
        $server = Join-Path $PSScriptRoot '直播中控台\server.mjs'
        if (-not (Test-Path -LiteralPath $server -PathType Leaf)) { throw "找不到中控台：$server" }
        $status = $null
        for ($attempt = 0; $attempt -lt 24; $attempt++) {
            try {
                $response = Invoke-RestMethod -Uri "$url/api/status" -TimeoutSec 1
                if ($response.app -eq 'live-dashboard' -and $response.chatIntegration -eq 1) {
                    $status = $response
                    break
                }
                if ($response.app -eq 'live-dashboard') { break }
            } catch {
                if ($attempt -eq 0) {
                    $node = (Get-Command node.exe -ErrorAction SilentlyContinue).Source
                    if (-not $node) {
                        $node = Join-Path $PSScriptRoot 'memory\.runtime\starter-tools\codegraph\node.exe'
                        if (-not (Test-Path -LiteralPath $node -PathType Leaf)) { throw '找不到 Node.js，无法启动中控台。' }
                    }
                    Start-Process -FilePath $node -ArgumentList ('"' + $server + '"') -WindowStyle Hidden
                }
            }
            Start-Sleep -Milliseconds 250
        }
        if (-not $status) { throw '新版中控台未能启动。请先关闭占用 7332 端口的旧版中控台。' }
        if ($StartWorkspace) { Open-WorkspaceWindow $url } else { Start-Process $url }
        if ($StartWorkspace) {
            $headers = @{ Origin = $url; 'X-Dashboard-Token' = $status.token }
            try {
                $null = Invoke-RestMethod -Uri "$url/api/action" -Method Post -Headers $headers `
                    -ContentType 'application/json' -Body '{"action":"launch","target":"all"}' -TimeoutSec 40
            } catch {
                $detail = $_.ErrorDetails.Message
                if ($detail) {
                    $response = $detail | ConvertFrom-Json -ErrorAction SilentlyContinue
                    if ($response.error) { throw $response.error }
                }
                throw
            }
        }
    } catch {
        if ($StartWorkspace) {
            Add-Type -AssemblyName PresentationFramework
            $null = [System.Windows.MessageBox]::Show($_.Exception.Message, '直播工作台启动失败', 'OK', 'Error')
        }
        throw
    }
    return
}

if ($Application -eq 'hostchat') {
    $chat = 'http://127.0.0.1:7332/chat/host'
    if ($PSCmdlet.ShouldProcess($chat, '打开主播私有弹幕')) {
        Open-WorkspaceWindow $chat
    }
    return
}

if ($Application -eq 'desktopplus') {
    $desktopPlus = Join-Path $env:LOCALAPPDATA 'VRChatPersonalStreaming\DesktopPlus\DesktopPlus\DesktopPlus.exe'
    if (-not (Test-Path -LiteralPath $desktopPlus -PathType Leaf)) { throw "找不到 Desktop+：$desktopPlus" }
    if ($PSCmdlet.ShouldProcess($desktopPlus, '打开 Desktop+')) {
        if (-not (Get-Process -Name vrserver -ErrorAction SilentlyContinue)) { throw '请先启动 SteamVR。' }
        if (-not (Get-Process -Name DesktopPlus -ErrorAction SilentlyContinue)) {
            Start-Process -FilePath $desktopPlus -WorkingDirectory (Split-Path -Parent $desktopPlus)
        }
    }
    return
}

if ($Application -eq 'editor') {
    $editor = Join-Path $env:LIVE_WORKSPACE_SKINS 'overlay.html'
    if (-not (Test-Path -LiteralPath $editor -PathType Leaf)) { throw "找不到皮肤编辑器：$editor" }
    if ($PSCmdlet.ShouldProcess($editor, '打开直播皮肤编辑器')) { Start-Process -FilePath $editor }
    return
}

$needsObs = $ObsOnly -or $Application -in 'all', 'obs'
if ($needsObs -and -not (Test-Path -LiteralPath $obsExecutable -PathType Leaf)) {
    throw "找不到便携 OBS：$obsExecutable"
}

if ($needsObs -and -not (Get-Process -Name obs64 -ErrorAction SilentlyContinue)) {
    if ($PSCmdlet.ShouldProcess($obsExecutable, '启动 OBS')) {
        Start-Process -FilePath $obsExecutable -WorkingDirectory (Split-Path -Parent $obsExecutable) `
            -ArgumentList '--portable'
    }
}

if ($ObsOnly -or $Application -in 'obs', 'all') {
    return
}

$clients = @(
    @{ Id = 'bilibili'; Shortcut = '哔哩哔哩直播姬.lnk'; Process = 'livehime' }
    @{ Id = 'xiaohongshu'; Shortcut = '小红书直播助手.lnk'; Process = 'xhs-live-helper' }
    @{ Id = 'douyin'; Shortcut = '直播伴侣.lnk'; Process = '直播伴侣' }
)

foreach ($client in $clients) {
    if ($Application -ne $client.Id) { continue }
    if (Get-Process -Name $client.Process -ErrorAction SilentlyContinue) {
        continue
    }
    $shortcut = Join-Path $shortcutDirectory $client.Shortcut
    if (-not (Test-Path -LiteralPath $shortcut -PathType Leaf)) {
        Write-Warning "找不到已安装客户端快捷方式：$shortcut"
        continue
    }
    if ($PSCmdlet.ShouldProcess($shortcut, '打开直播工作台应用')) {
        try {
            Start-Process -FilePath $shortcut
        } catch {
            Write-Warning "打开 $($client.Shortcut) 失败：$_"
        }
    }
}
