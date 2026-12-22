param
(
    [Parameter(Mandatory = $true)]
    [ValidatePattern('^\d+\.\d+\.\d+$')]
    [string]$Version,
    [switch]$Publish
)

$ErrorActionPreference = 'Stop'
$projectRoot = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
Push-Location -LiteralPath $projectRoot

try
{
    $manifest = Get-Content -LiteralPath 'manifest.json' -Raw | ConvertFrom-Json
    $package = Get-Content -LiteralPath 'package.json' -Raw | ConvertFrom-Json
    if ($manifest.version -ne $Version -or $package.version -ne $Version)
    {
        throw "版本号不一致: manifest=$($manifest.version), package=$($package.version), 目标=$Version"
    }

    $changes = git status --porcelain
    if ($LASTEXITCODE -ne 0)
    {
        throw '无法读取 Git 工作区状态'
    }
    if ($changes)
    {
        throw '发布前请先提交全部源码修改'
    }

    npm run check
    if ($LASTEXITCODE -ne 0)
    {
        throw '源码检查失败'
    }

    $distDir = Join-Path $projectRoot 'dist'
    New-Item -ItemType Directory -Force -Path $distDir | Out-Null
    $assetName = "Xieg-Downloader-v$Version.zip"
    $assetPath = Join-Path $distDir $assetName
    if (Test-Path -LiteralPath $assetPath)
    {
        Remove-Item -LiteralPath $assetPath -Force
    }

    git archive --format=zip --prefix="Xieg-Downloader-v$Version/" --output=$assetPath HEAD
    if ($LASTEXITCODE -ne 0 -or -not (Test-Path -LiteralPath $assetPath))
    {
        throw '生成发布压缩包失败'
    }

    $hash = (Get-FileHash -LiteralPath $assetPath -Algorithm SHA256).Hash.ToLowerInvariant()
    $checksumPath = "$assetPath.sha256"
    [System.IO.File]::WriteAllText(
        $checksumPath,
        "$hash  $assetName`n",
        [System.Text.UTF8Encoding]::new($false)
    )

    Write-Output "已生成: $assetPath"
    Write-Output "SHA-256: $hash"

    if ($Publish)
    {
        gh release create "v$Version" $assetPath $checksumPath --target main --title "Xieg-Downloader v$Version" --generate-notes
        if ($LASTEXITCODE -ne 0)
        {
            throw '创建 GitHub Release 失败'
        }
    }
}
finally
{
    Pop-Location
}
