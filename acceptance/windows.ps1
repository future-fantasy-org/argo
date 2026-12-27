param(
    [Parameter(Mandatory)][string]$Exe,
    [string]$OutDir = "output/windows",
    [switch]$Live,
    [switch]$TestModel,
    [switch]$ByokUi
)
$ErrorActionPreference = "Stop"
$modeCount = ([int]$Live.IsPresent) + ([int]$TestModel.IsPresent) + ([int]$ByokUi.IsPresent)
if ($modeCount -gt 1) {
    throw "Use at most one of -Live (real credentials), -TestModel (env loopback test double), or -ByokUi (zero-env BYOK saved through Settings UI)."
}

Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes, System.Drawing
$scope = [System.Windows.Automation.TreeScope]::Descendants

function Wait-MainWindow($Process, $Seconds = 45) {
    $until = [DateTime]::UtcNow.AddSeconds($Seconds)
    do {
        if ($Process.HasExited) {
            throw "App exited before main window appeared (exitCode=$($Process.ExitCode))"
        }
        $Process.Refresh()
        $hwnd = $Process.MainWindowHandle
        if ($hwnd -ne [IntPtr]::Zero) {
            try {
                $el = [System.Windows.Automation.AutomationElement]::FromHandle($hwnd)
                if ($el -and $el.Current.BoundingRectangle.Width -gt 100) {
                    return $el
                }
            } catch {
                # Window handle may not be ready for UIA yet; retry.
            }
        }
        Start-Sleep -Milliseconds 400
    } while ([DateTime]::UtcNow -lt $until)
    throw "Main window handle not ready for PID $($Process.Id) within ${Seconds}s (MainWindowHandle=$($Process.MainWindowHandle))"
}

function Find-Control($Parent, $Property, $Value) {
    $match = New-Object System.Windows.Automation.PropertyCondition($Property, $Value)
    return $Parent.FindFirst($scope, $match)
}

function Wait-Control($Parent, $Property, $Value, $Seconds = 30) {
    $until = [DateTime]::UtcNow.AddSeconds($Seconds)
    do {
        $element = Find-Control $Parent $Property $Value
        if ($element) { return $element }
        Start-Sleep -Milliseconds 500
    } while ([DateTime]::UtcNow -lt $until)
    $ids = @()
    try {
        $all = $Parent.FindAll($scope, [System.Windows.Automation.Condition]::TrueCondition)
        for ($i = 0; $i -lt [Math]::Min($all.Count, 40); $i++) {
            $aid = $all[$i].Current.AutomationId
            $nm = $all[$i].Current.Name
            if ($aid -or $nm) { $ids += "$aid($nm)" }
        }
    } catch {}
    throw "Missing control: $Value after ${Seconds}s. Visible UIA sample: $($ids -join ', ')"
}

function Wait-VisibleText($Parent, $Needle, $Seconds = 15) {
    $until = [DateTime]::UtcNow.AddSeconds($Seconds)
    do {
        try {
            $all = $Parent.FindAll($scope, [System.Windows.Automation.Condition]::TrueCondition)
            for ($i = 0; $i -lt $all.Count; $i++) {
                $nm = $all[$i].Current.Name
                if ($nm -and $nm.Contains($Needle)) {
                    return $all[$i]
                }
            }
        } catch {}
        Start-Sleep -Milliseconds 400
    } while ([DateTime]::UtcNow -lt $until)
    throw "Visible UIA text containing '$Needle' not found within ${Seconds}s"
}

function Wait-VisibleTextAny($Parent, $Needles, $Seconds = 15) {
    $until = [DateTime]::UtcNow.AddSeconds($Seconds)
    do {
        try {
            $all = $Parent.FindAll($scope, [System.Windows.Automation.Condition]::TrueCondition)
            for ($i = 0; $i -lt $all.Count; $i++) {
                $nm = $all[$i].Current.Name
                if ($nm) {
                    foreach ($needle in $Needles) {
                        if ($nm.Contains($needle)) { return $all[$i] }
                    }
                }
            }
        } catch {}
        Start-Sleep -Milliseconds 400
    } while ([DateTime]::UtcNow -lt $until)
    throw "Visible UIA text containing any of [$($Needles -join ' | ')] not found within ${Seconds}s"
}

function Invoke-Control($Element) {
    $Element.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke()
}

function Assert-InsideWindow($WindowEl, $ControlEl, $Label) {
    $wb = $WindowEl.Current.BoundingRectangle
    $cb = $ControlEl.Current.BoundingRectangle
    if ($cb.Width -le 0 -or $cb.Height -le 0) {
        throw "Control '$Label' has non-positive size: ${cb}"
    }
    if ($cb.Left -lt ($wb.Left - 2) -or $cb.Right -gt ($wb.Right + 2) -or
        $cb.Top -lt ($wb.Top - 2) -or $cb.Bottom -gt ($wb.Bottom + 2)) {
        throw "Control '$Label' clipped outside window bounds. Control=$cb Window=$wb"
    }
}

function Save-Window($Name) {
    if (-not $window) { return }
    Start-Sleep -Milliseconds 400
    $bounds = $window.Current.BoundingRectangle
    if ($bounds.Width -le 0 -or $bounds.Height -le 0) { return }
    $bitmap = New-Object System.Drawing.Bitmap([int]$bounds.Width, [int]$bounds.Height)
    $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
    try {
        $graphics.CopyFromScreen([int]$bounds.X, [int]$bounds.Y, 0, 0, $bitmap.Size)
        $bitmap.Save((Join-Path $OutDir "$Name.png"), [System.Drawing.Imaging.ImageFormat]::Png)
    } finally {
        $graphics.Dispose()
        $bitmap.Dispose()
    }
}

function Start-LocalTestModel() {
    $scriptPath = Join-Path $PSScriptRoot "test-anthropic-model.mjs"
    if (!(Test-Path $scriptPath)) {
        throw "Missing local test model script: $scriptPath"
    }
    $psi = New-Object System.Diagnostics.ProcessStartInfo
    $psi.FileName = "node"
    $psi.Arguments = "`"$scriptPath`""
    $psi.UseShellExecute = $false
    $psi.RedirectStandardOutput = $true
    $psi.RedirectStandardError = $true
    $psi.CreateNoWindow = $true
    # EnvironmentVariables works identically on both Windows PowerShell 5.1 and PowerShell 7+.
    $psi.EnvironmentVariables["ARGO_TEST_MODEL_HOST"] = "127.0.0.1"
    $psi.EnvironmentVariables["ARGO_TEST_MODEL_PORT"] = "0"

    $mProc = [System.Diagnostics.Process]::Start($psi)
    if (-not $mProc) { throw "Failed to start local test model double" }

    $deadline = [DateTime]::UtcNow.AddSeconds(15)
    while ([DateTime]::UtcNow -lt $deadline -and !$mProc.HasExited) {
        $line = $mProc.StandardOutput.ReadLine()
        if ([string]::IsNullOrWhiteSpace($line)) { continue }
        try {
            $parsed = $line | ConvertFrom-Json
            if ($parsed.type -eq "test-model-ready") {
                if (-not ($parsed.baseUrl -match '^http://127\.0\.0\.1:\d+$')) {
                    throw "Refusing non-loopback test model URL: $($parsed.baseUrl)"
                }
                Write-Host "[TEST-MODEL] Started local loopback Anthropic test double at $($parsed.baseUrl) (NOT real LLM inference; real bundled DSH executes tools and files)"
                return @{ Process = $mProc; BaseUrl = [string]$parsed.baseUrl }
            }
        } catch {}
    }
    $errOut = ""
    try { $errOut = $mProc.StandardError.ReadToEnd() } catch {}
    try { if (!$mProc.HasExited) { $mProc.Kill() } } catch {}
    throw "Local test model double failed to become ready. stderr=$errOut"
}

$OutDir = (New-Item -ItemType Directory -Force -Path $OutDir).FullName
$env:ARGO_RUNTIME_DATA_DIR = Join-Path $env:TEMP ("argo-ui-" + [guid]::NewGuid())
$env:ARGO_SKIP_DEV_GATEWAY = "1"
if (Get-NetTCPConnection -State Listen -LocalPort 4310 -ErrorAction SilentlyContinue) {
    throw "Use an isolated runner without a development gateway on port 4310"
}

# IMPORTANT: Never name this variable $testModel — PowerShell variables are case-insensitive and would clobber [switch]$TestModel!
$modelServer = $null
$prevBaseUrl = $env:DEEPSEEK_BASE_URL
$prevApiKey = $env:DEEPSEEK_API_KEY
$prevArgoBaseUrl = $env:ARGO_LLM_BASE_URL
$prevArgoApiKey = $env:ARGO_LLM_API_KEY

$proc = $null
$window = $null
try {
    if ($TestModel.IsPresent) {
        $modelServer = Start-LocalTestModel
        # Process-scoped loopback test double only — never touches real accounts or external hosts.
        $env:DEEPSEEK_BASE_URL = $modelServer.BaseUrl
        $env:DEEPSEEK_API_KEY = "sk-argo-local-test-model-only"
        $env:ARGO_LLM_BASE_URL = $modelServer.BaseUrl
        $env:ARGO_LLM_API_KEY = "sk-argo-local-test-model-only"
    }
    elseif ($ByokUi.IsPresent) {
        $modelServer = Start-LocalTestModel
        # Explicitly clear all model env vars so Settings UI BYOK save is genuinely exercised!
        foreach ($envKey in @("DEEPSEEK_BASE_URL", "DEEPSEEK_API_KEY", "ARGO_LLM_BASE_URL", "ARGO_LLM_API_KEY", "OPENAI_API_KEY", "OPENAI_BASE_URL")) {
            Remove-Item "Env:$envKey" -ErrorAction SilentlyContinue
        }
    }

    $proc = Start-Process -PassThru -FilePath $Exe -WorkingDirectory (Split-Path (Resolve-Path $Exe))
    $id = [System.Windows.Automation.AutomationElement]::AutomationIdProperty
    $window = Wait-MainWindow $proc 45
    # Cold start of bundled portable Node/DSH on Windows Server can take ~55s; allow 120s.
    $send = Wait-Control $window $id "chat.send" 120
    if ($send.Current.IsEnabled) { throw "Empty submit enabled" }
    if (!(Test-Path "$env:ARGO_RUNTIME_DATA_DIR\argo-plugin.patch.yml")) { throw "Missing local host runtime data" }

    # 1. Verify macOS-aligned shell & workbench via real interactive UIA peers (Grid/Border/StackPanel have no UIA peer)
    $collapseBtn = Wait-Control $window $id "sidebar.collapse" 10
    $navToday = Wait-Control $window $id "nav.today" 10
    $navWork = Wait-Control $window $id "nav.work" 10
    $navSessions = Wait-Control $window $id "nav.sessions" 10
    $navAutomations = Wait-Control $window $id "nav.automations" 10
    $navLibrary = Wait-Control $window $id "nav.library" 10
    $navMessages = Wait-Control $window $id "nav.messages" 10
    $chatSearch = Wait-Control $window $id "chat.search" 10
    $mainBtn = Wait-Control $window $id "chat.main" 10
    $newSideBtn = Wait-Control $window $id "chat.newSide" 10
    $starboat = Wait-Control $window $id "starboat.trigger" 10
    $edit = Wait-Control $window $id "chat.input" 15
    $suggestion1 = Wait-Control $window $id "chat.suggestion.1" 10

    foreach ($pair in @(
        @($collapseBtn, "sidebar.collapse"),
        @($navToday, "nav.today"),
        @($navWork, "nav.work"),
        @($navSessions, "nav.sessions"),
        @($navAutomations, "nav.automations"),
        @($navLibrary, "nav.library"),
        @($navMessages, "nav.messages"),
        @($chatSearch, "chat.search"),
        @($mainBtn, "chat.main"),
        @($newSideBtn, "chat.newSide"),
        @($starboat, "starboat.trigger"),
        @($edit, "chat.input"),
        @($send, "chat.send"),
        @($suggestion1, "chat.suggestion.1")
    )) {
        Assert-InsideWindow $window $pair[0] $pair[1]
    }

    # Verify horizontal column ordering: left nav -> chat list -> center workbench (no overlap)
    if ($mainBtn.Current.BoundingRectangle.Left -lt ($navToday.Current.BoundingRectangle.Right - 2)) {
        throw "Chat list overlaps left navigation sidebar: nav=$($navToday.Current.BoundingRectangle) main=$($mainBtn.Current.BoundingRectangle)"
    }
    if ($edit.Current.BoundingRectangle.Left -lt ($mainBtn.Current.BoundingRectangle.Right - 2)) {
        throw "Center composer overlaps chat list sidebar: main=$($mainBtn.Current.BoundingRectangle) input=$($edit.Current.BoundingRectangle)"
    }

    if (Find-Control $window $id "canvas.close") {
        throw "Empty preview canvas must stay closed by default when there are no output files"
    }
    if (Find-Control $window $id "nav.panorama") {
        throw "Sidebar must not include standalone Panorama nav item"
    }
    Save-Window home

    # 2. Verify session switch & multi-line per-session draft isolation (Main chat <-> New Side chat)
    # Always re-query UIA controls after clicks because WinUI Render() rebuilds visual elements.
    $pattern = $edit.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern)
    $draftMain = "Main chat draft isolation check"
    $pattern.SetValue($draftMain)
    Start-Sleep -Milliseconds 300
    if ($pattern.Current.Value -ne $draftMain) { throw "Main chat draft not retained" }

    $newSideBtn = Wait-Control $window $id "chat.newSide" 10
    Invoke-Control $newSideBtn
    Start-Sleep -Milliseconds 400
    $editSide = Wait-Control $window $id "chat.input" 10
    $sideVal = $editSide.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern).Current.Value
    if ($sideVal -ne "") { throw "Main chat draft leaked into new Side chat: '$sideVal'" }
    $sendSide = Wait-Control $window $id "chat.send" 10
    if ($sendSide.Current.IsEnabled) { throw "Send must be disabled on empty new Side chat" }

    $draftSide = "Argo UI 24`r`n计算 327 + 416"
    $editSide.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern).SetValue($draftSide)
    Start-Sleep -Milliseconds 300

    $mainBtn = Wait-Control $window $id "chat.main" 10
    Invoke-Control $mainBtn
    Start-Sleep -Milliseconds 400
    $editBackMain = Wait-Control $window $id "chat.input" 10
    if ($editBackMain.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern).Current.Value -ne $draftMain) {
        throw "Main chat draft lost after switching back from Side chat"
    }

    # Switch back to Side + and verify 2-line draft is restored with multi-line height
    $newSideBtn = Wait-Control $window $id "chat.newSide" 10
    Invoke-Control $newSideBtn
    Start-Sleep -Milliseconds 400
    $editBackSide = Wait-Control $window $id "chat.input" 10
    $restoredSide = ($editBackSide.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern).Current.Value).Replace("`r`n", "`n").Replace("`r", "`n")
    if ($restoredSide -ne "Argo UI 24`n计算 327 + 416") {
        throw "Multi-line Side chat draft lost or truncated: '$restoredSide'"
    }
    if ($editBackSide.Current.BoundingRectangle.Height -lt 44) {
        throw "Multi-line Side chat draft collapsed to single-line height: $($editBackSide.Current.BoundingRectangle.Height)"
    }
    Save-Window draft-isolation

    # 3. Verify Starboat Nautical Chart: non-overlapping header/close vs Voyage/Cabin tabs, click both, and close cleanly
    $starboat = Wait-Control $window $id "starboat.trigger" 10
    Invoke-Control $starboat
    $voyageBtn = Wait-Control $window $id "inspector.voyage" 10
    $cabinBtn = Wait-Control $window $id "inspector.cabin" 10
    $closeInsp = Wait-Control $window $id "inspector.close" 10
    Assert-InsideWindow $window $voyageBtn "inspector.voyage"
    Assert-InsideWindow $window $cabinBtn "inspector.cabin"
    Assert-InsideWindow $window $closeInsp "inspector.close"
    if ($closeInsp.Current.BoundingRectangle.Bottom -gt ($voyageBtn.Current.BoundingRectangle.Top + 2)) {
        throw "Inspector close button overlaps Voyage/Cabin row: close=$($closeInsp.Current.BoundingRectangle) voyage=$($voyageBtn.Current.BoundingRectangle)"
    }
    Invoke-Control $cabinBtn
    Start-Sleep -Milliseconds 300
    $voyageBtn = Wait-Control $window $id "inspector.voyage" 10
    Invoke-Control $voyageBtn
    Start-Sleep -Milliseconds 300
    Save-Window inspector
    $closeInsp = Wait-Control $window $id "inspector.close" 10
    Invoke-Control $closeInsp
    Start-Sleep -Milliseconds 300
    if (Find-Control $window $id "inspector.close") {
        throw "Inspector pane did not close after clicking inspector.close"
    }

    # 4. Verify Dark/Light theme round-trip does NOT crash and preserves multi-line draft text
    $themeBtn = Wait-Control $window $id "util.theme" 10
    Invoke-Control $themeBtn
    Start-Sleep -Milliseconds 600
    if ($proc.HasExited) { throw "App crashed after toggling to Dark theme (exitCode=$($proc.ExitCode))" }
    $editDark = Wait-Control $window $id "chat.input" 10
    $darkVal = ($editDark.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern).Current.Value).Replace("`r`n", "`n").Replace("`r", "`n")
    if ($darkVal -ne "Argo UI 24`n计算 327 + 416") {
        throw "Draft lost after switching to Dark theme: '$darkVal'"
    }
    Save-Window dark-theme
    $themeBtn = Wait-Control $window $id "util.theme" 10
    Invoke-Control $themeBtn
    Start-Sleep -Milliseconds 600
    if ($proc.HasExited) { throw "App crashed after toggling back to Light theme (exitCode=$($proc.ExitCode))" }
    $editLight = Wait-Control $window $id "chat.input" 10
    $lightVal = ($editLight.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern).Current.Value).Replace("`r`n", "`n").Replace("`r", "`n")
    if ($lightVal -ne "Argo UI 24`n计算 327 + 416") {
        throw "Draft lost after switching back to Light theme: '$lightVal'"
    }

    # 5. Composer & Full Delivery E2E Check (-Live real model, -TestModel env double, OR -ByokUi zero-env recovery)
    $newSideBtn = Wait-Control $window $id "chat.newSide" 10
    Invoke-Control $newSideBtn
    Start-Sleep -Milliseconds 400
    $edit = Wait-Control $window $id "chat.input" 10
    $pattern = $edit.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern)
    $prompt = "Compute 913 + 246 and save only the number to output/check9win.md"
    $pattern.SetValue($prompt)
    if ($pattern.Current.Value -ne $prompt) { throw "Composer lost input" }

    $enableUntil = [DateTime]::UtcNow.AddSeconds(10)
    $sendEnabled = $false
    do {
        $freshSend = Find-Control $window $id "chat.send"
        if ($freshSend -and $freshSend.Current.IsEnabled) {
            $send = $freshSend
            $sendEnabled = $true
            break
        }
        Start-Sleep -Milliseconds 300
    } while ([DateTime]::UtcNow -lt $enableUntil)
    if (-not $sendEnabled) { throw "Send still disabled after 10s polling" }
    Save-Window composer

    if ($ByokUi.IsPresent) {
        Add-Type -AssemblyName System.Windows.Forms
        # 5a. Nothing is configured yet: this send must fail with a banner that names the missing
        #     API key and offers Retry + a Settings entry (never a silent or generic failure).
        Invoke-Control $send
        $bannerSettingsBtn = Wait-Control $window $id "chat.openSettings" 30
        $bannerRetryBtn = Wait-Control $window $id "chat.retry" 10
        Assert-InsideWindow $window $bannerSettingsBtn "chat.openSettings (failure banner)"
        Assert-InsideWindow $window $bannerRetryBtn "chat.retry (failure banner)"
        $bannerTitle = Wait-VisibleTextAny $window @("尚未配置模型 API Key", "Model API key required") 10
        Assert-InsideWindow $window $bannerTitle "failure banner title"
        if (Find-Control $window $id "chat.signoff") {
            throw "A blocked ticket must not offer sign-off"
        }
        Save-Window byok-failure-banner

        # 5b. Recover through the banner's own Settings entry (the sidebar shortcut is not used).
        Invoke-Control $bannerSettingsBtn
        $urlBox = Wait-Control $window $id "settings.byok.baseUrl" 10
        $keyBox = Wait-Control $window $id "settings.byok.apiKey" 10
        $modelBox = Wait-Control $window $id "settings.byok.model" 10
        $saveTestBtn = Wait-Control $window $id "settings.byok.saveTest" 10
        $statusEl = Wait-Control $window $id "settings.byok.status" 10

        $byokUrl = "$($modelServer.BaseUrl)/anthropic"
        $urlBox.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern).SetValue($byokUrl)
        $keyBox.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern).SetValue("sk-argo-local-byok-ui-only")
        $modelBox.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern).SetValue("deepseek-chat")
        $saveTestBtn.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke()

        $statusDeadline = [DateTime]::UtcNow.AddSeconds(15)
        $connectedViaUi = $false
        do {
            $statusVal = $statusEl.Current.Name
            if ($statusVal -match "已连通|Connected") {
                $connectedViaUi = $true
                break
            }
            Start-Sleep -Milliseconds 250
        } while ([DateTime]::UtcNow -lt $statusDeadline)
        if (-not $connectedViaUi) {
            throw "BYOK Settings UI Save & Test did not report connected status (status='$($statusEl.Current.Name)')"
        }
        Save-Window byok-settings-saved
        [System.Windows.Forms.SendKeys]::SendWait("{ESC}")
        Start-Sleep -Milliseconds 400

        # 5c. Retry the very same ticket from the banner: this is the "send/retry after provider
        #     setup" path from issue #26, not a fresh message.
        $bannerRetryBtn = Wait-Control $window $id "chat.retry" 10
        Invoke-Control $bannerRetryBtn
    }

    if ($Live.IsPresent -or $TestModel.IsPresent -or $ByokUi.IsPresent) {
        if (-not $ByokUi.IsPresent) { Invoke-Control $send }
        $until = [DateTime]::UtcNow.AddSeconds(120)
        $file = $null
        do {
            Start-Sleep -Seconds 2
            $file = Get-ChildItem $env:ARGO_RUNTIME_DATA_DIR -Recurse -Filter check9win.md -ErrorAction SilentlyContinue | Select-Object -First 1
        } until ($file -or [DateTime]::UtcNow -gt $until)
        if (!$file) { throw "DSH did not write output/check9win.md within 120s" }
        $diskVal = (Get-Content -Raw $file.FullName).Trim()
        if ($diskVal -ne '1159') { throw "DSH output incorrect: expected '1159', got '$diskVal'" }

        # Wait for awaiting_review sign-off control
        $signoffBtn = Wait-Control $window $id "chat.signoff" 30
        Assert-InsideWindow $window $signoffBtn "chat.signoff"

        # Open deliverable preview canvas, verify filename (never MANIFEST.md) & rendered content 1159 STRICTLY inside canvas.body
        $openCanvas = Wait-Control $window $id "canvas.open" 20
        Invoke-Control $openCanvas
        $closeCanvas = Wait-Control $window $id "canvas.close" 15
        $canvasTitle = Wait-Control $window $id "canvas.title" 15
        $canvasBody = Wait-Control $window $id "canvas.body" 15
        Assert-InsideWindow $window $closeCanvas "canvas.close"
        Assert-InsideWindow $window $canvasTitle "canvas.title"
        Assert-InsideWindow $window $canvasBody "canvas.body"
        $titleName = $canvasTitle.Current.Name
        if (-not $titleName.Contains("check9win.md")) {
            throw "Canvas title expected check9win.md, got: '$titleName'"
        }
        if ($titleName.Contains("MANIFEST.md")) {
            throw "Canvas must never show MANIFEST.md as deliverable"
        }
        # Scoped strictly to $canvasBody so chat stream text can never satisfy this assertion!
        $previewNum = Wait-VisibleText $canvasBody "1159" 15
        Assert-InsideWindow $window $previewNum "canvas.body content 1159"
        Save-Window delivery

        Invoke-Control $closeCanvas
        Start-Sleep -Milliseconds 350
        if (Find-Control $window $id "canvas.close") {
            throw "Canvas did not close after clicking canvas.close"
        }
        $editAfter = Wait-Control $window $id "chat.input" 10
        Assert-InsideWindow $window $editAfter "chat.input (after closing canvas)"
        Save-Window after-close-canvas

        # Sign off delivery and verify approved state + persisted file readback
        $signoffBtn = Wait-Control $window $id "chat.signoff" 10
        Invoke-Control $signoffBtn
        $approvedEl = Wait-Control $window $id "chat.approved" 20
        Assert-InsideWindow $window $approvedEl "chat.approved"
        Save-Window approved

        $diskValAfter = (Get-Content -Raw $file.FullName).Trim()
        if ($diskValAfter -ne '1159') {
            throw "Persisted check9win.md changed after sign-off: '$diskValAfter'"
        }
    }

    # Verify all required key screenshots exist and are non-empty
    $expectedShots = @("home.png", "draft-isolation.png", "inspector.png", "dark-theme.png", "composer.png")
    if ($Live.IsPresent -or $TestModel.IsPresent -or $ByokUi.IsPresent) {
        $expectedShots += @("delivery.png", "after-close-canvas.png", "approved.png")
    }
    if ($ByokUi.IsPresent) {
        $expectedShots += @("byok-failure-banner.png", "byok-settings-saved.png")
    }
    foreach ($shot in $expectedShots) {
        $p = Join-Path $OutDir $shot
        if (!(Test-Path $p) -or (Get-Item $p).Length -le 0) {
            throw "Missing or empty acceptance screenshot: $p"
        }
    }

    if ($proc.HasExited) { throw "Unexpected app exit" }
    if ($ByokUi.IsPresent) {
        Write-Output "[BYOK-UI] Windows zero-env recovery (send -> missing-key banner -> Settings from the banner -> retry the same ticket -> real DSH write tool -> check9win.md=1159 -> canvas.body preview open/close -> sign-off) PASS (model layer = local loopback test double, NOT real LLM inference)"
    } elseif ($TestModel.IsPresent) {
        Write-Output "[TEST-MODEL] Windows bundled DSH E2E (UI -> real DSH write tool -> check9win.md=1159 -> canvas.body preview open/close -> sign-off) PASS (model layer = local loopback test double, NOT real LLM inference)"
    } elseif ($Live.IsPresent) {
        Write-Output "[LIVE] Windows bundled DSH E2E delivery + preview + sign-off PASS"
    } else {
        Write-Output "Windows bundled host, desktop parity, draft isolation, layout bounds, theme round-trip, and composer OK"
    }
} catch {
    if ($window -and $proc -and !$proc.HasExited) { Save-Window failure }
    throw
} finally {
    if ($proc -and !$proc.HasExited) { $proc.CloseMainWindow() | Out-Null }
    if ($modelServer -and $modelServer.Process -and !$modelServer.Process.HasExited) {
        try { $modelServer.Process.Kill() } catch {}
        $modelServer.Process.Dispose()
    }
    $env:DEEPSEEK_BASE_URL = $prevBaseUrl
    $env:DEEPSEEK_API_KEY = $prevApiKey
    $env:ARGO_LLM_BASE_URL = $prevArgoBaseUrl
    $env:ARGO_LLM_API_KEY = $prevArgoApiKey
}
