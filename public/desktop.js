// TruthBoard Desktop - Tauri Integration
// API layer that works with Tauri 2.x

// ============================================
// API CLIENT
// ============================================

const API = {
  async request(command, args = {}) {
    // Use the invoke function exposed by the Tauri module
    const invoke = window.__TAURI_INVOKE__;

    if (invoke) {
      // Use Tauri invoke
      try {
        console.log('Tauri invoke:', command, args);
        const result = await invoke(command, args);
        console.log('Tauri result:', result);
        return result;
      } catch (err) {
        console.error('Tauri error:', err);
        throw new Error(typeof err === 'string' ? err : err?.message || 'Unknown error');
      }
    } else {
      // Tauri not available
      console.error('Tauri invoke not found');
      throw new Error('Tauri API not available. Please use the desktop app.');
    }
  },

  // Boards
  async getBoards() { return await this.request('get_boards'); },
  async saveBoards(boards) { return await this.request('save_boards', { boards }); },
  async createBoard(name, description) { return await this.request('create_board', { name, description }); },
  async updateBoard(id, name) { return await this.request('update_board', { id, name }); },
  async deleteBoard(id) { return await this.request('delete_board', { id }); },

  // Projects
  async createProject(boardId, name, path) { return await this.request('create_project', { board_id: boardId, name, path }); },
  async updateProject(boardId, projectId, name, path) { return await this.request('update_project', { board_id: boardId, project_id: projectId, name, path }); },
  async deleteProject(boardId, projectId) { return await this.request('delete_project', { board_id: boardId, project_id: projectId }); },

  // Tasks
  async createTask(boardId, projectId, title, description) { return await this.request('create_task', { board_id: boardId, project_id: projectId, title, description }); },
  async updateTask(boardId, projectId, taskId, title, description, status) { return await this.request('update_task', { board_id: boardId, project_id: projectId, task_id: taskId, title, description, status }); },
  async deleteTask(boardId, projectId, taskId) { return await this.request('delete_task', { board_id: boardId, project_id: projectId, task_id: taskId }); },
  async moveTask(boardId, taskId, status, projectId) { return await this.request('move_task', { board_id: boardId, task_id: taskId, status, project_id: projectId }); },

  // Sessions
  async startSession(taskId, projectPath) { return await this.request('start_session', { task_id: taskId, project_path: projectPath }); },
  async stopSession(taskId) { return await this.request('stop_session', { task_id: taskId }); },
  async getSessionStatus(taskId) { return await this.request('get_session_status', { task_id: taskId }); },

  // Terminal & Editor
  async openTerminal(taskId, projectPath) { return await this.request('open_terminal', { task_id: taskId, project_path: projectPath }); },
  async openVSCode(projectPath) { return await this.request('open_vscode', { project_path: projectPath }); },

  // System
  async getSystemInfo() { return await this.request('get_system_info'); },
  async listDirectory(path) { return await this.request('list_directory', { path }); },
};

// Debug: log API ready
console.log('Desktop.js loaded. __TAURI_INVOKE__:', typeof window.__TAURI_INVOKE__);

// Export
if (typeof module !== 'undefined' && module.exports) {
  module.exports = { API };
}
