$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
$env:SAM_CLI_TELEMETRY = '0'
$env:AWS_EC2_METADATA_DISABLED = 'true'
$env:HF_HUB_OFFLINE = '1'
$env:PYTHONUTF8 = '1'
if (!(Test-Path frontend/dist/index.html) -or !(Test-Path .sam/Scripts/sam.exe)) {
    throw "Run ./setup.ps1 first"
}
foreach ($port in 3011,8765) {
    if (Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue) {
        throw "Port $port in use. Check the current replay before restarting."
    }
}
docker info --format '{{.OSType}}'
if ($LASTEXITCODE -ne 0) { throw 'Start Docker Desktop in Linux container mode' }
$sam = Start-Process -FilePath .sam/Scripts/sam.exe -ArgumentList 'local start-api -t backend/infra/template.yaml --region ap-south-1 --port 3011 --warm-containers EAGER --skip-pull-image' -WindowStyle Hidden -PassThru -RedirectStandardOutput .local/sam-output.log -RedirectStandardError .local/sam-events.log
try {
    $deadline = (Get-Date).AddMinutes(4)
    while (!(Get-NetTCPConnection -State Listen -LocalPort 3011 -ErrorAction SilentlyContinue)) {
        if ($sam.HasExited -or (Get-Date) -gt $deadline) { throw 'SAM failed to start. Inspect .local/sam-events.log' }
        Start-Sleep -Milliseconds 600
    }
    Write-Host 'Kohra at http://127.0.0.1:8765 (story) and http://127.0.0.1:8765/console/ (dispatcher) · Ctrl+C stops this session'
    & .venv/Scripts/python.exe -m uvicorn replay.app:app --app-dir backend --host 127.0.0.1 --port 8765 --no-access-log
} finally {
    if (!$sam.HasExited) { $sam.Kill($true) }
}
