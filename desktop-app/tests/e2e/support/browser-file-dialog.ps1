using namespace System.Windows.Automation
param([int]$AppProcess, [string]$FixturePath)

# Only the two standard file dialogs belonging to this test's Electron process.
# UI Automation drives the native controls without keystrokes or the clipboard.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes

# UI Automation may nest an owned dialog under its parent. Chromium may
# also host the chooser in a utility process. Resolve the native owner first.
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class TestDialog {
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    static extern IntPtr FindWindowEx(IntPtr parent, IntPtr after, string cls, string title);
    [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr window, uint flags);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr window);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window, out int id);
    public static IntPtr Find(int processId) {
        IntPtr handle = IntPtr.Zero;
        while ((handle = FindWindowEx(IntPtr.Zero, handle, "#32770", null)) != IntPtr.Zero) {
            int owner;
            GetWindowThreadProcessId(GetAncestor(handle, 3 /* GA_ROOTOWNER */), out owner);
            if (owner == processId && IsWindowVisible(handle)) return handle;
        }
        return IntPtr.Zero;
    }
}
'@
$edit = [PropertyCondition]::new([AutomationElement]::ControlTypeProperty, [ControlType]::Edit)
$buttons = [PropertyCondition]::new([AutomationElement]::ControlTypeProperty, [ControlType]::Button)
$deadline = [DateTime]::UtcNow.AddSeconds(30)
$checkpoint = 'window'
while ([DateTime]::UtcNow -lt $deadline) {
    Start-Sleep -Milliseconds 250
    $handle = [TestDialog]::Find($AppProcess)
    if ($handle -eq [IntPtr]::Zero) { continue }
    $window = [AutomationElement]::FromHandle($handle)
    $fields = $window.FindAll([TreeScope]::Descendants, $edit)
    $actions = $window.FindAll([TreeScope]::Descendants, $buttons)
    $inputBox = $fields | Where-Object {
        $_.Current.Name -like 'File name*' -or $_.Current.AutomationId -in '1001', '1148', 'FileNameControl'
    } | Select-Object -First 1
    $button = $actions | Where-Object {
        $_.Current.AutomationId -eq '1' -or $_.Current.Name -in 'Open', 'Save'
    } | Select-Object -First 1
    if (!$inputBox -or !$button) {
        $ids = (@($fields) + @($actions) | ForEach-Object { $_.Current.AutomationId } | Where-Object { $_ -match '^\d+$' }) -join ','
        $checkpoint = "controls (fields=$($fields.Count), buttons=$($actions.Count), numeric IDs=$ids)"
        continue
    }
    $value = $inputBox.GetCurrentPattern([ValuePattern]::Pattern)
    $value.SetValue($FixturePath)
    if ($value.Current.Value -ne $FixturePath) { throw 'File dialog did not accept the test path' }
    $button.GetCurrentPattern([InvokePattern]::Pattern).Invoke()
    exit 0
}
throw "Native file dialog timed out at $checkpoint"
