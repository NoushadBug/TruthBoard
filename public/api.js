// TruthBoard API - Fetch-based client for web-only architecture
const API = {
  baseUrl: window.location.origin,
  defaultTimeout: 30000, // 30 seconds default timeout

  async request(endpoint, options = {}) {
    const url = `${this.baseUrl}${endpoint}`;
    const timeout = options.timeout || this.defaultTimeout;

    // Create abort controller for timeout handling
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeout);

    const config = {
      headers: {
        'Content-Type': 'application/json',
        ...options.headers
      },
      ...options,
      signal: controller.signal
    };

    try {
      const response = await fetch(url, config);
      clearTimeout(timeoutId);

      // Handle non-JSON responses (e.g., 404 might return HTML)
      const contentType = response.headers.get('content-type');
      let data;

      if (contentType && contentType.includes('application/json')) {
        data = await response.json();
      } else {
        const text = await response.text();
        data = { error: text || `HTTP ${response.status}` };
      }

      if (!response.ok) {
        throw new Error(data.error || `HTTP ${response.status}`);
      }

      return data;
    } catch (err) {
      if (err.name === 'AbortError') {
        throw new Error('Request timeout. Please check your connection.');
      }
      console.error('API error:', err);
      throw err;
    }
  },

  // Boards
  getBoards() { return this.request('/api/boards'); },
  getBoard(id) { return this.request(`/api/boards/${id}`); },
  createBoard(name, description) {
    return this.request('/api/boards', {
      method: 'POST',
      body: JSON.stringify({ name, description })
    });
  },
  updateBoard(id, name, description, columns, projects) {
    return this.request(`/api/boards/${id}`, {
      method: 'PUT',
      body: JSON.stringify({ name, description, columns, projects })
    });
  },
  deleteBoard(id) {
    return this.request(`/api/boards/${id}`, { method: 'DELETE' });
  },

  // Projects
  createProject(boardId, name, path) {
    return this.request(`/api/boards/${boardId}/projects`, {
      method: 'POST',
      body: JSON.stringify({ name, path })
    });
  },
  updateProject(boardId, projectId, name, path) {
    return this.request(`/api/boards/${boardId}/projects/${projectId}`, {
      method: 'PUT',
      body: JSON.stringify({ name, path })
    });
  },
  deleteProject(boardId, projectId) {
    return this.request(`/api/boards/${boardId}/projects/${projectId}`, { method: 'DELETE' });
  },

  // Tasks
  createTask(boardId, projectId, title, description, aiAgent, attachments = [], priority = null) {
    return this.request(`/api/boards/${boardId}/projects/${projectId}/tasks`, {
      method: 'POST',
      body: JSON.stringify({ title, description, aiAgent, attachments, priority })
    });
  },
  updateTask(boardId, projectId, taskId, title, description, status, aiAgent, attachments = null, priority = null) {
    const body = { title, description, status, aiAgent, priority };
    if (attachments !== null) {
      body.attachments = attachments;
    }
    return this.request(`/api/boards/${boardId}/projects/${projectId}/tasks/${taskId}`, {
      method: 'PUT',
      body: JSON.stringify(body)
    });
  },
  deleteTask(boardId, projectId, taskId) {
    return this.request(`/api/boards/${boardId}/projects/${projectId}/tasks/${taskId}`, { method: 'DELETE' });
  },
  moveTask(boardId, taskId, status, projectId, columnOrder = null) {
    return this.request(`/api/boards/${boardId}/tasks/${taskId}/move`, {
      method: 'POST',
      body: JSON.stringify({ status, projectId, columnOrder })
    });
  },

  // Sessions
  startSession(taskId, projectPath, aiAgent, taskTitle, taskDescription, taskAttachments = []) {
    return this.request('/api/sessions/start', {
      method: 'POST',
      body: JSON.stringify({ taskId, projectPath, aiAgent, taskTitle, taskDescription, taskAttachments })
    });
  },
  stopSession(taskId) {
    return this.request('/api/sessions/stop', {
      method: 'POST',
      body: JSON.stringify({ taskId })
    });
  },
  getSessionStatus(taskId) {
    return this.request(`/api/sessions/${taskId}/status`);
  },
  getTaskLogs(taskId) {
    return this.request(`/api/sessions/${taskId}/logs`);
  },
  getTaskInfo(taskId) {
    return this.request(`/api/tasks/${taskId}/info`);
  },
  sendCommandToSession(taskId, command) {
    return this.request(`/api/sessions/${taskId}/send`, {
      method: 'POST',
      body: JSON.stringify({ command })
    });
  },
  interruptSession(taskId) {
    return this.request(`/api/sessions/${taskId}/interrupt`, {
      method: 'POST'
    });
  },
  pasteToSession(taskId, text, type = 'text') {
    return this.request(`/api/sessions/${taskId}/paste`, {
      method: 'POST',
      body: JSON.stringify({ text, type })
    });
  },

  // Terminal & Editor
  openTerminal(taskId, projectPath) {
    return this.request('/api/terminal/attach', {
      method: 'POST',
      body: JSON.stringify({ taskId, projectPath })
    });
  },
  openVSCode(projectPath) {
    return this.request('/api/vscode/open', {
      method: 'POST',
      body: JSON.stringify({ projectPath })
    });
  },

  // File operations (for Monaco editor)
  readFile(filePath) {
    return this.request(`/api/files/read?path=${encodeURIComponent(filePath)}`);
  },
  writeFile(filePath, content) {
    return this.request('/api/files/write', {
      method: 'POST',
      body: JSON.stringify({ path: filePath, content })
    });
  },
  listFiles(dirPath) {
    return this.request(`/api/files/list?path=${encodeURIComponent(dirPath)}`);
  },
  createFile(filePath, content) {
    return this.request('/api/files/create', {
      method: 'POST',
      body: JSON.stringify({ path: filePath, type: 'file', content })
    });
  },
  createFolder(dirPath) {
    return this.request('/api/files/create', {
      method: 'POST',
      body: JSON.stringify({ path: dirPath, type: 'directory' })
    });
  },
  deleteFile(filePath) {
    return this.request('/api/files/delete', {
      method: 'DELETE',
      body: JSON.stringify({ path: filePath })
    });
  },
  renameFile(oldPath, newPath) {
    return this.request('/api/files/rename', {
      method: 'POST',
      body: JSON.stringify({ oldPath, newPath })
    });
  },

  // System
  getSystemInfo() {
    return this.request('/api/system/info');
  },
  listDirectory(path) {
    return this.request(`/api/folder/list?path=${encodeURIComponent(path)}`);
  },
  pickFolder() {
    return this.request('/api/folder/pick');
  },
  pickFile() {
    return this.request('/api/file/pick');
  },
  validateFolder(path) {
    return this.request(`/api/folder/validate?path=${encodeURIComponent(path)}`);
  },

  // Live Server
  startLiveServer(taskId, projectPath, startFile = null) {
    return this.request('/api/live-server/start', {
      method: 'POST',
      body: JSON.stringify({ taskId, projectPath, startFile })
    });
  },
  stopLiveServer(taskId) {
    return this.request('/api/live-server/stop', {
      method: 'POST',
      body: JSON.stringify({ taskId })
    });
  },
  getLiveServerStatus(taskId) {
    return this.request(`/api/live-server/${taskId}/status`);
  },

  // Attachments
  uploadAttachment(imageData, taskId) {
    return this.request('/api/attachments/upload', {
      method: 'POST',
      body: JSON.stringify({ image: imageData, taskId })
    });
  },
  deleteAttachment(filename) {
    return this.request(`/api/attachments/file/${filename}`, {
      method: 'DELETE'
    });
  }
};
