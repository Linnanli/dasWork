using System;
using System.Diagnostics;
using System.IO;

// Windows E2E launches the pinned app-server with its ephemeral loopback CA.
// Keep the original Windows command line intact, including Codex's TOML overrides.
internal static class WindowsCodexLauncher
{
    private static int Main()
    {
        string root = AppDomain.CurrentDomain.BaseDirectory;
        string executable = File.ReadAllText(Path.Combine(root, "native-cli-path.txt"));
        string commandLine = Environment.CommandLine;
        int argumentStart = commandLine.StartsWith("\"", StringComparison.Ordinal)
            ? commandLine.IndexOf('"', 1) + 1
            : commandLine.IndexOfAny(new[] { ' ', '\t' });
        string arguments = argumentStart < 0 ? "" : commandLine.Substring(argumentStart).TrimStart();
        var start = new ProcessStartInfo(executable, arguments)
        {
            UseShellExecute = false,
            CreateNoWindow = true,
            // Redirecting one stream makes Process.Start explicitly pass the
            // other standard handles through to the child. Keep JSON-RPC on
            // the inherited pipes so no text writer or buffer touches it.
            RedirectStandardError = true
        };
        start.EnvironmentVariables["CODEX_CA_CERTIFICATE"] = Path.Combine(root, "tls", "ca-cert.pem");

        using (var codex = Process.Start(start))
        {
            codex.StandardError.BaseStream.CopyTo(Console.OpenStandardError());
            codex.WaitForExit();
            return codex.ExitCode;
        }
    }
}
