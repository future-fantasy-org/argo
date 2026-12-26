param([Parameter(Mandatory)][string]$Exe, [string]$OutDir = "output/windows", [switch]$Live)
$ErrorActionPreference = "Stop"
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

function Wait-Control($Parent, $Property, $Value, $Seconds = 30) {
    $match = New-Object System.Windows.Automation.PropertyCondition($Property, $Value)
    $until = [DateTime]::UtcNow.AddSeconds($Seconds)
    do {
        $element = $Parent.FindFirst($scope, $match)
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

function Invoke-Control($Element) {
    $Element.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke()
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

$OutDir = (New-Item -ItemType Directory -Force -Path $OutDir).FullName
$env:ARGO_RUNTIME_DATA_DIR = Join-Path $env:TEMP ("argo-ui-" + [guid]::NewGuid())
$env:ARGO_SKIP_DEV_GATEWAY = "1"
if (Get-NetTCPConnection -State Listen -LocalPort 4310 -ErrorAction SilentlyContinue) {
    throw "Use an isolated runner without a development gateway on port 4310"
}

$proc = Start-Process -PassThru -FilePath $Exe -WorkingDirectory (Split-Path (Resolve-Path $Exe))
$window = $null
try {
    $id = [System.Windows.Automation.AutomationElement]::AutomationIdProperty
    $window = Wait-MainWindow $proc 45
    Save-Window home
    # Cold start of bundled portable Node/DSH on Windows Server can take ~55s; allow 120s.
    $send = Wait-Control $window $id "chat.send" 120
    if ($send.Current.IsEnabled) { throw "Empty submit enabled" }
    if (!(Test-Path "$env:ARGO_RUNTIME_DATA_DIR\argo-plugin.patch.yml")) { throw "Missing local host runtime data" }
    $edit = Wait-Control $window $id "chat.input" 15
    $pattern = $edit.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern)
    $prompt = "Compute 913 + 246 and save only the number to output/check9win.md"
    $pattern.SetValue($prompt)
    if ($pattern.Current.Value -ne $prompt) { throw "Composer lost input" }
    $sendMatch = New-Object System.Windows.Automation.PropertyCondition($id, "chat.send")
    $enableUntil = [DateTime]::UtcNow.AddSeconds(10)
    $sendEnabled = $false
    do {
        $freshSend = $window.FindFirst($scope, $sendMatch)
        if ($freshSend -and $freshSend.Current.IsEnabled) {
            $send = $freshSend
            $sendEnabled = $true
            break
        }
        Start-Sleep -Milliseconds 300
    } while ([DateTime]::UtcNow -lt $enableUntil)
    if (-not $sendEnabled) { throw "Send still disabled after 10s polling" }
    Save-Window composer
    if ($Live) {
        Invoke-Control $send
        $until = [DateTime]::UtcNow.AddSeconds(120)
        do {
            Start-Sleep -Seconds 2
            $file = Get-ChildItem $env:ARGO_RUNTIME_DATA_DIR -Recurse -Filter check9win.md | Select-Object -First 1
        } until ($file -or [DateTime]::UtcNow -gt $until)
        Save-Window delivery
        if (!$file -or (Get-Content -Raw $file.FullName).Trim() -ne '1159') { throw "DSH output missing or incorrect" }
    }
    if ($proc.HasExited) { throw "Unexpected app exit" }
    Write-Output "Windows bundled host and composer OK"
} catch {
    if ($window -and !$proc.HasExited) { Save-Window failure }
    throw
} finally {
    if (!$proc.HasExited) { $proc.CloseMainWindow() | Out-Null }
}
