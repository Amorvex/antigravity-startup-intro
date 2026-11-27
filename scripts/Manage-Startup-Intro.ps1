param(
    [ValidateSet('Install', 'Restore')]
    [string]$Action = 'Install',
    [string]$AppDirectory = (Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'Programs\antigravity'),
    [string]$BackupDirectory = (Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'AntigravityStartupIntro\Backups')
)

$ErrorActionPreference = 'Stop'
$app = (Resolve-Path -LiteralPath $AppDirectory).Path
$exe = Join-Path $app 'Antigravity.exe'
$asar = Join-Path $app 'resources\app.asar'

function Get-Sha256([string]$Path) {
    $stream = [IO.File]::OpenRead($Path)
    $sha = [Security.Cryptography.SHA256]::Create()
    try { [BitConverter]::ToString($sha.ComputeHash($stream)).Replace('-', '').ToLowerInvariant() }
    finally { $sha.Dispose(); $stream.Dispose() }
}

function Assert-AppClosed {
    $running = Get-Process -Name Antigravity -ErrorAction SilentlyContinue |
        Where-Object { !$_.Path -or $_.Path -eq $exe } |
        Select-Object -First 1
    if ($running) { throw 'Close Antigravity before changing its startup intro.' }
}

Assert-AppClosed
$current = Get-Sha256 $asar
$id = [Guid]::NewGuid().ToString('N')
$stage = "$asar.startup-$id.stage"
$undo = "$asar.startup-$id.undo"
try {
    if ($Action -eq 'Restore') {
        if (!(Test-Path -LiteralPath $BackupDirectory -PathType Container)) {
            throw 'This project has no backup for the installed archive.'
        }
        $matchesForArchive = @(Get-ChildItem -LiteralPath $BackupDirectory -File -Filter "$current-*.asar" |
            Where-Object { $_.Name -match "^$current-[0-9a-f]{64}\.asar$" })
        if ($matchesForArchive.Count -ne 1) { throw 'This project has no unique backup for the installed archive.' }
        $backup = $matchesForArchive[0]
        $intended = $backup.BaseName.Split('-')[1]
        [IO.File]::Copy($backup.FullName, $stage)
        $message = 'Original Antigravity startup restored.'
    } else {
        $node = (Get-Command node.exe -ErrorAction Stop).Source
        $builder = Join-Path $PSScriptRoot 'build-patch.cjs'
        $report = & $node $builder $asar $exe $stage
        if ($LASTEXITCODE -ne 0) { throw 'The startup intro could not be prepared.' }
        $result = $report | ConvertFrom-Json
        if ($result.state -eq 'AlreadyInstalled') {
            Write-Output 'Startup intro is already installed.'
            return
        }
        if ($result.originalSha256 -ne $current) { throw 'The application changed during preparation.' }
        $intended = $result.patchedSha256
        [void][IO.Directory]::CreateDirectory($BackupDirectory)
        $backup = Join-Path $BackupDirectory "$intended-$current.asar"
        if (!(Test-Path -LiteralPath $backup -PathType Leaf)) { [IO.File]::Copy($asar, $backup) }
        if ((Get-Sha256 $backup) -ne $current) { throw 'The backup did not pass verification.' }
        $message = "Startup intro installed for Antigravity $($result.version)."
    }

    if ((Get-Sha256 $stage) -ne $intended) { throw 'The staged archive did not pass verification.' }
    Assert-AppClosed
    if ((Get-Sha256 $asar) -ne $current) { throw 'The application changed before replacement. Try again after the update finishes.' }
    [IO.File]::Replace($stage, $asar, $undo)
    if ((Get-Sha256 $asar) -ne $intended) {
        [IO.File]::Replace($undo, $asar, [NullString]::Value)
        throw 'The new archive failed verification. The previous archive was restored.'
    }
    [IO.File]::Delete($undo)
    Write-Output $message
} finally {
    if (Test-Path -LiteralPath $stage) { [IO.File]::Delete($stage) }
}
