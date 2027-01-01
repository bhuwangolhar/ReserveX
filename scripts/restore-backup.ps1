<#
.SYNOPSIS
  Restores a database backup. By default into a throwaway local database, to prove it works.
.EXAMPLE
  ./scripts/restore-backup.ps1 -File backups\reservex.dump.enc
.EXAMPLE
  ./scripts/restore-backup.ps1 -File backups\reservex.dump.enc -Hosted
#>
param(
  [Parameter(Mandatory)][string]$File,
  # Replaces the hosted database. Everything written after the backup is lost.
  [switch]$Hosted
)

$ErrorActionPreference = 'Stop'
$image = 'postgres:18.7'
$container = 'reservex-restore'
$source = (Resolve-Path $File).Path
$work = Join-Path ([IO.Path]::GetTempPath()) "reservex-restore-$([guid]::NewGuid())"
$started = $false
$askedPassphrase = $false
$timer = [Diagnostics.Stopwatch]::StartNew()

function Assert-LastCommand {
  param([string]$What)
  if ($LASTEXITCODE -ne 0) { throw "$What failed" }
}

New-Item -ItemType Directory -Path $work | Out-Null
try {
  $dump = Join-Path $work 'reservex.dump'
  if ($source.EndsWith('.enc')) {
    if (-not $env:BACKUP_PASSPHRASE) {
      $env:BACKUP_PASSPHRASE = Read-Host 'Backup passphrase'
      $askedPassphrase = $true
    }
    node (Join-Path $PSScriptRoot '../apps/api/src/db/backup-crypto.ts') decrypt $source $dump
    Assert-LastCommand 'Decryption'
  } else {
    Copy-Item $source $dump
  }

  if ($Hosted) {
    $env:TARGET_URL = Read-Host 'Neon direct owner string'
    $answer = Read-Host 'This REPLACES the hosted database. Type RESTORE to continue'
    if ($answer -cne 'RESTORE') { throw 'Cancelled: nothing was changed' }

    # One transaction: if any statement fails, the database stays as it was.
    docker run --rm -e TARGET_URL -v "${work}:/backup" -v "${PSScriptRoot}:/scripts:ro" $image sh -c 'pg_restore --file=/backup/restore.sql /backup/reservex.dump && psql --quiet --set=ON_ERROR_STOP=1 --single-transaction --file=/scripts/restore-prepare.sql --file=/backup/restore.sql --dbname=$TARGET_URL'
    Assert-LastCommand 'Restore'
    Write-Host 'Hosted database restored. Run ./scripts/smoke-deployed.ps1 next.' -ForegroundColor Green
  } else {
    docker run -d --name $container -e POSTGRES_PASSWORD=scratch-only -v "${work}:/backup:ro" $image | Out-Null
    Assert-LastCommand 'Starting the scratch database'
    $started = $true

    # Over TCP, so the temporary server used while the image initialises does not count.
    $ready = $false
    foreach ($attempt in 1..60) {
      docker exec $container pg_isready -h 127.0.0.1 -U postgres | Out-Null
      if ($LASTEXITCODE -eq 0) { $ready = $true; break }
      Start-Sleep -Seconds 1
    }
    if (-not $ready) { throw 'The scratch database did not start' }

    docker exec $container pg_restore --exit-on-error --no-owner --no-privileges -U postgres -d postgres /backup/reservex.dump
    Assert-LastCommand 'Restore'

    $counts = 'select (select count(*) from _prisma_migrations) as migrations, (select count(*) from users) as users, (select count(*) from events) as events, (select count(*) from shows) as shows, (select count(*) from bookings) as bookings, (select count(*) from tickets) as tickets'
    docker exec $container psql -U postgres -d postgres -c $counts
    Assert-LastCommand 'Counting rows'
    Write-Host 'The backup restores into an empty database.' -ForegroundColor Green
  }
  Write-Host "Took $([int]$timer.Elapsed.TotalSeconds) s"
} finally {
  if ($started) { docker rm -f -v $container | Out-Null }
  Remove-Item -Recurse -Force $work
  Remove-Item Env:TARGET_URL -ErrorAction SilentlyContinue
  if ($askedPassphrase) { Remove-Item Env:BACKUP_PASSPHRASE }
}
