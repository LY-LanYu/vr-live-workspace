[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$target = Join-Path $env:LOCALAPPDATA 'VRChatPersonalStreaming\vendor'
$npm = Get-Command npm.cmd -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
$node = Get-Command node.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
if (-not $npm -or -not $node) { throw 'Install Node.js LTS with npm first.' }
& $node.Source -e 'const [a,b,c]=process.versions.node.split(".").map(Number); const ok=a>=26||(a===24&&b>=15)||(a===22&&(b>22||(b===22&&c>=2))); process.exit(ok?0:1);'
if ($LASTEXITCODE -ne 0) { throw 'catbus-cli 0.3.0 requires Node.js 22.22.2+, 24.15.0+, or 26+.' }
New-Item -ItemType Directory -Path $target -Force | Out-Null
& $npm.Source install --prefix $target --engine-strict --no-audit --no-fund --registry https://registry.npmjs.org/ catbus-cli@0.3.0
if ($LASTEXITCODE -ne 0) { throw 'catbus-cli installation failed.' }
$entry = Join-Path $target 'node_modules\catbus-cli\dist\cli\main.js'
& $node.Source $entry version
if ($LASTEXITCODE -ne 0) { throw 'catbus-cli did not start.' }
