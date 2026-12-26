param(
  [string]$WebUrl = 'https://reservex.bhuvangolhar.space',
  [string]$ApiUrl = 'https://api.reservex.bhuvangolhar.space',
  [int]$WakeTimeoutSeconds = 150
)

$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
$script:failures = 0

function Assert-That {
  param([bool]$Condition, [string]$Message)
  if ($Condition) { Write-Host "ok    $Message" }
  else { Write-Host "FAIL  $Message" -ForegroundColor Red; $script:failures++ }
}

function Get-Page {
  param([string]$Url)
  try { return Invoke-WebRequest -UseBasicParsing -Uri $Url -TimeoutSec 120 } catch { return $null }
}

function Get-StatusCode {
  param([string]$Url)
  try { return [int](Invoke-WebRequest -UseBasicParsing -Uri $Url -TimeoutSec 120).StatusCode }
  catch {
    if ($_.Exception.Response) { return [int]$_.Exception.Response.StatusCode }
    return 0
  }
}

function Wait-ForContent {
  param([string]$Url, [string]$Pattern)
  $watch = [System.Diagnostics.Stopwatch]::StartNew()
  while ($watch.Elapsed.TotalSeconds -lt $WakeTimeoutSeconds) {
    $response = Get-Page $Url
    if ($response -and $response.Content -match $Pattern) {
      Write-Host ("      answered after {0:N1} s" -f $watch.Elapsed.TotalSeconds)
      return $true
    }
    Start-Sleep -Seconds 5
  }
  return $false
}

Assert-That (Wait-ForContent "$WebUrl/api/health" '"status":"ok"') 'API health through the web domain'
Assert-That (Wait-ForContent "$ApiUrl/api/health" '"status":"ok"') 'API health on the API domain'
Assert-That (Wait-ForContent "$WebUrl/api/ready" '"database":"ok"') 'database is reachable'

$page = Get-Page $WebUrl
Assert-That ($page -and $page.Content -match 'ReserveX') 'web root serves the app'
Assert-That ($page -and $page.Headers['Content-Security-Policy'] -match "default-src 'self'") 'CSP header is set'
Assert-That ($page -and $page.Headers['X-Content-Type-Options'] -eq 'nosniff') 'nosniff header is set'

$spa = Get-Page "$WebUrl/login"
Assert-That ($spa -and $spa.Content -match 'ReserveX') 'client routes fall back to index.html'

$docs = Get-Page "$WebUrl/api/docs/"
Assert-That ($docs -and $docs.Content -match 'swagger-ui') 'Swagger UI works through the rewrite'

$meta = Get-Page "$WebUrl/api/v1/system/metadata/seed.version"
Assert-That ($meta -and $meta.Content -match '"value":"1"') 'seeded value is served'
Assert-That ((Get-StatusCode "$WebUrl/api/nope") -eq 404) 'unknown API paths reach the API, not the SPA'

$login = @{ email = 'customer@example.com'; password = 'demo-password-123' } | ConvertTo-Json
$csrf = @{ 'X-Requested-With' = 'smoke' }
try {
  $first = Invoke-RestMethod -Method Post -Uri "$WebUrl/api/v1/auth/login" -ContentType 'application/json' -Body $login -SessionVariable web
  $me = Invoke-RestMethod -Uri "$WebUrl/api/v1/auth/me" -Headers @{ Authorization = "Bearer $($first.accessToken)" }
  Assert-That ($me.role -eq 'customer') 'demo customer can sign in and read /auth/me'
  $next = Invoke-RestMethod -Method Post -Uri "$WebUrl/api/v1/auth/refresh" -Headers $csrf -WebSession $web
  Assert-That ([bool]$next.accessToken) 'refresh cookie works through the web domain'
  Invoke-RestMethod -Method Post -Uri "$WebUrl/api/v1/auth/logout" -Headers $csrf -WebSession $web | Out-Null
  Assert-That $true 'logout succeeds'
} catch {
  Assert-That $false "auth flow failed: $($_.Exception.Message)"
}

$events = Invoke-RestMethod -Uri "$WebUrl/api/v1/events?limit=3"
Assert-That ($events.items.Count -eq 3 -and $events.nextCursor) 'public event list pages with a cursor'
$detail = Invoke-RestMethod -Uri "$WebUrl/api/v1/events/$($events.items[0].id)"
Assert-That ($detail.shows.Count -ge 1) 'event detail lists its shows'

if ($script:failures -gt 0) {
  Write-Host "$($script:failures) check(s) failed" -ForegroundColor Red
  exit 1
}
Write-Host 'Deployed smoke test passed' -ForegroundColor Green