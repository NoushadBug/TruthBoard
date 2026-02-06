use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;
use std::process::Command;

// ============================================
// DATA MODELS
// ============================================

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Task {
    pub id: String,
    pub title: String,
    #[serde(rename = "description")]
    pub description: Option<String>,
    pub status: String,
    #[serde(rename = "sessionId")]
    pub session_id: Option<String>,
    #[serde(rename = "sessionRunning")]
    pub session_running: bool,
    #[serde(rename = "createdAt")]
    pub created_at: String,
    #[serde(rename = "projectName")]
    pub project_name: Option<String>,
    #[serde(rename = "projectPath")]
    pub project_path: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Project {
    pub id: String,
    pub name: String,
    pub path: String,
    pub tasks: Vec<Task>,
    #[serde(rename = "createdAt")]
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Board {
    pub id: String,
    pub name: String,
    pub projects: Vec<Project>,
    #[serde(rename = "createdAt")]
    pub created_at: String,
}

// ============================================
// UTILS
// ============================================

fn get_data_dir() -> PathBuf {
    // Try to find the data directory
    // First check relative to the app
    let mut path = std::env::current_dir().unwrap_or_else(|_| PathBuf::from("."));
    path.push("data");

    if !path.exists() {
        // Try parent directory (if running from src-tauri)
        path = std::env::current_dir().unwrap_or_else(|_| PathBuf::from("."));
        if path.ends_with("src-tauri") {
            path.pop();
            path.push("data");
        }
    }

    // Create if doesn't exist
    if !path.exists() {
        fs::create_dir_all(&path).ok();
    }

    path
}

fn get_boards_file() -> PathBuf {
    let mut path = get_data_dir();
    path.push("boards.json");
    path
}

fn is_session_running(task_id: &str) -> bool {
    let session_name = format!("truthboard-{}", task_id);
    Command::new("tmux")
        .args(["has-session", "-t", &session_name])
        .output()
        .map(|output| output.status.success())
        .unwrap_or(false)
}

// ============================================
// COMMANDS - Boards
// ============================================

#[tauri::command]
async fn get_boards() -> Result<Vec<Board>, String> {
    let boards_file = get_boards_file();

    if !boards_file.exists() {
        return Ok(vec![]);
    }

    fs::read_to_string(&boards_file)
        .map_err(|e| e.to_string())
        .and_then(|content| {
            serde_json::from_str::<Vec<Board>>(&content).map_err(|e| e.to_string())
        })
        .map(|mut boards| {
            // Update session status
            for board in &mut boards {
                for project in &mut board.projects {
                    for task in &mut project.tasks {
                        task.session_running = is_session_running(&task.id);
                    }
                }
            }
            boards
        })
}

#[tauri::command]
async fn save_boards(boards: Vec<Board>) -> Result<(), String> {
    let boards_file = get_boards_file();
    let json = serde_json::to_string_pretty(&boards).map_err(|e| e.to_string())?;
    fs::write(&boards_file, json).map_err(|e| e.to_string())
}

#[tauri::command]
async fn create_board(name: String, _description: Option<String>) -> Result<Board, String> {
    let mut boards = get_boards().await.unwrap_or_default();

    let new_board = Board {
        id: format!("board-{}", chrono_timestamp_ms()),
        name,
        projects: vec![],
        created_at: chrono_now(),
    };

    boards.push(new_board.clone());
    save_boards(boards).await?;
    Ok(new_board)
}

#[tauri::command]
async fn update_board(id: String, name: Option<String>) -> Result<Board, String> {
    let mut boards = get_boards().await?;
    let board = boards
        .iter_mut()
        .find(|b| b.id == id)
        .ok_or("Board not found")?;

    if let Some(name) = name {
        board.name = name;
    }

    let updated = board.clone();
    save_boards(boards).await?;
    Ok(updated)
}

#[tauri::command]
async fn delete_board(id: String) -> Result<(), String> {
    let mut boards = get_boards().await?;

    // Stop all sessions for this board
    if let Some(board) = boards.iter().find(|b| b.id == id) {
        for project in &board.projects {
            for task in &project.tasks {
                stop_session(task.id.clone()).await?;
            }
        }
    }

    boards.retain(|b| b.id != id);
    save_boards(boards).await?;
    Ok(())
}

// ============================================
// COMMANDS - Projects
// ============================================

#[tauri::command]
async fn create_project(
    board_id: String,
    name: String,
    path: String,
) -> Result<Project, String> {
    let mut boards = get_boards().await?;
    let board = boards
        .iter_mut()
        .find(|b| b.id == board_id)
        .ok_or("Board not found")?;

    // Validate path exists
    if !std::path::Path::new(&path).exists() {
        return Err("Path does not exist".to_string());
    }

    let new_project = Project {
        id: format!("proj-{}", chrono_timestamp_ms()),
        name,
        path,
        tasks: vec![],
        created_at: chrono_now(),
    };

    board.projects.push(new_project.clone());
    save_boards(boards).await?;
    Ok(new_project)
}

#[tauri::command]
async fn update_project(
    board_id: String,
    project_id: String,
    name: Option<String>,
    path: Option<String>,
) -> Result<Project, String> {
    let mut boards = get_boards().await?;
    let board = boards
        .iter_mut()
        .find(|b| b.id == board_id)
        .ok_or("Board not found")?;

    let project = board
        .projects
        .iter_mut()
        .find(|p| p.id == project_id)
        .ok_or("Project not found")?;

    if let Some(name) = name {
        project.name = name;
    }
    if let Some(path) = path {
        if !std::path::Path::new(&path).exists() {
            return Err("Path does not exist".to_string());
        }
        project.path = path;
    }

    let updated = project.clone();
    save_boards(boards).await?;
    Ok(updated)
}

#[tauri::command]
async fn delete_project(board_id: String, project_id: String) -> Result<(), String> {
    let mut boards = get_boards().await?;
    let board = boards
        .iter_mut()
        .find(|b| b.id == board_id)
        .ok_or("Board not found")?;

    // Stop all sessions for this project
    if let Some(project) = board.projects.iter().find(|p| p.id == project_id) {
        for task in &project.tasks {
            stop_session(task.id.clone()).await?;
        }
    }

    board.projects.retain(|p| p.id != project_id);
    save_boards(boards).await?;
    Ok(())
}

// ============================================
// COMMANDS - Tasks
// ============================================

#[tauri::command]
async fn create_task(
    board_id: String,
    project_id: String,
    title: String,
    description: Option<String>,
) -> Result<Task, String> {
    let mut boards = get_boards().await?;
    let board = boards
        .iter_mut()
        .find(|b| b.id == board_id)
        .ok_or("Board not found")?;

    let project = board
        .projects
        .iter_mut()
        .find(|p| p.id == project_id)
        .ok_or("Project not found")?;

    let new_task = Task {
        id: format!("task-{}", chrono_timestamp_ms()),
        title,
        description,
        status: "todo".to_string(),
        session_id: None,
        session_running: false,
        created_at: chrono_now(),
        project_name: Some(project.name.clone()),
        project_path: Some(project.path.clone()),
    };

    project.tasks.push(new_task.clone());
    save_boards(boards).await?;
    Ok(new_task)
}

#[tauri::command]
async fn update_task(
    board_id: String,
    project_id: String,
    task_id: String,
    title: Option<String>,
    description: Option<String>,
    status: Option<String>,
) -> Result<Task, String> {
    let mut boards = get_boards().await?;
    let board = boards
        .iter_mut()
        .find(|b| b.id == board_id)
        .ok_or("Board not found")?;

    let project = board
        .projects
        .iter_mut()
        .find(|p| p.id == project_id)
        .ok_or("Project not found")?;

    let task = project
        .tasks
        .iter_mut()
        .find(|t| t.id == task_id)
        .ok_or("Task not found")?;

    if let Some(title) = title {
        task.title = title;
    }
    if let Some(description) = description {
        task.description = Some(description);
    }
    if let Some(status) = status {
        task.status = status;
    }

    let updated = task.clone();
    save_boards(boards).await?;
    Ok(updated)
}

#[tauri::command]
async fn delete_task(board_id: String, project_id: String, task_id: String) -> Result<(), String> {
    let mut boards = get_boards().await?;
    let board = boards
        .iter_mut()
        .find(|b| b.id == board_id)
        .ok_or("Board not found")?;

    let project = board
        .projects
        .iter_mut()
        .find(|p| p.id == project_id)
        .ok_or("Project not found")?;

    // Stop session if running
    if let Some(task) = project.tasks.iter().find(|t| t.id == task_id) {
        stop_session(task.id.clone()).await?;
    }

    project.tasks.retain(|t| t.id != task_id);
    save_boards(boards).await?;
    Ok(())
}

#[tauri::command]
async fn move_task(
    board_id: String,
    task_id: String,
    status: String,
    project_id: Option<String>,
) -> Result<Task, String> {
    let mut boards = get_boards().await?;
    let board = boards
        .iter_mut()
        .find(|b| b.id == board_id)
        .ok_or("Board not found")?;

    // Find the task
    let mut found_task = None;
    let mut source_project_idx = None;
    let mut source_task_idx = None;

    for (p_idx, project) in board.projects.iter_mut().enumerate() {
        for (t_idx, task) in project.tasks.iter().enumerate() {
            if task.id == task_id {
                found_task = Some(task.clone());
                source_project_idx = Some(p_idx);
                source_task_idx = Some(t_idx);
                break;
            }
        }
        if found_task.is_some() {
            break;
        }
    }

    let mut task = found_task.ok_or("Task not found")?;

    // Update status
    task.status = status.clone();

    // Handle project move if needed
    if let Some(new_project_id) = project_id {
        if task.project_name.clone().unwrap_or_default() != new_project_id {
            // Remove from old project
            if let (Some(p_idx), Some(t_idx)) = (source_project_idx, source_task_idx) {
                board.projects[p_idx].tasks.remove(t_idx);
            }

            // Find new project
            let target_project = board
                .projects
                .iter_mut()
                .find(|p| p.id == new_project_id)
                .ok_or("Target project not found")?;

            // Update task project refs
            task.project_name = Some(target_project.name.clone());
            task.project_path = Some(target_project.path.clone());

            target_project.tasks.push(task.clone());
        } else {
            // Just update status in place
            if let (Some(p_idx), Some(t_idx)) = (source_project_idx, source_task_idx) {
                board.projects[p_idx].tasks[t_idx].status = status;
            }
        }
    } else {
        // Just update status in place
        if let (Some(p_idx), Some(t_idx)) = (source_project_idx, source_task_idx) {
            board.projects[p_idx].tasks[t_idx].status = status;
        }
    }

    save_boards(boards).await?;
    Ok(task)
}

// ============================================
// COMMANDS - Sessions
// ============================================

#[tauri::command]
async fn start_session(task_id: String, project_path: String) -> Result<(), String> {
    let session_name = format!("truthboard-{}", task_id);

    // Check if already running
    if is_session_running(&task_id) {
        return Err("Session already running".to_string());
    }

    // Validate path
    if !std::path::Path::new(&project_path).exists() {
        return Err("Project path does not exist".to_string());
    }

    // Kill existing session if any
    let _ = Command::new("tmux")
        .args(["kill-session", "-t", &session_name])
        .output();

    // Create new tmux session
    Command::new("tmux")
        .args([
            "new-session",
            "-d",
            "-s",
            &session_name,
            "-c",
            &project_path,
        ])
        .output()
        .map_err(|e| format!("Failed to create session: {}", e))?;

    // Start Claude Code in the session
    Command::new("tmux")
        .args(["send-keys", "-t", &session_name, "claude", "Enter"])
        .output()
        .ok();

    Ok(())
}

#[tauri::command]
async fn stop_session(task_id: String) -> Result<(), String> {
    let session_name = format!("truthboard-{}", task_id);
    Command::new("tmux")
        .args(["kill-session", "-t", &session_name])
        .output()
        .ok();
    Ok(())
}

#[tauri::command]
async fn get_session_status(task_id: String) -> Result<bool, String> {
    Ok(is_session_running(&task_id))
}

// ============================================
// COMMANDS - Terminal & Editor
// ============================================

#[tauri::command]
async fn open_terminal(task_id: String, _project_path: String) -> Result<String, String> {
    let session_name = format!("truthboard-{}", task_id);

    // Check if session is running
    if !is_session_running(&task_id) {
        return Err("Session not running. Start it first.".to_string());
    }

    // Detect terminal and open
    let terminals = vec!["gnome-terminal", "konsole", "xfce4-terminal", "xterm"];

    for term in terminals {
        if Command::new("which")
            .arg(term)
            .output()
            .map(|o| o.status.success())
            .unwrap_or(false)
        {
            let attach_cmd = format!("tmux attach-session -t {}", session_name);

            Command::new(term)
                .args(["--", "sh", "-c", &attach_cmd])
                .spawn()
                .map_err(|e| format!("Failed to open terminal: {}", e))?;

            return Ok(session_name);
        }
    }

    Err("No compatible terminal found".to_string())
}

#[tauri::command]
async fn open_vscode(project_path: String) -> Result<(), String> {
    if !std::path::Path::new(&project_path).exists() {
        return Err("Project path does not exist".to_string());
    }

    Command::new("code")
        .arg(&project_path)
        .spawn()
        .map_err(|e| format!("Failed to open VS Code: {}", e))?;

    Ok(())
}

// ============================================
// COMMANDS - System
// ============================================

#[tauri::command]
async fn get_system_info() -> Result<SystemInfo, String> {
    Ok(SystemInfo {
        home: dirs::home_dir()
            .map(|p| p.to_string_lossy().to_string())
            .unwrap_or_else(|| "/home".to_string()),
        user: std::env::var("USER").unwrap_or_else(|_| "user".to_string()),
        hostname: std::env::var("HOSTNAME")
            .or_else(|_| std::env::var("HOST"))
            .unwrap_or_else(|_| "localhost".to_string()),
    })
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SystemInfo {
    pub home: String,
    pub user: String,
    pub hostname: String,
}

#[tauri::command]
async fn list_directory(path: String) -> Result<Vec<DirEntry>, String> {
    let path_obj = std::path::Path::new(&path);

    if !path_obj.exists() {
        return Err("Path does not exist".to_string());
    }

    let entries = fs::read_dir(path_obj)
        .map_err(|e| e.to_string())?
        .filter_map(|entry| entry.ok())
        .filter(|entry| entry.path().is_dir())
        .map(|entry| DirEntry {
            name: entry.file_name().to_string_lossy().to_string(),
            full_path: entry.path().to_string_lossy().to_string(),
        })
        .collect();

    Ok(entries)
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DirEntry {
    pub name: String,
    pub full_path: String,
}

// ============================================
// HELPERS
// ============================================

fn chrono_now() -> String {
    use std::time::{SystemTime, UNIX_EPOCH};
    let duration = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default();
    let secs = duration.as_secs();
    format!("{}-{:02}-{:02}T{:02}:{:02}:{:02}.000Z",
        1970 + secs / 31536000,
        (secs % 31536000) / 2592000 + 1,
        (secs % 2592000) / 86400 + 1,
        (secs % 86400) / 3600,
        (secs % 3600) / 60,
        secs % 60,
    )
}

fn chrono_timestamp_ms() -> u64 {
    use std::time::{SystemTime, UNIX_EPOCH};
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}

// ============================================
// APP RUNNER
// ============================================

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            if cfg!(debug_assertions) {
                app.handle().plugin(
                    tauri_plugin_log::Builder::default()
                        .level(log::LevelFilter::Info)
                        .build(),
                )?;
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            // Boards
            get_boards,
            save_boards,
            create_board,
            update_board,
            delete_board,
            // Projects
            create_project,
            update_project,
            delete_project,
            // Tasks
            create_task,
            update_task,
            delete_task,
            move_task,
            // Sessions
            start_session,
            stop_session,
            get_session_status,
            // Terminal & Editor
            open_terminal,
            open_vscode,
            // System
            get_system_info,
            list_directory,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
