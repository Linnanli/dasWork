# Primary Runtime capability state

Main publishes `load_workspace_dependencies` for a local execution context when
the product and app-server feature gates permit it. The native dynamic tool and
the optional MCP/Pipe bridge use the same tool registry. A new thread captures
its tool set at creation and keeps that snapshot on resume.

Each invocation checks the active package once. A healthy package returns only
verified tools, managed libraries, and font paths. The result supplies a
recoverable status while the Runtime is missing, installing, or unhealthy.
Ordinary chat stays available in those states.

File activation and Skill readiness have independent lifecycles. The current
package is available to the loader and OfficeCLI preview after file verification.
Main emits the `officecli` Skill hint after the coordinator verifies its
marketplace and Skill and reloads the catalog for the current app-server
instance. Plugin Center shows pending repair when that synchronization fails.
A local retry uses the current verified package.
