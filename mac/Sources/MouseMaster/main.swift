import AgentCore

// One executable, two roles: launchd starts it with --agent at login (the background agent
// that owns the mice); without it, it is the window.
if CommandLine.arguments.contains("--agent") {
    AgentMain.run()
} else {
    WindowApp.run()
}
