# Creates .env with new random secrets.  powershell -ExecutionPolicy Bypass -File setup.ps1
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
if (Test-Path .env) { Write-Host '.env already exists. Delete it first to start again.' -ForegroundColor Yellow; exit 1 }

function New-Secret {
    $bytes = New-Object byte[] 32
    [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
    -join ($bytes | ForEach-Object { $_.ToString('x2') })
}
$key = (Read-Host 'Gemini API key (free at https://aistudio.google.com/apikey), or press Enter for mock mode').Trim()
$provider = if ($key) { 'gemini' } else { 'mock' }

$lines = Get-Content .env.example | ForEach-Object {
    switch -Regex ($_) {
        '^JWT_SECRET='     { "JWT_SECRET=$(New-Secret)"; break }
        '^OTP_SECRET='     { "OTP_SECRET=$(New-Secret)"; break }
        '^AI_PROVIDER='    { "AI_PROVIDER=$provider"; break }
        '^GEMINI_API_KEY=' { "GEMINI_API_KEY=$key"; break }
        default            { $_ }
    }
}
[IO.File]::WriteAllLines((Join-Path $PSScriptRoot '.env'), $lines)
Write-Host "Created .env (AI_PROVIDER=$provider). Next: docker compose up -d --build" -ForegroundColor Green
