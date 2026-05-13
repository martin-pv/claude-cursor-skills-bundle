#!/usr/bin/env pwsh
#Requires -Version 5.1
param(
    [switch]$DryRun,
    [switch]$Cursor
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
$ClaudeSkills = Join-Path $env:USERPROFILE '.claude\skills'
$CursorSkills = Join-Path $env:USERPROFILE '.cursor\skills-cursor'
$SrcCursor = Join-Path $Root 'skills\cursor-agents'
$SrcClaude = Join-Path $Root 'skills\claude'

function Assert-Dir {
    param([string]$Path)

    if (-not (Test-Path -LiteralPath $Path -PathType Container)) {
        throw "Missing source folder: $Path"
    }
}

function Merge-CopyDirectory {
    param(
        [string]$Label,
        [string]$Source,
        [string]$Destination,
        [switch]$Dry
    )

    if (-not (Test-Path -LiteralPath $Destination -PathType Container)) {
        Write-Host ("Creating '{0}'" -f $Destination)
        if (-not $Dry) {
            New-Item -ItemType Directory -Path $Destination -Force | Out-Null
        }
    }

    $prefix = ''
    if ($Dry) {
        $prefix = '[dry-run] '
    }

    Write-Host ("{0}{1}: '{2}' -> '{3}'" -f $prefix, $Label, $Source, $Destination)

    foreach ($Child in @(Get-ChildItem -LiteralPath $Source -Force)) {
        $TargetPath = Join-Path $Destination $Child.Name

        if ($Dry) {
            $itemType = 'ITEM'
            if ($Child.PSIsContainer) {
                $itemType = 'DIR '
            }

            Write-Host ('  [{0}] {1} -> {2}' -f $itemType, $Child.FullName, $TargetPath)
            continue
        }

        Copy-Item -LiteralPath $Child.FullName -Destination $Destination -Recurse -Force
    }
}

Assert-Dir -Path $SrcCursor
Assert-Dir -Path $SrcClaude

Merge-CopyDirectory -Label 'cursor-agents' -Source $SrcCursor -Destination $ClaudeSkills -Dry:$DryRun
Merge-CopyDirectory -Label 'claude'       -Source $SrcClaude  -Destination $ClaudeSkills -Dry:$DryRun

if ($Cursor) {
    Write-Host ('Optional Cursor IDE path: ' + $CursorSkills)
    Merge-CopyDirectory -Label 'cursor-agents (Cursor IDE)' -Source $SrcCursor -Destination $CursorSkills -Dry:$DryRun
    Merge-CopyDirectory -Label 'claude (Cursor IDE)'       -Source $SrcClaude  -Destination $CursorSkills -Dry:$DryRun
}

if ($DryRun) {
    Write-Host '[dry-run] Installation preview completed.'
}
else {
    Write-Host 'Installation steps completed.'
}
