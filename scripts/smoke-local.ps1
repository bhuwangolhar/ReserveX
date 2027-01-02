param(
  [string]$ApiUrl = 'http://localhost:3000',
  [string]$WebUrl = 'http://localhost:8080'
)

$ErrorActionPreference = 'Stop'
$script:failures = 0

function Assert-That {
  param([bool]$Condition, [string]$Message)
  if ($Condition) {
    Write-Host "ok    $Message"
  } else {
    Write-Host "FAIL  $Message" -ForegroundColor Red
    $script:failures++
  }
}

function Get-StatusCode {
  param([string]$Url)
  try {
    return [int](Invoke-WebRequest -UseBasicParsing -Uri $Url).StatusCode
  } catch {
    if ($_.Exception.Response) { return [int]$_.Exception.Response.StatusCode }
    return 0
  }
}

function Get-EnvValue {
  param([string]$Name, [string]$Default)
  $envFile = Join-Path $PSScriptRoot '..\.env'
  if (Test-Path $envFile) {
    $line = Select-String -Path $envFile -Pattern "^$Name=(.*)$" | Select-Object -First 1
    if ($line) { return $line.Matches[0].Groups[1].Value.Trim() }
  }
  return $Default
}

foreach ($service in 'postgres', 'redis', 'mailpit', 'api', 'web') {
  $id = docker compose ps -q $service
  $health = if ($id) { docker inspect --format '{{.State.Health.Status}}' $id } else { 'missing' }
  Assert-That ($health -eq 'healthy') "$service container is healthy"
}

$api = Invoke-WebRequest -UseBasicParsing -Uri "$ApiUrl/api/health"
Assert-That ($api.StatusCode -eq 200) 'API /api/health returns 200 directly'
Assert-That ($api.Headers['X-Request-Id'] -match '^[0-9a-f-]{36}$') 'API sets an X-Request-Id'

$proxied = Invoke-WebRequest -UseBasicParsing -Uri "$WebUrl/api/health"
Assert-That ((($proxied.Content | ConvertFrom-Json).status) -eq 'ok') 'web proxies /api/health to the API'

$ready = Invoke-WebRequest -UseBasicParsing -Uri "$WebUrl/api/ready"
Assert-That ((($ready.Content | ConvertFrom-Json).status) -eq 'ready') 'web proxies /api/ready to the API'

Assert-That ((Get-StatusCode "$WebUrl/api/nope") -eq 404) 'unknown API route returns 404 through web'

$page = Invoke-WebRequest -UseBasicParsing -Uri $WebUrl
Assert-That ($page.StatusCode -eq 200 -and $page.Content -match 'ReserveX') 'web serves the HTML page'
Assert-That ($page.Headers['X-Content-Type-Options'] -eq 'nosniff') 'web sets security headers'

$spa = Invoke-WebRequest -UseBasicParsing -Uri "$WebUrl/members"
Assert-That ($spa.StatusCode -eq 200 -and $spa.Content -match 'ReserveX') 'web falls back to index.html for client routes'

foreach ($service in 'api', 'worker', 'web') {
  $uid = (docker compose exec -T $service id -u | Out-String).Trim()
  Assert-That ($uid -ne '0') "$service container runs as non-root (uid $uid)"
}

$pgUser = Get-EnvValue 'POSTGRES_USER' 'reservex'
$pgDb = Get-EnvValue 'POSTGRES_DB' 'reservex'
$pgVersion = (docker compose exec -T postgres psql -U $pgUser -d $pgDb -tAc 'show server_version' | Out-String).Trim()
Assert-That ($pgVersion -like '18.*') "postgres runs version 18 ($pgVersion)"
$pgData = (docker compose exec -T postgres psql -U $pgUser -d $pgDb -tAc 'show data_directory' | Out-String).Trim()
Assert-That ($pgData -eq '/var/lib/postgresql/18/docker') "postgres data directory sits under the mounted volume ($pgData)"

$readyBody = $ready.Content | ConvertFrom-Json
Assert-That ($readyBody.checks.database -eq 'ok') 'readiness includes a passing database check'

$migrations = (docker compose exec -T postgres psql -U $pgUser -d $pgDb -tAc 'select count(*) from _prisma_migrations where finished_at is not null' | Out-String).Trim()
Assert-That ([int]$migrations -ge 1) "migrations are applied ($migrations)"

docker compose exec -T api node dist/seed.js | Out-Null
Assert-That ($LASTEXITCODE -eq 0) 'seed runs inside the api container'
$seed = (docker compose exec -T postgres psql -U $pgUser -d $pgDb -tAc 'select value from app_metadata where key = ''seed.version''' | Out-String).Trim()
Assert-That ($seed -eq '1') "seed row exists ($seed)"
$catalogSql = 'select concat_ws(''/'', (select count(*) from venues where id::text like ''10000000-%''), (select count(*) from events where id::text like ''20000000-%''), (select count(*) from shows where id::text like ''30000000-%''), (select count(*) from show_seats where show_id = ''30000000-0000-4000-8000-000000000001''))'
$catalog = (docker compose exec -T postgres psql -U $pgUser -d $pgDb -tAc $catalogSql | Out-String).Trim()
Assert-That ($catalog -eq '3/10/20/1000') "seed created venues/events/shows/seats of show 1 ($catalog)"

Assert-That ($readyBody.checks.redis -eq 'ok') 'readiness includes a passing Redis check'
$schedules = (docker compose exec -T redis redis-cli zcard reservex:jobs:repeat | Out-String).Trim()
Assert-That ([int]$schedules -ge 3) "job schedules are registered in Redis ($schedules)"

$asset = [regex]::Match($page.Content, '/assets/[^"]+\.js').Value
Assert-That ($asset.Length -gt 0) 'index.html references a built JS bundle'
$js = Invoke-WebRequest -UseBasicParsing -Uri "$WebUrl$asset"
Assert-That ($js.StatusCode -eq 200 -and $js.Headers['Cache-Control'] -match 'immutable') 'hashed assets are cached as immutable'
Assert-That ((Get-StatusCode "$WebUrl/assets/missing.js") -eq 404) 'a missing asset returns 404, not index.html'

$spec = (Invoke-WebRequest -UseBasicParsing -Uri "$WebUrl/api/openapi.json").Content | ConvertFrom-Json
Assert-That ($spec.openapi -eq '3.1.0') 'OpenAPI document is served'
$docs = Invoke-WebRequest -UseBasicParsing -Uri "$WebUrl/api/docs/"
Assert-That ($docs.Content -match 'swagger-ui') 'Swagger UI is served'
$meta = (Invoke-WebRequest -UseBasicParsing -Uri "$WebUrl/api/v1/system/metadata/seed.version").Content | ConvertFrom-Json
Assert-That ($meta.value -eq '1') 'typed example endpoint returns the seeded value'
Assert-That ((Get-StatusCode "$WebUrl/api/v1/system/metadata/nope") -eq 400) 'invalid params are rejected with 400'

$login = @{ email = 'customer@example.com'; password = 'demo-password-123' } | ConvertTo-Json
$session = Invoke-RestMethod -Method Post -Uri "$WebUrl/api/v1/auth/login" -ContentType 'application/json' -Body $login
$me = Invoke-RestMethod -Uri "$WebUrl/api/v1/auth/me" -Headers @{ Authorization = "Bearer $($session.accessToken)" }
Assert-That ($me.role -eq 'customer') 'demo customer can sign in and read /auth/me'
Assert-That ((Get-StatusCode "$WebUrl/api/v1/auth/me") -eq 401) '/auth/me without a token returns 401'

$events = Invoke-RestMethod -Uri "$WebUrl/api/v1/events?limit=3"
Assert-That ($events.items.Count -eq 3 -and $events.nextCursor) 'public event list pages with a cursor'
$detail = Invoke-RestMethod -Uri "$WebUrl/api/v1/events/$($events.items[0].id)"
Assert-That ($detail.shows.Count -ge 1) 'event detail lists its shows'

if ($script:failures -gt 0) {
  Write-Host "$($script:failures) check(s) failed" -ForegroundColor Red
  exit 1
}
Write-Host 'All smoke checks passed' -ForegroundColor Green