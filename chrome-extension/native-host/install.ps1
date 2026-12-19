$ErrorActionPreference = "Stop"

function Write-Utf8NoBom($Path, $Content) {
    $utf8NoBom = New-Object System.Text.UTF8Encoding($false)
    [System.IO.File]::WriteAllText($Path, $Content, $utf8NoBom)
}

function Test-PythonCmd($Cmd) {
    try {
        $null = & $Cmd -c "import sys; print(sys.version)" 2>$null
        return ($LASTEXITCODE -eq 0)
    } catch {
        return $false
    }
}

Write-Host "============================================================" -ForegroundColor Cyan
Write-Host "  Tailored Resume Builder - Windows Auto-Save Helper Setup  " -ForegroundColor Cyan
Write-Host "============================================================" -ForegroundColor Cyan
Write-Host ""
Write-Host "This optional helper lets the extension save your tailored PDFs"
Write-Host "straight into organized folders with automatic version history."
Write-Host ""

# 1. Check Python
$hasPython = (Test-PythonCmd "python") -or (Test-PythonCmd "py")
if (-not $hasPython) {
    Write-Host "[!] Python was not found on your computer." -ForegroundColor Red
    Write-Host ""
    Write-Host "Please install Python 3.10+ first:"
    Write-Host "  1. Download from: https://www.python.org/downloads/"
    Write-Host "  2. On the first installer screen, CHECK the box:"
    Write-Host '     "Add python.exe to PATH"' -ForegroundColor Yellow
    Write-Host "  3. Finish installing, then double-click install.bat again."
    exit 1
}
Write-Host "[OK] Python detected." -ForegroundColor Green

# 2. Check Git (used by native_host.py for automatic local version history)
$hasGit = $false
try {
    $null = & git --version 2>$null
    $hasGit = ($LASTEXITCODE -eq 0)
} catch {
    $hasGit = $false
}
if (-not $hasGit) {
    Write-Host "[!] Git was not found. The helper uses Git locally for version history." -ForegroundColor Yellow
    Write-Host "    Download & install with default options: https://git-scm.com/download/win" -ForegroundColor Yellow
    Write-Host "    (You can continue setup now and install Git right after.)"
} else {
    Write-Host "[OK] Git detected." -ForegroundColor Green
}

Write-Host ""
Write-Host "Step 1 of 3: Chrome Extension ID" -ForegroundColor Cyan
Write-Host "  Open chrome://extensions in Chrome, find 'Tailored Resume Builder',"
Write-Host "  and copy its 32-letter ID (looks like: ihfphemnoblolinhnjggcdfjkfchpcnl)."
Write-Host ""

$extId = ""
while ($true) {
    $rawId = Read-Host "Paste your Extension ID here"
    $cleaned = ($rawId -replace "chrome-extension://", "" -replace "/", "").Trim().ToLower()
    if ($cleaned -match "^[a-z]{32}$") {
        $extId = $cleaned
        break
    }
    Write-Host "That doesn't look like a 32-letter Chrome extension ID. Please try again." -ForegroundColor Yellow
}

Write-Host ""
Write-Host "Step 2 of 3: Folder for your saved resumes" -ForegroundColor Cyan
$defaultCvsDir = Join-Path $env:USERPROFILE "Documents\cvs"
$inputDir = Read-Host "Save folder (press Enter for default: $defaultCvsDir)"
$cvsDir = if ([string]::IsNullOrWhiteSpace($inputDir)) { $defaultCvsDir } else { $inputDir.Trim().Trim('"') }

Write-Host ""
Write-Host "Step 3 of 3: Your name (used for the PDF filename)" -ForegroundColor Cyan
$inputName = Read-Host "Your full name (press Enter for 'My')"
$fullName = if ([string]::IsNullOrWhiteSpace($inputName)) { "My" } else { $inputName.Trim() }
$safeFilePrefix = ($fullName -replace '[\\/:*?"<>|]', ' ').Trim()
if ([string]::IsNullOrWhiteSpace($safeFilePrefix)) { $safeFilePrefix = "My" }
$cvFilename = "$safeFilePrefix - CV.pdf"
$gitUserName = if ($fullName -eq "My") { "Resume User" } else { $fullName }

$inputEmail = Read-Host "Email for local history commits (optional, press Enter to skip)"
$gitUserEmail = if ([string]::IsNullOrWhiteSpace($inputEmail)) { "resume@local" } else { $inputEmail.Trim() }

$hostDir = $PSScriptRoot
$configPath = Join-Path $hostDir "config.json"
$manifestPath = Join-Path $hostDir "native-host-manifest.json"
$batPath = Join-Path $hostDir "native_host.bat"

$configObj = [ordered]@{
    cvsDir       = $cvsDir
    gitUserName  = $gitUserName
    gitUserEmail = $gitUserEmail
    cvFilename   = $cvFilename
}
$configJson = $configObj | ConvertTo-Json -Depth 3
Write-Utf8NoBom $configPath $configJson

$manifestObj = [ordered]@{
    name            = "com.arielresume.cvsaver"
    description     = "Saves tailored resume PDFs to a local folder, organized by company/position, with git history."
    path            = $batPath
    type            = "stdio"
    allowed_origins = @("chrome-extension://$extId/")
}
$manifestJson = $manifestObj | ConvertTo-Json -Depth 3
Write-Utf8NoBom $manifestPath $manifestJson

$regPath = "HKCU:\Software\Google\Chrome\NativeMessagingHosts\com.arielresume.cvsaver"
New-Item -Path $regPath -Force | Out-Null
Set-ItemProperty -Path $regPath -Name "(Default)" -Value $manifestPath

Write-Host ""
Write-Host "Setup complete!" -ForegroundColor Green
Write-Host "  - Resumes will save to: $cvsDir\<Company_Position>\$cvFilename"
Write-Host "  - Config saved to:      $configPath"
Write-Host "  - Chrome registered:    $regPath"
Write-Host ""
Write-Host "No Chrome restart needed. You're ready to generate tailored PDFs!"
