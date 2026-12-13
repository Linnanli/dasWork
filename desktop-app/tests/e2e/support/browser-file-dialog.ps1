using namespace System.Windows.Automation
param([int]$AppProcess, [string]$FixturePath)

# Only the two standard file dialogs belonging to this test's Electron process.
# UI Automation drives the native controls without keystrokes or the clipboard.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes

$owner = [PropertyCondition]::new([AutomationElement]::ProcessIdProperty, $AppProcess)
$dialog = [PropertyCondition]::new([AutomationElement]::ClassNameProperty, '#32770')
$filter = [AndCondition]::new($owner, $dialog)
$edit = [PropertyCondition]::new([AutomationElement]::ControlTypeProperty, [ControlType]::Edit)
$ok = [PropertyCondition]::new([AutomationElement]::AutomationIdProperty, '1')
$deadline = [DateTime]::UtcNow.AddSeconds(30)
$checkpoint = 'window'
while ([DateTime]::UtcNow -lt $deadline) {
    Start-Sleep -Milliseconds 250
    $window = [AutomationElement]::RootElement.FindFirst([TreeScope]::Children, $filter)
    if (!$window) { continue }
    $checkpoint = 'file name and confirmation controls'
    $inputBox = $window.FindAll([TreeScope]::Descendants, $edit) |
        Where-Object { $_.Current.Name -eq 'File name:' -or $_.Current.AutomationId -eq '1001' } |
        Select-Object -First 1
    $button = $window.FindFirst([TreeScope]::Descendants, $ok)
    if (!$inputBox -or !$button) { continue }
    $value = $inputBox.GetCurrentPattern([ValuePattern]::Pattern)
    $value.SetValue($FixturePath)
    if ($value.Current.Value -ne $FixturePath) { throw 'File dialog did not accept the test path' }
    $button.GetCurrentPattern([InvokePattern]::Pattern).Invoke()
    exit 0
}
throw "Native file dialog timed out at $checkpoint"
