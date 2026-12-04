param(
    [string]$SdkRoot = $(if (-not [string]::IsNullOrWhiteSpace($env:ANDROID_SDK_ROOT)) { $env:ANDROID_SDK_ROOT } elseif (-not [string]::IsNullOrWhiteSpace($env:ANDROID_HOME)) { $env:ANDROID_HOME } else { "$env:LOCALAPPDATA\Android\Sdk" }),
    [string]$JavaHome = "$env:USERPROFILE\.jdks\jbr-17.0.14",
    [switch]$KeepBuildDir
)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem

$projectRoot = Split-Path -Parent $PSScriptRoot
$buildTools = Join-Path $SdkRoot 'build-tools\35.0.0'
$androidJar = Join-Path $SdkRoot 'platforms\android-36\android.jar'
$buildRoot = "work\android\build-netdiag-" + (Get-Date -Format 'yyyyMMdd-HHmmss')
$releaseRoot = Join-Path $projectRoot 'release'

foreach ($required in @(
    $androidJar,
    "$JavaHome\bin\javac.exe",
    "$JavaHome\bin\jar.exe",
    "$JavaHome\bin\java.exe",
    "$buildTools\aapt2.exe",
    "$buildTools\lib\d8.jar",
    "$buildTools\zipalign.exe",
    "$buildTools\apksigner.bat"
)) {
    if (!(Test-Path -LiteralPath $required)) {
        throw "缺少 Android 构建工具：$required"
    }
}

function Invoke-BuildTool([string]$Executable, [string[]]$Arguments) {
    & $Executable @Arguments
    if ($LASTEXITCODE -ne 0) {
        throw "构建失败：$Executable，退出码 $LASTEXITCODE"
    }
}

function Remove-NetDiagBuildDir([string]$TargetPath, [string]$AndroidWorkRoot) {
    if ([string]::IsNullOrWhiteSpace($TargetPath) -or [string]::IsNullOrWhiteSpace($AndroidWorkRoot)) { return }
    try {
        $fullRoot = [IO.Path]::GetFullPath($AndroidWorkRoot).TrimEnd('\', '/')
        $fullTarget = [IO.Path]::GetFullPath($TargetPath).TrimEnd('\', '/')
        if (!(Test-Path -LiteralPath $fullTarget -PathType Container)) { return }
        $parent = [IO.Path]::GetDirectoryName($fullTarget)
        if ([string]::IsNullOrEmpty($parent)) { return }
        $parent = $parent.TrimEnd('\', '/')
        if (-not [string]::Equals($parent, $fullRoot, [StringComparison]::OrdinalIgnoreCase)) { return }
        $dirName = [IO.Path]::GetFileName($fullTarget)
        if ($dirName -notmatch '^build-netdiag-\d{8}-\d{6}$') { return }
        Remove-Item -LiteralPath $fullTarget -Recurse -Force
    } catch {
        Write-Warning "清理 NetDiag 临时构建目录失败（$TargetPath）：$($_.Exception.Message)"
    }
}

$previousJavaHome = $env:JAVA_HOME
$env:JAVA_HOME = $JavaHome
Push-Location $projectRoot
try {
    $netdiagRoot = Join-Path $projectRoot 'tools\android-netdiag'
    $manifestPath = Join-Path $netdiagRoot 'AndroidManifest.xml'
    $resDir = Join-Path $netdiagRoot 'res'
    $srcDir = Join-Path $netdiagRoot 'src'
    $productJsonPath = Join-Path $projectRoot 'products\stronghold\product.json'

    foreach ($inputPath in @($manifestPath, $resDir, $srcDir, $productJsonPath)) {
        if (!(Test-Path -LiteralPath $inputPath)) {
            throw "缺少必要工程文件：$inputPath"
        }
    }

    foreach ($directory in @($buildRoot, "$buildRoot\generated", "$buildRoot\classes", "$buildRoot\dex", $releaseRoot)) {
        New-Item -ItemType Directory -Force -Path $directory | Out-Null
    }

    Invoke-BuildTool "$buildTools\aapt2.exe" @('compile', '--dir', $resDir, '-o', "$buildRoot\resources.zip")
    Invoke-BuildTool "$buildTools\aapt2.exe" @(
        'link',
        '-o', "$buildRoot\base.apk",
        '-I', $androidJar,
        '--manifest', $manifestPath,
        '--java', "$buildRoot\generated",
        "$buildRoot\resources.zip"
    )

    $sources = @(
        Get-ChildItem -LiteralPath $srcDir, (Join-Path $projectRoot "$buildRoot\generated") -Filter '*.java' -Recurse |
            Select-Object -ExpandProperty FullName
    )
    if ($sources.Count -eq 0) {
        throw "未找到可编译的 Java 源码：$srcDir"
    }

    $javacArgs = @('-encoding', 'UTF-8', '-source', '8', '-target', '8', '-Xlint:-options', '-classpath', $androidJar, '-d', "$buildRoot\classes") + $sources
    [IO.File]::WriteAllLines(
        (Join-Path $projectRoot "$buildRoot\javac.args"),
        @($javacArgs | ForEach-Object { '"' + $_.Replace('\', '/') + '"' }),
        [Text.UTF8Encoding]::new($false)
    )
    Invoke-BuildTool "$JavaHome\bin\javac.exe" @('-J-Dfile.encoding=UTF-8', "@$buildRoot\javac.args")
    Invoke-BuildTool "$JavaHome\bin\jar.exe" @('cf', "$buildRoot\classes.jar", '-C', "$buildRoot\classes", '.')

    $dexArgs = @('--lib', $androidJar, '--min-api', '26', '--output', "$buildRoot\dex", "$buildRoot\classes.jar")
    [IO.File]::WriteAllLines(
        (Join-Path $projectRoot "$buildRoot\dex.args"),
        @($dexArgs | ForEach-Object { $_.Replace('\', '/') }),
        [Text.UTF8Encoding]::new($false)
    )
    Invoke-BuildTool "$JavaHome\bin\java.exe" @('-Dfile.encoding=UTF-8', '-cp', "$buildTools\lib\d8.jar", 'com.android.tools.r8.D8', "@$buildRoot\dex.args")

    Copy-Item -LiteralPath "$buildRoot\base.apk" -Destination "$buildRoot\unsigned.apk"
    $archive = [IO.Compression.ZipFile]::Open((Join-Path $projectRoot "$buildRoot\unsigned.apk"), [IO.Compression.ZipArchiveMode]::Update)
    try {
        foreach ($dex in Get-ChildItem -LiteralPath "$buildRoot\dex" -Filter '*.dex') {
            [IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive, $dex.FullName, $dex.Name, [IO.Compression.CompressionLevel]::Optimal) | Out-Null
        }
    } finally {
        $archive.Dispose()
    }

    Invoke-BuildTool "$buildTools\zipalign.exe" @('-p', '-f', '4', "$buildRoot\unsigned.apk", "$buildRoot\aligned.apk")

    $productConfig = Get-Content -LiteralPath $productJsonPath -Raw -Encoding UTF8 | ConvertFrom-Json
    $signing = $productConfig.android.signing
    $signingRoot = Join-Path $env:LOCALAPPDATA $signing.dir
    $keyStore = Join-Path $signingRoot $signing.file
    $alias = [string]$signing.alias
    if ($signing.mode -eq 'pkcs12') {
        $secret = Import-Clixml -LiteralPath (Join-Path $signingRoot $signing.clixml)
        $env:PRTS_STORE_PASSWORD = ([Management.Automation.PSCredential]::new($alias, $secret)).GetNetworkCredential().Password
    } else {
        $passwordFile = Join-Path $signingRoot $signing.passwordFile
        if (!(Test-Path -LiteralPath $keyStore) -or !(Test-Path -LiteralPath $passwordFile)) {
            throw "缺少签名文件或密码文件：$keyStore"
        }
        $env:PRTS_STORE_PASSWORD = [IO.File]::ReadAllText($passwordFile)
    }

    $apkName = 'PRTS-NetDiag-Android.apk'
    $apk = Join-Path $releaseRoot $apkName
    Invoke-BuildTool "$buildTools\apksigner.bat" @(
        'sign',
        '--ks', $keyStore,
        '--ks-key-alias', $alias,
        '--ks-pass', 'env:PRTS_STORE_PASSWORD',
        '--key-pass', 'env:PRTS_STORE_PASSWORD',
        '--out', $apk,
        "$buildRoot\aligned.apk"
    )
    Invoke-BuildTool "$buildTools\apksigner.bat" @('verify', '--verbose', $apk)
    Invoke-BuildTool "$buildTools\zipalign.exe" @('-c', '4', $apk)

    $hash = (Get-FileHash -LiteralPath $apk -Algorithm SHA256).Hash.ToLowerInvariant()
    [IO.File]::WriteAllText("$apk.sha256", "$hash  $apkName`n", [Text.UTF8Encoding]::new($false))
    Write-Output "APK：$apk"
    Write-Output "大小：$((Get-Item -LiteralPath $apk).Length) 字节"
    Write-Output "SHA-256：$hash"
} finally {
    $env:PRTS_STORE_PASSWORD = $null
    $env:JAVA_HOME = $previousJavaHome
    if (-not $KeepBuildDir) {
        try {
            $androidWorkRoot = Join-Path $projectRoot 'work\android'
            Remove-NetDiagBuildDir (Join-Path $projectRoot $buildRoot) $androidWorkRoot
            if (Test-Path -LiteralPath $androidWorkRoot -PathType Container) {
                $staleCutoffUtc = (Get-Date).ToUniversalTime().AddHours(-1)
                foreach ($staleDir in @(Get-ChildItem -LiteralPath $androidWorkRoot -Directory -ErrorAction SilentlyContinue)) {
                    if ($staleDir.Name -match '^build-netdiag-\d{8}-\d{6}$' -and $staleDir.LastWriteTimeUtc -lt $staleCutoffUtc) {
                        Remove-NetDiagBuildDir $staleDir.FullName $androidWorkRoot
                    }
                }
            }
        } catch {
            Write-Warning "扫描并清理历史 NetDiag 构建目录失败：$($_.Exception.Message)"
        }
    }
    Pop-Location
}
