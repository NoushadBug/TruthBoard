# TruthBoard - Desktop Kanban for Claude Code

A desktop application for managing multiple Claude Code sessions with a Kanban board interface.

## Quick Start

### Build & Run (Development)

```bash
# Install Rust and Tauri CLI (if not already installed)
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh
cargo install tauri-cli

# Run the desktop app
cd src-tauri
cargo tauri dev
```

### Build Release

```bash
cd src-tauri
cargo tauri build
```

The built app will be in `src-tauri/target/release/bundle/`.

## Features

- **Kanban Board**: 4 columns (To Do, In Progress, Review, Done)
- **Drag & Drop**: Move tasks between columns
- **Session Management**: Start/stop Claude Code tmux sessions per task
- **Terminal Integration**: Open real terminal windows attached to sessions
- **VS Code Integration**: Open projects directly in VS Code
- **Persistent Storage**: Board state saved to JSON file
- **Native Performance**: Built with Tauri (Rust) + Web Technologies

## Project Structure

```
TruthBoard/
├── src-tauri/              # Rust backend (Tauri)
│   ├── src/lib.rs          # Main application logic
│   ├── Cargo.toml          # Rust dependencies
│   └── tauri.conf.json     # Tauri configuration
├── public/                 # Frontend assets
│   ├── index.html          # Main UI
│   ├── desktop.js          # Tauri API layer
│   ├── app.js              # Application logic
│   └── terminal.css        # Styling
├── data/                   # Persistent data
│   └── boards.json         # Board state
├── server.js               # Legacy web server (optional)
└── package.json            # Node.js dependencies (web version)
```

## Using the Desktop App

### Creating Boards

1. Click **+ BOARD** to create a new board
2. Click **+ PROJECT** to add projects to your board
3. Click **+ TASK** to create tasks for each project

### Managing Sessions

Each task card has controls:
- **▶ Start** - Creates a tmux session and starts Claude Code
- **⬛ Stop** - Kills the tmux session
- **📟 Terminal** - Opens a real terminal window attached to the session
- **📝 VS Code** - Opens the project in VS Code
- **🗑 Delete** - Removes the task

### Moving Tasks

Drag tasks between columns to update their status:
- **TODO** → **IN PROGRESS** → **REVIEW** → **DONE**

## tmux Sessions

Each task gets a unique tmux session named `truthboard-{task-id}`.

```bash
# List all TruthBoard sessions
tmux ls

# Attach to a session manually
tmux attach -t truthboard-task-1234567890

# Kill a session
tmux kill-session -t truthboard-task-1234567890
```

## System Requirements

- **Linux**: Zorin OS, Ubuntu, or similar
- **tmux**: Required for session management
- **Rust**: 1.77.2 or later
- **Node.js**: (Optional, for web version)

## Troubleshooting

### Sessions not starting

Make sure tmux is installed:
```bash
sudo apt install tmux
```

### Terminal won't open

The app tries these terminals in order:
- gnome-terminal
- konsole
- xfce4-terminal
- xterm

Install one of these if none are available.

### Data not persisting

Check that `data/boards.json` exists and is writable. The data directory is created automatically next to the app.

## License

MIT
