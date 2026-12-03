# 青逝痕 Tenkinoko 制作
param(
    [switch]$DryRun,
    [string]$WorkRoot = ''
)

$ErrorActionPreference = 'Stop'

function Normalize-FullPath([string]$PathValue) {
    $full = [IO.Path]::GetFullPath($PathValue)
    $root = [IO.Path]::GetPathRoot($full)
    if ($full.Length -gt $root.Length) {
        return $full.TrimEnd('\', '/')
    }
    return $full
}

if ([string]::IsNullOrWhiteSpace($WorkRoot)) {
    $WorkRoot = Join-Path (Split-Path -Parent $PSScriptRoot) 'work'
}

$resolvedWorkRoot = Normalize-FullPath $WorkRoot
if (-not (Test-Path -LiteralPath $resolvedWorkRoot -PathType Container)) {
    Write-Output "无可清理项：工作目录不存在（$resolvedWorkRoot）。"
    exit 0
}

$protectedPaths = @(
    (Normalize-FullPath (Join-Path $resolvedWorkRoot 'secrets')),
    (Normalize-FullPath (Join-Path $resolvedWorkRoot 'android\ocr-libs')),
    (Normalize-FullPath (Join-Path $resolvedWorkRoot 'android\web-stronghold')),
    (Normalize-FullPath (Join-Path $resolvedWorkRoot 'android\web-telemetry')),
    (Normalize-FullPath (Join-Path $resolvedWorkRoot 'windows-worker\venv')),
    (Normalize-FullPath (Join-Path $resolvedWorkRoot 'windows-worker\runtime')),
    (Normalize-FullPath (Join-Path $resolvedWorkRoot 'windows-telemetry\runtime'))
)

function Test-IsProtectedPath([string]$CandidateFullPath) {
    $candidate = Normalize-FullPath $CandidateFullPath
    foreach ($protected in $protectedPaths) {
        if ([string]::Equals($candidate, $protected, [StringComparison]::OrdinalIgnoreCase)) {
            return $true
        }
        $protectedPrefix = $protected.TrimEnd('\', '/') + '\'
        $candidatePrefix = $candidate.TrimEnd('\', '/') + '\'
        if ($candidate.StartsWith($protectedPrefix, [StringComparison]::OrdinalIgnoreCase)) {
            return $true
        }
        if ($protected.StartsWith($candidatePrefix, [StringComparison]::OrdinalIgnoreCase)) {
            return $true
        }
    }
    return $false
}

function Get-ItemSizeBytes([IO.FileSystemInfo]$Item) {
    if ($Item -is [IO.FileInfo]) {
        return [long]$Item.Length
    }
    $sum = Get-ChildItem -LiteralPath $Item.FullName -File -Recurse -Force -ErrorAction SilentlyContinue |
        Measure-Object -Property Length -Sum
    if ($null -eq $sum -or $null -eq $sum.Sum) {
        return [long]0
    }
    return [long]$sum.Sum
}

function Format-Megabytes([long]$Bytes) {
    return [string]::Format([Globalization.CultureInfo]::InvariantCulture, '{0:F2}', ($Bytes / 1MB))
}

function Get-DisplayRelPath([string]$FullPath) {
    $prefix = $resolvedWorkRoot.TrimEnd('\', '/') + '\'
    if ($FullPath.StartsWith($prefix, [StringComparison]::OrdinalIgnoreCase)) {
        return $FullPath.Substring($prefix.Length)
    }
    return $FullPath
}

$candidates = New-Object System.Collections.Generic.List[IO.FileSystemInfo]
$seen = New-Object 'System.Collections.Generic.HashSet[string]' ([StringComparer]::OrdinalIgnoreCase)

function Add-Candidate([IO.FileSystemInfo]$Item) {
    if ($null -eq $Item) { return }
    if ($Item.Attributes -band [IO.FileAttributes]::ReparsePoint) { return }
    $fullPath = Normalize-FullPath $Item.FullName
    if (Test-IsProtectedPath $fullPath) {
        Write-Warning "跳过受保护路径：$fullPath"
        return
    }
    if ($seen.Add($fullPath)) {
        $candidates.Add($Item)
    }
}

# 1. work\android 下直接子目录中的临时构建目录
$androidDir = Join-Path $resolvedWorkRoot 'android'
if (Test-Path -LiteralPath $androidDir -PathType Container) {
    foreach ($dir in @(Get-ChildItem -LiteralPath $androidDir -Directory -Force -ErrorAction SilentlyContinue)) {
        if ($dir.Name -match '^build-(?:(?:stronghold|telemetry)-)?\d{8}-\d{6}$') {
            Add-Candidate $dir
        }
    }
}

# 2. work\hot-patches 整个目录
$hotPatchesDir = Join-Path $resolvedWorkRoot 'hot-patches'
if (Test-Path -LiteralPath $hotPatchesDir -PathType Container) {
    Add-Candidate (Get-Item -LiteralPath $hotPatchesDir -Force)
}

# 3. work 直接子项中的临时构建/验证目录与日志文件
$workDirPattern = '^(?:nsis-startup-|e2e-|verify-|workshop-|windows-\d+\.\d+\.\d+$|windows-ocr$)'
$workLogPattern = '^verify-.*\.log$'
foreach ($entry in @(Get-ChildItem -LiteralPath $resolvedWorkRoot -Force -ErrorAction SilentlyContinue)) {
    if ($entry -is [IO.DirectoryInfo]) {
        if ($entry.Name -match $workDirPattern) {
            Add-Candidate $entry
        }
    } elseif ($entry -is [IO.FileInfo]) {
        if ($entry.Name -match $workLogPattern) {
            Add-Candidate $entry
        }
    }
}

# 4. work\windows-worker\pyinstaller 与 work\windows-telemetry\pyinstaller 目录
foreach ($pyInstallerRel in @('windows-worker\pyinstaller', 'windows-telemetry\pyinstaller')) {
    $pyInstallerDir = Join-Path $resolvedWorkRoot $pyInstallerRel
    if (Test-Path -LiteralPath $pyInstallerDir -PathType Container) {
        Add-Candidate (Get-Item -LiteralPath $pyInstallerDir -Force)
    }
}

if ($candidates.Count -eq 0) {
    Write-Output "无可清理项：未在 $resolvedWorkRoot 下发现临时构建产物。"
    exit 0
}

[long]$totalBytes = 0
$matchedCount = 0
$cleanedCount = 0
$hadFailure = $false

foreach ($item in $candidates) {
    $fullPath = Normalize-FullPath $item.FullName
    if (Test-IsProtectedPath $fullPath) {
        Write-Warning "受二次防线拦截，跳过路径：$fullPath"
        continue
    }
    $sizeBytes = Get-ItemSizeBytes $item
    $sizeMb = Format-Megabytes $sizeBytes
    $relPath = Get-DisplayRelPath $fullPath
    if ($DryRun) {
        $matchedCount++
        $totalBytes += $sizeBytes
        Write-Output "[DRY-RUN] $relPath ($sizeMb MB)"
    } else {
        try {
            Remove-Item -LiteralPath $fullPath -Recurse -Force -ErrorAction Stop
            $cleanedCount++
            $totalBytes += $sizeBytes
            Write-Output "[CLEANED] $relPath ($sizeMb MB)"
        } catch {
            $hadFailure = $true
            Write-Warning "清理失败（$relPath）：$($_.Exception.Message)"
        }
    }
}

$totalMb = Format-Megabytes $totalBytes
if ($DryRun) {
    Write-Output "[DRY-RUN] 共匹配 $matchedCount 项，预计释放 $totalMb MB。"
} else {
    Write-Output "[CLEANED] 共清理 $cleanedCount 项，总计释放 $totalMb MB。"
}

if ($hadFailure) {
    exit 1
}
exit 0
