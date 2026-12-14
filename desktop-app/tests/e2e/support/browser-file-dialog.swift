// Only the isolated Electron test's Open/Save sheet. No global input or pasteboard.
import AppKit
import ApplicationServices

func fail(_ message: String) -> Never {
    fputs("Browser fixture: \(message)\n", stderr)
    exit(1)
}

if (CGSessionCopyCurrentDictionary() as? [String: Any])?["CGSSessionScreenIsLocked"] as? Bool == true {
    fail("this native file dialog check requires an unlocked interactive desktop")
}
let args = CommandLine.arguments
guard args.count == 3, let pid = pid_t(args[1]), pid > 0,
      let app = NSRunningApplication(processIdentifier: pid),
      ["Electron", "DasWork"].contains(app.executableURL?.lastPathComponent ?? ""),
      AXIsProcessTrusted() else { fail("test process or Accessibility permission missing") }
let file = URL(fileURLWithPath: args[2]).resolvingSymlinksInPath()
let folder = file.deletingLastPathComponent()
let saving = file.lastPathComponent == "result.txt"
guard folder.lastPathComponent.hasPrefix("dw-dialog-"),
      folder.deletingLastPathComponent().path == FileManager.default.temporaryDirectory.resolvingSymlinksInPath().path,
      (saving || file.lastPathComponent == "selected.txt"),
      (try? String(contentsOf: folder.appendingPathComponent("selected.txt"), encoding: .utf8)) == "browser-only-fixture",
      !FileManager.default.fileExists(atPath: folder.appendingPathComponent("result.txt").path)
else { fail("unexpected test path") }
let owner = AXUIElementCreateApplication(pid)
func attribute(_ node: AXUIElement, _ key: String) -> CFTypeRef? {
    var result: CFTypeRef?
    return AXUIElementCopyAttributeValue(node, key as CFString, &result) == .success ? result : nil
}
func children(_ node: AXUIElement) -> [AXUIElement] {
    attribute(node, "AXChildren") as? [AXUIElement] ?? []
}
func role(_ node: AXUIElement) -> String { attribute(node, "AXRole") as? String ?? "" }
func descendants(_ node: AXUIElement, depth: Int = 5) -> [AXUIElement] {
    let ignored = ["AXWebArea", "AXTable", "AXOutline", "AXBrowser", "AXScrollArea"]
    if depth <= 0 || ignored.contains(role(node)) { return [node] }
    return [node] + children(node).flatMap { descendants($0, depth: depth - 1) }
}
func focused() -> Bool {
    NSWorkspace.shared.frontmostApplication?.processIdentifier == pid ||
        attribute(owner, "AXFrontmost") as? Bool == true
}
func sheet() -> AXUIElement? {
    let windows = attribute(owner, "AXWindows") as? [AXUIElement] ?? []
    return (windows + windows.flatMap { children($0) }).first { role($0) == "AXSheet" }
}
func waitFor<T>(_ step: String, _ find: () -> T?) -> T {
    let deadline = Date().addingTimeInterval(8)
    while Date() < deadline {
        if app.isTerminated { fail("process ended") }
        if focused(), let result = find() { return result }
        RunLoop.current.run(until: Date().addingTimeInterval(0.12))
    }
    fail("timed out at \(step), active=\(focused())")
}
func key(_ code: CGKeyCode, flags: CGEventFlags = []) {
    guard focused(), sheet() != nil else { fail("sheet lost focus") }
    for down in [true, false] {
        guard let event = CGEvent(keyboardEventSource: nil, virtualKey: code, keyDown: down) else {
            fail("native event unavailable")
        }
        event.flags = flags
        event.postToPid(pid)
    }
}
if !focused() {
    app.activate(options: [.activateAllWindows])
}
let panel = waitFor("file sheet", sheet)
let labels = saving ? ["Save", "保存"] : ["Open", "打开"]
func confirm() -> AXUIElement? {
    descendants(panel).first {
        role($0) == "AXButton" && labels.contains(attribute($0, "AXTitle") as? String ?? "")
    }
}
_ = waitFor("file button", confirm)
key(5, flags: [.maskCommand, .maskShift]) // Go to Folder
let field: AXUIElement = waitFor("path entry") {
    guard let modal = children(panel).first(where: { role($0) == "AXSheet" }) else { return nil }
    return descendants(modal).first { role($0) == "AXTextField" }
}
let path = saving ? folder.path + "/" : file.path
guard AXUIElementSetAttributeValue(field, "AXValue" as CFString, path as CFString) == .success,
      attribute(field, "AXValue") as? String == path else { fail("path rejected") }
Thread.sleep(forTimeInterval: 0.65)
key(36)
let button: AXUIElement = waitFor("fixture destination") {
    guard !children(panel).contains(where: { role($0) == "AXSheet" }),
          let button = confirm(), attribute(button, "AXEnabled") as? Bool == true else { return nil }
    if saving {
        let nodes = descendants(panel)
        guard nodes.contains(where: { role($0) == "AXPopUpButton" && attribute($0, "AXValue") as? String == folder.lastPathComponent }),
              nodes.contains(where: { role($0) == "AXTextField" && ["result", "result.txt"].contains(attribute($0, "AXValue") as? String ?? "") })
        else { return nil }
    }
    return button
}
guard AXUIElementPerformAction(button, "AXPress" as CFString) == .success else { fail("confirmation failed") }
