# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

TruthBoard is a fleet dashboard for managing multiple Claude Code instances. It provides a kanban-style interface for organizing tasks, with built-in tmux session management, terminal streaming via WebSocket, file editing via Monaco editor, and live server capabilities.

## Development Commands

- `npm start` - Start the Express server on port 3000 (runs server.js)
- `npm run dev` - Same as npm start

The server runs on `http://0.0.0.0:3000` by default.

## Architecture

### Backend (server.js)

**Core Technologies:** Express.js, WebSocket (ws), node-pty, tmux

**Key Components:**

1. **Data Management** - Boards stored in `data/boards.json` with session persistence
   - `loadBoards()` / `saveBoards()` - Handle board CRUD with automatic migration for legacy data
   - Session info includes `sessionName`, `sessionPid`, `sessionStartedAt`, `lastActivity`

2. **Session Management via tmux**
   - Each task gets a tmux session named `truthB-{taskId}`
   - `startSession()` creates tmux session, optionally starts AI agent, sends task prompt
   - `stopSession()` kills tmux session
   - Supported AI executors: CLAUDE_CODE, AMP, GEMINI, CODEX, OPENCODE, CURSOR_AGENT, QWEN_CODE, COPILOT, DROID

3. **Terminal Streaming (WebSocket)**
   - Route: `ws://host:3000/terminal?taskId=<taskId>`
   - Uses `node-pty` to spawn `tmux attach-session` for interactive terminal access
   - Two-way communication: sends pty output to browser, forwards user input to pty
   - Supports terminal resize via WebSocket messages

4. **File Operations API**
   - `/api/files/read`, `/api/files/write`, `/api/files/list`, `/api/files/create`, `/api/files/delete`, `/api/files/rename`
   - Used by Monaco editor for file browser and editing

5. **Live Server Management**
   - Starts Python HTTP server on ports 5500+ for live preview
   - Tracks running servers in memory Map, persists info to task data
   - `/api/live-server/start` with optional `startFile` parameter

### Frontend (public/)

**Structure:**
- `index.html` - Main HTML with Bulma CSS, neobrutalism styling
- `api.js` - Fetch-based API client (no Socket.io)
- `app.js` - Main application logic

**Key Patterns:**

1. **State Management** - Global `state` object holds boards, currentBoard, monaco, xterm, taskDetail
   - DOM element cache (`domCache`) for performance optimization
   - `DEBUG` flag for console output control

2. **Modal System** - Open/close via `openModal(id)` / `closeModal(id)`
   - Special handling for Monaco modal layout triggering
   - Resource cleanup on close (WebSocket, terminal disposal, Monaco disposal)

3. **Drag & Drop** - Uses SortableJS for kanban column task reordering
   - Each column gets a Sortable instance stored in `el._sortable`
   - Cleanup required when switching boards

4. **Monaco Editor** - Loaded on-demand from CDN
   - Tree-view file browser with folder expansion
   - Path handling: always uses absolute paths
   - File operations: create, rename, delete with API calls

5. **xterm.js Terminal** - Loaded as ES module from esm.sh
   - Interactive terminal via WebSocket connection
   - Paste support, interrupt (Ctrl+C), resize handling

## Important Implementation Details

### Session Names
All tmux sessions follow the pattern `truthB-{taskId}`. This is critical for:
- Session detection via `isSessionRunning()`
- Terminal attachment via `createTmuxPty()`
- Session cleanup

### Data Migration
The `loadBoards()` function handles migrations:
- String columns → Object columns with `{id, name, color}`
- Missing `aiAgent` config → Adds default config
- Missing `sessionInfo` → Initializes with sessionName pattern

### Terminal Font Configuration
xterm.js fonts are explicitly set to 'Cascadia Code' via CSS rules to prevent rendering issues. DO NOT modify the `.xterm` font styles.

### Path Handling
- Project paths stored as absolute paths
- File browser converts to relative paths for display but stores absolute paths
- Monaco file operations always use absolute paths

### Resource Cleanup
Frontend implements aggressive cleanup:
- Sortable instances destroyed when switching boards
- Monaco editor disposed on modal close
- WebSocket closed on task detail modal close
- xterm terminal disposed on modal close
- All intervals cleared on page unload

### CORS Configuration
Express has CORS enabled for all routes. The frontend makes same-origin requests to `/api/*`.

### Folder Picker
Uses native Linux dialogs (zenity/kdialog/yad) via server-side `/api/folder/pick` endpoint.

## Testing Terminal Streaming

To test the WebSocket terminal:
1. Create a board → project → task
2. Start session (creates tmux session)
3. Click "Terminal" button to attach interactive terminal
4. Verify bidirectional communication works

## Testing Live Server

1. Open Monaco editor for a task
2. Click "LIVE SERVER" button
3. Verify Python HTTP server starts on port 5500+
4. Check that browser opens new tab with correct URL
5. For file-specific URLs (e.g., index.html), verify path is correctly appended

## Common Issues

**Sortable not defined:** Ensure SortableJS CDN is loaded before app.js runs.

**Monaco layout issues:** The `initMonacoEditor()` function has retry logic (max 10 retries) for waiting for container dimensions.

**Terminal not connecting:** Check that tmux session is actually running via `tmux ls`. Session name must match `truthB-{taskId}` pattern.

**Live server port conflicts:** Server scans ports 5500-65535 for available ports using `lsof` or `netstat`.
