param([int]$AppProcess, [string]$FixturePath)

# Drive only the visible common file dialog owned by this Electron instance.
# Chromium can host the dialog in another process. Check the root owner PID
# and address its native controls directly, without global keys or clipboard.
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.Text;

public static class TestDialog {
    delegate bool Visitor(IntPtr child, IntPtr context);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    static extern IntPtr FindWindowEx(IntPtr parent, IntPtr after, string cls, string title);
    [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr window, uint flags);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr window);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window, out int id);
    [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr window, Visitor visitor, IntPtr context);
    [DllImport("user32.dll")] static extern int GetDlgCtrlID(IntPtr child);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    static extern int GetClassName(IntPtr child, StringBuilder name, int size);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    static extern IntPtr SendMessage(IntPtr child, uint message, IntPtr wParam, string value);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    static extern IntPtr SendMessage(IntPtr child, uint message, IntPtr wParam, IntPtr lParam);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    static extern IntPtr SendMessage(IntPtr child, uint message, IntPtr wParam, StringBuilder text);
    [DllImport("user32.dll")] static extern bool PostMessage(IntPtr child, uint message, IntPtr wParam, IntPtr lParam);

    public static string SelectFile(int processId, string path) {
        IntPtr dialog = IntPtr.Zero;
        while ((dialog = FindWindowEx(IntPtr.Zero, dialog, "#32770", null)) != IntPtr.Zero) {
            int owner;
            GetWindowThreadProcessId(GetAncestor(dialog, 3 /* GA_ROOTOWNER */), out owner);
            if (owner != processId || !IsWindowVisible(dialog)) continue;
            IntPtr field = IntPtr.Zero, button = IntPtr.Zero;
            string controls = "";
            EnumChildWindows(dialog, (child, unused) => {
                if (!IsWindowVisible(child)) return true;
                var cls = new StringBuilder(64);
                GetClassName(child, cls, cls.Capacity);
                int id = GetDlgCtrlID(child);
                if (cls.ToString() == "Edit") {
                    controls += " Edit:" + id;
                    // The common dialog uses different file name controls for Open and Save As.
                    if (id == 1148 || id == 1001) field = child;
                }
                if (cls.ToString() == "Button") {
                    controls += " Button:" + id;
                    if (id == 1) button = child;
                }
                return true;
            }, IntPtr.Zero);
            if (field == IntPtr.Zero || button == IntPtr.Zero) return "controls" + controls;
            // Replace the selection so the editable Save As combo receives a
            // change notification. WM_SETTEXT alone can leave its old value.
            SendMessage(field, 0x00b1 /* EM_SETSEL */, IntPtr.Zero, new IntPtr(-1));
            SendMessage(field, 0x00c2 /* EM_REPLACESEL */, new IntPtr(1), path);
            var value = new StringBuilder(path.Length + 2);
            SendMessage(field, 0x000d /* WM_GETTEXT */, new IntPtr(value.Capacity), value);
            if (value.ToString() != path)
                return "file name";
            if (!PostMessage(button, 0x00f5 /* BM_CLICK */, IntPtr.Zero, IntPtr.Zero))
                return "confirm";
            for (int i = 0; i < 50 && IsWindowVisible(dialog); i++)
                System.Threading.Thread.Sleep(100);
            if (IsWindowVisible(dialog)) throw new InvalidOperationException("File dialog still open after confirmation");
            return "selected";
        }
        return "window";
    }
}
'@

$deadline = [DateTime]::UtcNow.AddSeconds(30)
do {
    Start-Sleep -Milliseconds 250
    $checkpoint = [TestDialog]::SelectFile($AppProcess, $FixturePath)
    if ($checkpoint -eq 'selected') { exit 0 }
} while ([DateTime]::UtcNow -lt $deadline)
throw "Native file dialog timed out at $checkpoint"
