using System;
using System.Diagnostics;
using System.IO;
using System.Threading.Tasks;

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
            RedirectStandardInput = true,
            RedirectStandardOutput = true,
            RedirectStandardError = true
        };
        start.EnvironmentVariables["CODEX_CA_CERTIFICATE"] = Path.Combine(root, "tls", "ca-cert.pem");

        using (var codex = Process.Start(start))
        {
            Task stdin = ForwardInput(codex.StandardInput.BaseStream);
            Task stdout = codex.StandardOutput.BaseStream.CopyToAsync(Console.OpenStandardOutput());
            Task stderr = codex.StandardError.BaseStream.CopyToAsync(Console.OpenStandardError());
            codex.WaitForExit();
            Task.WaitAll(stdout, stderr);
            // The parent can keep its stdin pipe open after Codex exits.
            if (stdin.IsFaulted) stdin.GetAwaiter().GetResult();
            return codex.ExitCode;
        }
    }

    private static async Task ForwardInput(Stream destination)
    {
        using (destination)
        {
            try
            {
                using (Stream input = Console.OpenStandardInput())
                {
                    var buffer = new byte[4096];
                    int length;
                    while ((length = await input.ReadAsync(buffer, 0, buffer.Length)) != 0)
                    {
                        // Each JSON-RPC packet can be smaller than the Process pipe buffer.
                        await destination.WriteAsync(buffer, 0, length);
                        await destination.FlushAsync();
                    }
                }
            }
            catch (IOException)
            {
                // App-server may close stdin before the parent closes its pipe.
            }
        }
    }
}
