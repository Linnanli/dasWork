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
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window, out int id);
    public static IntPtr Find(int processId) {
        IntPtr handle = IntPtr.Zero;
        while ((handle = FindWindowEx(IntPtr.Zero, handle, "#32770", null)) != IntPtr.Zero) {
            int owner;
            GetWindowThreadProcessId(GetAncestor(handle, 3 /* GA_ROOTOWNER */), out owner);
            if (owner == processId) return handle;
        }
        return IntPtr.Zero;
    }
}
'@
$edit = [PropertyCondition]::new([AutomationElement]::ControlTypeProperty, [ControlType]::Edit)
$ok = [PropertyCondition]::new([AutomationElement]::AutomationIdProperty, '1')
$deadline = [DateTime]::UtcNow.AddSeconds(30)
$checkpoint = 'window'
while ([DateTime]::UtcNow -lt $deadline) {
    Start-Sleep -Milliseconds 250
    $handle = [TestDialog]::Find($AppProcess)
    if ($handle -eq [IntPtr]::Zero) { continue }
    $window = [AutomationElement]::FromHandle($handle)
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
