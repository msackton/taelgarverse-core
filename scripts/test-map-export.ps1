<#
.SYNOPSIS
Export a small map sample, optionally serving it in the local map viewer.
.EXAMPLE
.\scripts\test-map-export.ps1 -TopLeft 181.157 -BottomRight 191.167 -IncludeLayer '/points-of-interest/locations','/points-of-interest/roads' -Preview
.EXAMPLE
.\scripts\test-map-export.ps1 -TopLeft 15.14.26/13 -Plan
.EXAMPLE
.\scripts\test-map-export.ps1 -Rect '5000,7000,1200,900' -Preview
.EXAMPLE
.\scripts\test-map-export.ps1 -OnlyLayer '/points-of-interest/roads' -FullCanvas -Output .cache/map-baseline/roads-tracing
.DESCRIPTION
Square endpoints accept global RRR.CCC and atlas RR.CC.rc addresses.
Append /rc using digits 0-3 for 6-mile cells. Use the same cell size at both corners.
Omitting BottomRight exports the single square at TopLeft. Without crop options, exports 181.157.
Rect takes a quoted x,y,width,height rectangle in native Photoshop pixels. Layer defaults come from the recipe.
Output is a file prefix: -Output maps/region writes maps/region.png and maps/region.map.json.
OnlyLayer exports one drawable layer on transparency, ignoring recipe choices.
FullCanvas retains the complete Photoshop canvas.
Source chooses a different Photoshop document. RegionalTemplate implies full canvas,
preserves its world footprint, and writes .map-detail.json instead of .map.json.
#>
[CmdletBinding()]
param(
    [string]$TopLeft,
    [string]$BottomRight,
    [string]$Rect,
    [string]$Output,
    [string]$Source,
    [string]$RegionalTemplate,
    [string[]]$IncludeLayer = @(),
    [string[]]$ExcludeLayer = @(),
    [string]$OnlyLayer,
    [switch]$FullCanvas,
    [switch]$Plan,
    [switch]$Preview,
    [ValidateRange(1024, 65535)]
    [int]$Port = 8881
)

$ErrorActionPreference = 'Stop'
if ($Plan -and $Preview) { throw 'Use -Plan to inspect options or -Preview to export and view them.' }
$hasSquare = $PSBoundParameters.ContainsKey('TopLeft') -or $PSBoundParameters.ContainsKey('BottomRight')
$hasRect = $PSBoundParameters.ContainsKey('Rect')
if (($FullCanvas -or $RegionalTemplate) -and ($hasSquare -or $hasRect)) {
    throw 'Omit crop options with -FullCanvas or -RegionalTemplate.'
}
if ($hasSquare -and $hasRect) { throw 'Choose either -Rect or square endpoints.' }
if ($hasSquare -and [string]::IsNullOrWhiteSpace($TopLeft)) { throw 'Enter the first square with -TopLeft.' }
if ($hasRect -and [string]::IsNullOrWhiteSpace($Rect)) { throw 'Rect requires x,y,width,height in native Photoshop pixels.' }
if ($PSBoundParameters.ContainsKey('OnlyLayer') -and [string]::IsNullOrWhiteSpace($OnlyLayer)) { throw 'OnlyLayer requires a full /group/layer path.' }
if ($OnlyLayer -and ($IncludeLayer.Count -or $ExcludeLayer.Count)) { throw 'OnlyLayer cannot be combined with IncludeLayer or ExcludeLayer.' }
if ($RegionalTemplate -and $Preview) { throw 'Regional artwork is previewed over its world map in the map editor; omit -Preview.' }
$mapRepoRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$mapPython = Join-Path $mapRepoRoot '.venv-map-lab/Scripts/python.exe'
if (-not (Test-Path -LiteralPath $mapPython)) {
    throw 'Set up the Python 3.11 environment using docs/map-baseline-progress.md first.'
}
$exportArgs = @(
    (Join-Path $mapRepoRoot 'scripts/map-export/export_core.py'),
    '--recipe', (Join-Path $mapRepoRoot 'scripts/map-export/taelgar-core.recipe.json')
)
if ($hasRect) {
    $exportArgs += @('--rect', $Rect)
} elseif (-not ($FullCanvas -or $RegionalTemplate)) {
    if (-not $hasSquare) { $TopLeft = '181.157' }
    $exportArgs += @('--top-left', $TopLeft)
    if ($PSBoundParameters.ContainsKey('BottomRight')) { $exportArgs += @('--bottom-right', $BottomRight) }
}
if ($RegionalTemplate) { $exportArgs += @('--regional-template', [IO.Path]::GetFullPath($RegionalTemplate)) }
if ($OnlyLayer) { $exportArgs += @('--only-layer', $OnlyLayer) }
foreach ($layer in $IncludeLayer) { $exportArgs += @('--include-layer', $layer) }
foreach ($layer in $ExcludeLayer) { $exportArgs += @('--exclude-layer', $layer) }
if ($Plan) {
    & $mapPython @exportArgs --plan
    if ($LASTEXITCODE -ne 0) { throw 'Export options were rejected; see the error above.' }
    return
}
if ($Preview) {
    $mapNode = (Get-Command node -CommandType Application -ErrorAction Stop | Select-Object -First 1).Source
    # Check before doing an expensive export. Never stop an existing preview.
    $portProbe = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback, $Port)
    try { $portProbe.Start() }
    catch { throw "Preview port $Port is busy. Choose another with -Port, or stop its existing server." }
    finally { $portProbe.Stop() }
}
$trialName = 'trial-' + (Get-Date -Format 'yyyyMMdd-HHmmss') + '-' + [guid]::NewGuid().ToString('N').Substring(0, 6)
$mapOutput = if ($Output) { [IO.Path]::GetFullPath($Output) } else { Join-Path $mapRepoRoot ('.cache/map-baseline/' + $trialName) }
$mapSource = if ($Source) { [IO.Path]::GetFullPath($Source) } else { Join-Path $mapRepoRoot 'experiments/map-lab/aveil/source/taelgar-basemap.psb' }
$exportArgs += @('--source', $mapSource, '--output', $mapOutput)
& $mapPython @exportArgs
if ($LASTEXITCODE -ne 0) { throw 'Map export failed; see the error above.' }
if ($Preview) {
    Write-Host "Open http://127.0.0.1:$Port/ after the server starts. Ctrl+C stops this preview."
    & $mapNode (Join-Path $mapRepoRoot 'scripts/preview-map-baseline.mjs') --export $mapOutput --port $Port --no-tiles
    if ($LASTEXITCODE -ne 0) { throw "Preview stopped with an error. The exported files still use the prefix $mapOutput" }
}
