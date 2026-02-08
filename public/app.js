// TruthBoard - Web-Only Version with Traditional Event Listeners
// State management with Petite-Vue for reactive rendering only

// Debug mode - set to false to reduce console output
const DEBUG = false;

// DOM element cache for frequently accessed elements (performance optimization)
const domCache = {
  get: function (id) {
    if (!this._cache) this._cache = {};
    if (!this._cache[id]) {
      this._cache[id] = document.getElementById(id);
    }
    return this._cache[id];
  },
  clear: function () {
    this._cache = {};
  }
};

function debugLog(...args) {
  if (DEBUG) console.log(...args);
}

function debugError(...args) {
  if (DEBUG) console.error(...args);
}

// AI Agent configuration presets
const AI_EXECUTORS = [
  { value: 'CLAUDE_CODE', label: 'Claude Code' },
  { value: 'AMP', label: 'AMP' },
  { value: 'GEMINI', label: 'Gemini' },
  { value: 'CODEX', label: 'Codex' },
  { value: 'OPENCODE', label: 'OpenCode' },
  { value: 'CURSOR_AGENT', label: 'Cursor Agent' },
  { value: 'QWEN_CODE', label: 'QWen Code' },
  { value: 'COPILOT', label: 'Copilot' },
  { value: 'DROID', label: 'Droid' }
];

const defaultAIConfig = {
  autoStart: true,
  executor: 'CLAUDE_CODE',
  shellOnly: false
};

// Global state
const state = {
  boards: [],
  currentBoard: null,
  systemInfo: { home: '/home', user: 'user', hostname: 'localhost' },
  mobileMenuOpen: false,
  monaco: {
    loaded: false,
    loading: false,
    currentFile: null,
    editor: null,
    projectPath: '',
    currentPath: '',
    taskId: null,
    liveServerRunning: false,
    liveServerUrl: null,
    liveServerInterval: null,
    files: [],
    fileTree: {},
    expandedFolders: new Set(),
    fileSearch: ''
  },
  taskDetail: {
    taskId: null,
    task: null,
    activeTab: 'details',
    updateInterval: null
  },
  xterm: {
    loaded: false,
    loading: false,
    terminal: null,
    ws: null,
    taskId: null,
    isConnected: false
  }
};

// Format file size
function formatFileSize(bytes) {
  if (!bytes) return '';
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
  if (bytes < 1024 * 1024 * 1024) return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
  return (bytes / (1024 * 1024 * 1024)).toFixed(1) + ' GB';
}

// Toast notification
function showToast(message, type = 'info') {
  const toast = document.getElementById('toast');
  if (!toast) return;
  toast.textContent = message;
  toast.className = `notification is-${type}`;
  toast.classList.add('is-active');
  setTimeout(() => toast.classList.remove('is-active'), 3000);
}

// Modal helpers
function openModal(id) {
  const modal = document.getElementById(id);
  if (modal) {
    modal.classList.add('is-active');

    // Special handling for Monaco modal - ensure editor layout after modal is visible
    if (id === 'modal-monaco' && state.monaco.editor) {
      console.log('[MODAL] Monaco modal opened, triggering layout');
      // Multiple attempts with increasing delays to ensure layout happens
      setTimeout(() => {
        const container = document.getElementById('monaco-container');
        if (container && container.offsetWidth > 0 && container.offsetHeight > 0) {
          try {
            state.monaco.editor.layout();
            console.log('[MODAL] Monaco layout successful (first attempt)');
          } catch (e) {
            console.error('[MODAL] Monaco layout failed:', e);
            setTimeout(() => {
              try {
                state.monaco.editor.layout();
                console.log('[MODAL] Monaco layout successful (second attempt)');
              } catch (e2) {
                console.error('[MODAL] Monaco layout failed twice:', e2);
              }
            }, 200);
          }
        } else {
          console.log('[MODAL] Container not ready, waiting...');
          setTimeout(() => {
            if (state.monaco.editor) {
              try {
                state.monaco.editor.layout();
                console.log('[MODAL] Monaco layout successful (delayed attempt)');
              } catch (e) {
                console.error('[MODAL] Monaco layout failed (delayed):', e);
              }
            }
          }, 200);
        }
      }, 50);
    }
  }
}

function closeModal(id) {
  const modal = document.getElementById(id);
  if (modal) modal.classList.remove('is-active');

  // Clean up live server polling when closing Monaco modal
  if (id === 'modal-monaco' || id === 'monaco') {
    stopLiveServerPolling();
  }

  // Clean up task detail interval when closing task detail modal
  if (id === 'modal-task-detail') {
    if (state.taskDetail.updateInterval) {
      clearInterval(state.taskDetail.updateInterval);
      state.taskDetail.updateInterval = null;
    }
    state.taskDetail.taskId = null;
    state.taskDetail.task = null;
    state.taskDetail.activeTab = 'details';

    // Close WebSocket connection
    if (state.xterm.ws) {
      state.xterm.ws.close();
      state.xterm.ws = null;
    }
    state.xterm.isConnected = false;
    state.xterm.taskId = null;

    // Dispose xterm terminal to free memory
    if (state.xterm.terminal) {
      state.xterm.terminal.dispose();
      state.xterm.terminal = null;
    }

    // Remove resize listener to free memory
    if (state.xterm.resizeHandler) {
      window.removeEventListener('resize', state.xterm.resizeHandler);
      state.xterm.resizeHandler = null;
    }
    if (state.xterm.fitAddon) {
      state.xterm.fitAddon = null;
    }

    // Clear the terminal container HTML
    const container = document.getElementById('terminal-container');
    if (container) {
      container.innerHTML = '';
    }
  }

  // Clean up Monaco when closing Monaco modal to free memory
  if (id === 'modal-monaco') {
    if (state.monaco.editor) {
      try {
        state.monaco.editor.dispose();
      } catch (e) {
        console.error('[MONACO] Error disposing editor:', e);
      }
      state.monaco.editor = null;
    }
    // Clear Monaco container HTML to ensure clean state for next open
    const container = document.getElementById('monaco-container');
    if (container) {
      container.innerHTML = '';
      // Reset any retry counters
      delete container._initRetries;
      delete container._monacoRetries;
    }
    // Clear Monaco state to free memory
    state.monaco.currentFile = null;
    state.monaco.files = [];
    state.monaco.fileTree = {};
    state.monaco.expandedFolders.clear();
  }
}

// Board operations
async function loadBoards() {
  try {
    state.boards = await API.getBoards();
    renderBoardSelector();
    if (!state.currentBoard && state.boards.length > 0) {
      await selectBoard(state.boards[0].id);
    }
  } catch (err) {
    debugError('Failed to load boards:', err);
  }
}

function renderBoardSelector() {
  const sel = document.getElementById('boardSelector');
  if (!sel) return;
  sel.innerHTML = '<option value="">Select a board...</option>' +
    state.boards.map(b => `<option value="${b.id}">${b.name}</option>`).join('');
  if (state.currentBoard) sel.value = state.currentBoard.id;
}

async function selectBoard(boardId) {
  if (!boardId) {
    state.currentBoard = null;
    renderBoardView();
    return;
  }
  try {
    // Clean up previous board resources
    if (state.currentBoard) {
      // Clear sortable instances from previous board
      const columns = state.currentBoard?.columns || [];
      columns.forEach(col => {
        const el = document.getElementById(col.id);
        if (el && el._sortable) {
          el._sortable.destroy();
          el._sortable = null;
        }
      });
    }

    const all = await API.getBoards();
    state.currentBoard = all.find(b => b.id === boardId);
    renderBoardSelector();
    renderBoardView();
    // Wait for DOM to update before initializing drag drop
    requestAnimationFrame(() => initDragDrop());
  } catch (err) {
    debugError('Failed to select board:', err);
  }
}

async function createBoard() {
  const input = document.getElementById('newBoardName');
  const name = input?.value?.trim();
  if (!name) {
    showToast('Please enter a board name', 'warning');
    return;
  }
  try {
    const board = await API.createBoard(name, '');
    state.boards.push(board);
    if (input) input.value = '';
    closeModal('modal-board');
    await selectBoard(board.id);
    showToast('Board created!', 'success');
  } catch (err) {
    showToast(err.toString(), 'danger');
  }
}

// Edit board - open modal
window.openEditBoardModal = function () {
  if (!state.currentBoard) {
    showToast('No board selected', 'warning');
    return;
  }

  document.getElementById('editBoardId').value = state.currentBoard.id;
  document.getElementById('editBoardName').value = state.currentBoard.name;

  // Populate board selector for transfer
  const transferSelect = document.getElementById('transferBoardSelect');
  transferSelect.innerHTML = '<option value="">SELECT BOARD...</option>' +
    state.boards
      .filter(b => b.id !== state.currentBoard.id)
      .map(b => `<option value="${b.id}">${b.name}</option>`)
      .join('');

  // Render tasks for individual transfer
  renderBoardTasksList();

  openModal('modal-edit-board');
};

// Render tasks list for transfer
function renderBoardTasksList() {
  const container = document.getElementById('boardTasksList');
  if (!container || !state.currentBoard) return;

  const allTasks = [];
  state.currentBoard.projects?.forEach(proj => {
    proj.tasks.forEach(task => {
      allTasks.push({ ...task, projectName: proj.name, projectId: proj.id });
    });
  });

  if (allTasks.length === 0) {
    container.innerHTML = '<p class="text-muted has-text-centered">NO TASKS IN THIS BOARD</p>';
    return;
  }

  container.innerHTML = allTasks.map(task => `
    <div class="mb-2" style="display: flex; align-items: center; gap: 0.5rem;">
      <span style="flex: 1; font-size: 0.875rem;">${task.title} <span class="text-muted">(${task.projectName})</span></span>
      <select class="select is-small" style="width: auto;" onchange="transferTask('${task.id}', '${task.projectId}', this.value)">
        <option value="">KEEP</option>
        ${state.boards.filter(b => b.id !== state.currentBoard.id).map(b =>
    `<option value="${b.id}">${b.name}</option>`
  ).join('')}
      </select>
    </div>
  `).join('');
}

// Transfer single task to another board
window.transferTask = async function (taskId, fromProjectId, toBoardId) {
  if (!toBoardId) return;

  if (!confirm('Transfer this task to another board?')) {
    // Reset select
    event.target.value = '';
    return;
  }

  try {
    // First, we need to find or create a project in the target board
    const targetBoard = await API.getBoard(toBoardId);
    const fromProject = state.currentBoard.projects.find(p => p.id === fromProjectId);
    const task = fromProject.tasks.find(t => t.id === taskId);

    // Find or create project with same path in target board
    let targetProject = targetBoard.projects.find(p => p.path === fromProject.path);
    if (!targetProject) {
      targetProject = await API.createProject(toBoardId, fromProject.name, fromProject.path);
    }

    // Transfer the task
    await API.createTask(toBoardId, targetProject.id, task.title, task.description || '', task.status);
    await API.deleteTask(state.currentBoard.id, fromProjectId, taskId);

    showToast('Task transferred!', 'success');
    await selectBoard(state.currentBoard.id);
    renderBoardTasksList();
  } catch (err) {
    showToast(err.toString(), 'danger');
  }
};

// Save board edits
window.saveBoardEdit = async function () {
  const boardId = document.getElementById('editBoardId').value;
  const newName = document.getElementById('editBoardName').value.trim();
  const transferToBoardId = document.getElementById('transferBoardSelect').value;

  if (!newName) {
    showToast('Board name is required', 'warning');
    return;
  }

  try {
    // Update board name
    await API.updateBoard(boardId, newName);

    // Transfer all tasks if a board is selected
    if (transferToBoardId) {
      if (!confirm(`Transfer all tasks from "${newName}" to the selected board? This will move ALL tasks.`)) {
        return;
      }

      const allProjects = [...(state.currentBoard.projects || [])];
      for (const project of allProjects) {
        const allTasks = [...(project.tasks || [])];
        for (const task of allTasks) {
          await transferTask(task.id, project.id, transferToBoardId);
        }
      }
      showToast('Board updated and tasks transferred!', 'success');
    } else {
      showToast('Board updated!', 'success');
    }

    closeModal('modal-edit-board');
    await loadBoards();
  } catch (err) {
    showToast(err.toString(), 'danger');
  }
};

// Render the board view
function renderBoardView() {
  const container = document.getElementById('boardView');
  if (!container) return;

  // Clear existing content to free memory
  container.innerHTML = '';

  if (!state.currentBoard) {
    container.innerHTML = '<div class="section"><div class="content has-text-centered"><p class="text-muted">Select or create a board to get started</p></div></div>';
    return;
  }

  // Calculate stats for each column
  const columnStats = {};
  let totalTasks = 0;
  let sessionsCount = 0;

  // Initialize column stats
  (state.currentBoard.columns || [
    { id: 'todo', name: 'To Do', color: 'antiquewhite' },
    { id: 'inprogress', name: 'In Progress', color: 'aqua' },
    { id: 'done', name: 'Done', color: 'darkseagreen' }
  ]).forEach(col => {
    columnStats[col.id] = 0;
  });

  // Count tasks per column
  state.currentBoard.projects?.forEach(proj => {
    proj.tasks.forEach(task => {
      totalTasks++;
      if (columnStats.hasOwnProperty(task.status)) {
        columnStats[task.status]++;
      }
      if (task.sessionRunning) sessionsCount++;
    });
  });

  const columns = state.currentBoard.columns || [
    { id: 'todo', name: 'To Do', color: 'antiquewhite' },
    { id: 'inprogress', name: 'In Progress', color: 'aqua' },
    { id: 'done', name: 'Done', color: 'darkseagreen' }
  ];

  // Generate column stats HTML
  const columnStatsHtml = columns.map(col => `
    <div class="tags has-addons ml-2">
      <span class="tag is-dark">${col.name}</span>
      <span class="tag is-info">${columnStats[col.id] || 0}</span>
    </div>
  `).join('');

  container.innerHTML = `
    <div class="level mb-4">
      <div class="level-left">
        <div class="level-item">
          <div class="tags has-addons">
            <span class="tag is-dark">Tasks</span>
            <span class="tag is-info">${totalTasks}</span>
          </div>
          ${columnStatsHtml}
          ${sessionsCount > 0 ? `<div class="tags has-addons ml-2"><span class="tag is-dark">Sessions</span><span class="tag is-accent">${sessionsCount}</span></div>` : ''}
        </div>
      </div>
      <div class="level-right">
        <button id="openTaskModal" class="button is-small is-accent" onclick="openAddTaskModal()">
          <span class="button-icon-text">
            <i class="bx bx-plus"></i>
            <span>ADD TASK</span>
          </span>
        </button>
      </div>
    </div>
    <div class="columns">
      ${columns.map((col, index) => renderColumn(col.id, col.name, col.color, columns.length, index)).join('')}
    </div>
  `;

  // Attach event listeners to buttons
  attachTaskButtonListeners();
}

function renderColumn(status, title, color, totalColumns, index) {
  const tasks = getTasksByStatus(status);
  const count = tasks.length;

  // Calculate column width based on total columns
  // Bulma has 12 column grid, so we divide 12 by total columns
  const columnWidth = Math.floor(12 / totalColumns);

  return `
    <div class="column is-${columnWidth}">
      <div class="card">
        <div class="column-header" style="background: ${color};">
          <span>${title}</span>
          <span class="count">${count}</span>
        </div>
        <div class="card-content p-2" id="${status}" style="min-height: 200px; max-height: calc(100vh - 280px); overflow-y: auto;">
          ${tasks.map(task => renderTaskCard(task)).join('')}
        </div>
      </div>
    </div>
  `;
}

function renderTaskCard(task) {
  const statusColor = task.status === 'done' ? 'text-success' : task.status === 'inprogress' ? 'text-warning' : 'text-info';
  return `
    <div class="task-card" data-task-id="${task.id}" draggable="true">
      <div class="card-content" onclick="handleTaskCardClick(event, '${task.id}')">
        <div style="display: flex; justify-content: space-between; align-items: flex-start; gap: 0.5rem;">
          <p class="title is-6 ${statusColor} mb-1" style="margin-bottom: 0.25rem; flex: 1;">${task.title}</p>
          <p class="subtitle is-7 text-muted" style="margin-bottom: 0.25rem;">${task.projectName}</p>
        </div>
        ${task.description ? `<p class="text-secondary is-size-7 mb-2" style="margin-bottom: 0.5rem; margin-top: 0.5rem;">${task.description.substring(0, 100)}${task.description.length > 100 ? '...' : ''}</p>` : ''}
        ${task.sessionRunning ? '<span class="status-tag running"><i class="bx bx-loader-alt bx-spin" style="margin-right: 4px;"></i>Session Running</span>' : ''}
      </div>
      <footer class="card-footer">
        <div class="task-actions-container">
          <div class="task-actions-main">
            <button class="task-action-btn" onclick="event.stopPropagation(); handleTaskAction('${task.id}', 'start')" title="Start">
              <i class="bx bx-play"></i>
            </button>
            <button class="task-action-btn" onclick="event.stopPropagation(); handleTaskAction('${task.id}', 'stop')" title="Stop">
              <i class="bx bx-stop"></i>
            </button>
            <button class="task-action-btn" onclick="event.stopPropagation(); handleTaskAction('${task.id}', 'terminal')" title="Terminal">
              <i class="bx bx-terminal"></i>
            </button>
            <button class="task-action-btn" onclick="event.stopPropagation(); handleTaskAction('${task.id}', 'edit')" title="Edit Code">
              <i class="bx bx-edit"></i>
            </button>
          </div>
          <div class="task-actions-secondary">
            <button class="task-action-btn" onclick="event.stopPropagation(); handleTaskAction('${task.id}', 'vscode')" title="VS Code">
              <i class="bx bx-code-alt"></i>
            </button>
            <button class="task-action-btn" onclick="event.stopPropagation(); handleTaskAction('${task.id}', 'editTask')" title="Edit Task">
              <i class="bx bx-pencil"></i>
            </button>
            <button class="task-action-btn task-action-btn-danger" onclick="event.stopPropagation(); handleTaskAction('${task.id}', 'delete')" title="Delete">
              <i class="bx bx-trash"></i>
            </button>
          </div>
        </div>
      </footer>
    </div>
  `;
}

function getTasksByStatus(status) {
  const tasks = [];
  state.currentBoard?.projects?.forEach(proj => {
    proj.tasks.filter(t => t.status === status).forEach(task => {
      tasks.push({ ...task, projectName: proj.name, projectPath: proj.path });
    });
  });
  return tasks;
}

function findTask(taskId) {
  let found = null;
  state.currentBoard?.projects?.forEach(proj => {
    const t = proj.tasks.find(x => x.id === taskId);
    if (t) found = t;
  });
  return found;
}

function findProjectByTask(taskId) {
  return state.currentBoard?.projects?.find(proj =>
    proj.tasks.some(t => t.id === taskId)
  );
}

// Global handler for task actions
window.handleTaskAction = async function (taskId, action) {
  try {
    switch (action) {
      case 'start': {
        const task = findTask(taskId);
        if (!task) return;
        const aiConfig = task.aiAgent || defaultAIConfig;
        await API.startSession(taskId, task.projectPath, aiConfig, task.title, task.description || '');
        showToast('Session started!', 'success');

        // Auto-connect terminal if we're in the task detail modal with logs tab active
        if (state.taskDetail.taskId === taskId && state.taskDetail.activeTab === 'logs') {
          // Wait for session to initialize, then connect
          await new Promise(resolve => setTimeout(resolve, 3000));
          try {
            // Clear container first to remove "SESSION NOT RUNNING" message
            const container = document.getElementById('terminal-container');
            if (container) container.innerHTML = '';
            await loadXTermAndLogs();
            showToast('Terminal connected!', 'success');
          } catch (err) {
            debugError('Failed to auto-connect terminal:', err);
          }
        }
        break;
      }
      case 'stop':
        await API.stopSession(taskId);
        showToast('Session stopped!', 'success');
        break;
      case 'terminal': {
        const task = findTask(taskId);
        if (!task) return;
        await API.openTerminal(taskId, task.projectPath);
        showToast('Terminal opened!', 'success');
        break;
      }
      case 'vscode': {
        const task = findTask(taskId);
        if (!task) return;
        await API.openVSCode(task.projectPath);
        showToast('VS Code opened!', 'success');
        break;
      }
      case 'edit':
        openMonaco(taskId);
        return; // Don't refresh
      case 'editTask':
        editTask(taskId);
        return; // Don't refresh
      case 'delete':
        if (!confirm('Delete this task?')) return;
        const proj = findProjectByTask(taskId);
        await API.deleteTask(state.currentBoard.id, proj.id, taskId);
        showToast('Task deleted!', 'success');
        break;
    }
    await selectBoard(state.currentBoard.id);
  } catch (err) {
    showToast(err.toString(), 'danger');
  }
};

// Handle task card click - opens task detail modal
window.handleTaskCardClick = function (event, taskId) {
  event.stopPropagation();
  openTaskDetailModal(taskId);
};

window.switchTaskDetailTab = switchTaskDetailTab;
window.refreshTaskLogs = refreshTaskLogs;
window.openTaskDetailModal = openTaskDetailModal;

// Project operations
function renderProjectsModal() {
  const container = document.getElementById('projectsList');
  if (!container || !state.currentBoard) return;

  if (state.currentBoard.projects?.length === 0) {
    container.innerHTML = '<p class="text-muted has-text-centered">No projects yet. Add one below!</p>';
    return;
  }

  container.innerHTML = state.currentBoard.projects.map(proj => `
    <div class="box mb-3" style="background: var(--bg-card); border: 1px solid var(--border-color);">
      <div class="level">
        <div class="level-left">
          <div>
            <p class="title is-5 mb-1">${proj.name}</p>
            <p class="text-muted is-size-7">${proj.path}</p>
            <p class="text-muted is-size-7">${proj.tasks?.length || 0} tasks</p>
          </div>
        </div>
        <div class="level-right">
          <button class="button is-small is-info mr-1" onclick="handleProjectAction('${proj.id}', 'edit')">Edit</button>
          <button class="button is-small is-danger" onclick="handleProjectAction('${proj.id}', 'delete')">Delete</button>
        </div>
      </div>
    </div>
  `).join('');
}

window.handleProjectAction = async function (projectId, action) {
  if (action === 'edit') {
    const p = state.currentBoard.projects.find(x => x.id === projectId);
    if (!p) return;
    document.getElementById('projectEditId').value = projectId;
    document.getElementById('projectName').value = p.name;
    document.getElementById('projectPath').value = p.path;
    closeModal('modal-projects');
    openModal('modal-project');
    // Validate the existing path
    await validateProjectPath();
  } else if (action === 'delete') {
    if (!confirm('Delete this project and all its tasks?')) return;
    try {
      await API.deleteProject(state.currentBoard.id, projectId);
      await selectBoard(state.currentBoard.id);
      renderProjectsModal();
      showToast('Project deleted!', 'success');
    } catch (err) {
      showToast(err.toString(), 'danger');
    }
  }
};

async function saveProject() {
  const editId = document.getElementById('projectEditId')?.value || '';
  const name = document.getElementById('projectName')?.value || '';
  const path = document.getElementById('projectPath')?.value || '';

  if (!name || !path) {
    showToast('Please fill in all fields', 'warning');
    return;
  }

  try {
    if (editId) {
      await API.updateProject(state.currentBoard.id, editId, name, path);
      showToast('Project updated!', 'success');
    } else {
      await API.createProject(state.currentBoard.id, name, path);
      showToast('Project added!', 'success');
    }
    closeModal('modal-project');
    await selectBoard(state.currentBoard.id);
    renderProjectsModal();
    clearProjectForm();
  } catch (err) {
    showToast(err.toString(), 'danger');
  }
}

function clearProjectForm() {
  document.getElementById('projectEditId').value = '';
  document.getElementById('projectName').value = '';
  document.getElementById('projectPath').value = '';
  // Reset validation message
  const helpText = document.querySelector('#modal-project .control.has-icons-right .help');
  if (helpText) {
    helpText.textContent = 'Enter the full path to your project directory or click the icon to browse';
    helpText.style.color = '';
  }
}

// Column Management
let tempColumns = [];

window.openColumnsModal = async function () {
  if (!state.currentBoard) return;

  // Copy columns to temp array
  tempColumns = JSON.parse(JSON.stringify(state.currentBoard.columns || [
    { id: 'todo', name: 'To Do', color: 'antiquewhite' },
    { id: 'inprogress', name: 'In Progress', color: 'aqua' },
    { id: 'done', name: 'Done', color: 'darkseagreen' }
  ]));

  renderColumnsList();
  openModal('modal-columns');
};

function renderColumnsList() {
  const container = document.getElementById('columnsList');
  if (!container) return;

  if (tempColumns.length === 0) {
    container.innerHTML = '<p class="text-muted has-text-centered">No columns. Add one below!</p>';
    return;
  }

  container.innerHTML = tempColumns.map((col, index) => `
    <div class="box mb-2 p-3 column-item" style="background: white; border: 1px solid var(--border-black); cursor: move;" data-column-index="${index}">
      <div class="level">
        <div class="level-left">
          <span class="icon mr-2" style="cursor: grab; color: #666;">
            <i class="bx bx-drag-vertical"></i>
          </span>
          <div class="field" style="flex: 2;">
            <label class="label is-small">Display Name</label>
            <input class="input is-small column-name-input" value="${col.name}" placeholder="To Do" data-index="${index}">
          </div>
          <div class="field ml-2" style="flex: 1;">
            <label class="label is-small">Background Color</label>
            <input class="input is-small column-color-input" value="${col.color}" placeholder="antiquewhite" data-index="${index}">
          </div>
        </div>
        <div class="level-right">
          <button class="button is-small is-danger" onclick="removeColumn(${index})">
            <span class="icon"><i class="bx bx-trash"></i></span>
          </button>
        </div>
      </div>
      <div class="level mt-2">
        <div class="level-left">
          <span class="tag is-small" style="background: ${col.color};">${col.name}</span>
        </div>
      </div>
    </div>
  `).join('');

  // Helper function to generate ID from name
  function generateId(name) {
    return name.toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .substring(0, 50) || 'column';
  }

  container.querySelectorAll('.column-name-input').forEach(input => {
    input.addEventListener('input', (e) => {
      const index = parseInt(e.target.dataset.index);
      tempColumns[index].name = e.target.value;
      // Auto-generate ID from name
      tempColumns[index].id = generateId(e.target.value);
      const tag = e.target.closest('.box').querySelector('.tag');
      if (tag) tag.textContent = e.target.value;
    });
  });

  container.querySelectorAll('.column-color-input').forEach(input => {
    input.addEventListener('input', (e) => {
      const index = parseInt(e.target.dataset.index);
      tempColumns[index].color = e.target.value;
      const box = e.target.closest('.box');
      const tag = box?.querySelector('.tag');
      if (tag) tag.style.background = e.target.value;
    });
  });

  // Initialize Sortable for column reordering
  if (typeof Sortable !== 'undefined') {
    // Destroy existing sortable instance if any
    if (container._sortable) {
      container._sortable.destroy();
    }
    container._sortable = Sortable.create(container, {
      animation: 150,
      handle: '.column-item',
      ghostClass: 'sortable-ghost',
      onEnd: function (evt) {
        // Reorder tempColumns array based on new DOM order
        const newOrder = [];
        container.querySelectorAll('.column-item').forEach(item => {
          const oldIndex = parseInt(item.dataset.columnIndex);
          newOrder.push(tempColumns[oldIndex]);
        });
        tempColumns = newOrder;
        // Re-render to update indices
        renderColumnsList();
      }
    });
  }
}

window.addColumn = function () {
  const newId = 'column-' + Date.now();
  tempColumns.push({
    id: newId,
    name: 'New Column',
    color: 'lightgray'
  });
  renderColumnsList();
};

window.removeColumn = function (index) {
  if (tempColumns.length <= 1) {
    showToast('You must have at least one column', 'warning');
    return;
  }
  tempColumns.splice(index, 1);
  renderColumnsList();
};

async function saveColumns() {
  try {
    // Validate columns
    const ids = new Set();
    for (const col of tempColumns) {
      if (!col.id || !col.name) {
        showToast('All columns must have an ID and name', 'warning');
        return;
      }
      if (ids.has(col.id)) {
        showToast(`Duplicate column ID: ${col.id}`, 'warning');
        return;
      }
      ids.add(col.id);
    }

    await API.updateBoard(state.currentBoard.id, state.currentBoard.name, state.currentBoard.description, tempColumns);
    await selectBoard(state.currentBoard.id);
    closeModal('modal-columns');
    showToast('Columns saved!', 'success');
  } catch (err) {
    showToast(err.toString(), 'danger');
  }
}

// Browse project path - opens a native folder picker dialog
window.browseProjectPath = async function () {
  try {
    // Use server-side folder picker (zenity/kdialog)
    const result = await API.pickFolder();

    if (result.success && result.path) {
      document.getElementById('projectPath').value = result.path;
      // Validate and auto-fill project name
      await validateProjectPath();
    } else {
      showToast(result.error || 'Failed to select folder', 'danger');
    }
  } catch (err) {
    // Fallback to prompt if folder picker fails
    debugError('Folder picker error:', err);
    const path = prompt('Enter the full path to your project directory:', '/mnt/projects/');
    if (path) {
      document.getElementById('projectPath').value = path;
      await validateProjectPath();
    }
  }
};

// Live folder validation
let validationDebounce = null;
async function validateProjectPath() {
  const pathInput = document.getElementById('projectPath');
  const helpText = pathInput?.parentElement?.querySelector('.help');
  const pathValue = pathInput?.value?.trim();

  if (!pathValue || !pathInput) return;

  // Clear existing help text
  if (helpText) {
    helpText.textContent = 'Enter the full path to your project directory or click the icon to browse';
    helpText.style.color = '';
  }

  // Debounce validation
  if (validationDebounce) clearTimeout(validationDebounce);
  validationDebounce = setTimeout(async () => {
    try {
      const result = await API.validateFolder(pathValue);

      if (helpText) {
        if (result.exists && result.isDirectory) {
          // Path exists and is a directory - update to absolute path
          pathInput.value = result.absolutePath;
          helpText.innerHTML = `<span style="color: var(--neo-green);"><i class="bx bx-check"></i> Valid directory: ${result.absolutePath}</span>`;
          // Auto-fill project name if empty
          const nameInput = document.getElementById('projectName');
          if (nameInput && !nameInput.value) {
            const pathParts = result.absolutePath.split('/');
            nameInput.value = pathParts[pathParts.length - 1] || pathParts[pathParts.length - 2] || '';
          }
        } else if (result.exists && !result.isDirectory) {
          helpText.innerHTML = `<span style="color: var(--neo-red);"><i class="bx bx-x"></i> Path exists but is not a directory</span>`;
        } else {
          helpText.innerHTML = `<span style="color: var(--neo-orange);"><i class="bx bx-error"></i> Directory does not exist</span>`;
        }
      }
    } catch (err) {
      if (helpText) {
        helpText.innerHTML = `<span style="color: var(--neo-red);"><i class="bx bx-x"></i> Unable to validate path</span>`;
      }
    }
  }, 300);
}

// Task operations
function renderTaskForm() {
  const input = document.getElementById('taskProjectSelect');
  const datalist = document.getElementById('project-list');
  if (!input || !datalist || !state.currentBoard) return;

  // Clear placeholder
  input.placeholder = 'SELECT OR TYPE PROJECT NAME...';

  // Populate datalist with project names (using data-value for ID)
  datalist.innerHTML = state.currentBoard.projects.map(p =>
    `<option data-value="${p.id}" value="${p.name}">${p.name}</option>`
  ).join('');
}

function editTask(taskId) {
  const task = findTask(taskId);
  const proj = findProjectByTask(taskId);
  if (!task || !proj) return;

  document.getElementById('taskEditId').value = taskId;
  renderTaskForm();
  document.getElementById('taskProjectSelect').value = proj.name;
  document.getElementById('taskTitle').value = task.title;
  document.getElementById('taskDescription').value = task.description || '';

  const aiConfig = task.aiAgent || defaultAIConfig;
  document.getElementById('aiAutoStart').checked = aiConfig.autoStart;
  document.getElementById('aiExecutor').value = aiConfig.executor;
  document.getElementById('aiShellOnly').checked = aiConfig.shellOnly;

  openModal('modal-task');
}

// Task Detail Modal
function openTaskDetailModal(taskId) {
  const task = findTask(taskId);
  if (!task) return;

  const proj = findProjectByTask(taskId);
  if (!proj) return;

  state.taskDetail.taskId = taskId;
  state.taskDetail.task = { ...task, projectName: proj.name, projectPath: proj.path };

  // Update modal title
  document.getElementById('taskDetailTitle').textContent = task.title;

  // Populate task details
  document.getElementById('taskDetailTitleText').textContent = task.title;
  document.getElementById('taskDetailProject').textContent = proj.name;
  document.getElementById('taskDetailDescription').textContent = task.description || 'No description provided.';

  // Status badge
  const statusColors = {
    'todo': 'is-info',
    'inprogress': 'is-warning',
    'done': 'is-success'
  };
  const statusLabels = {
    'todo': 'To Do',
    'inprogress': 'In Progress',
    'done': 'Done'
  };
  const statusBadge = document.getElementById('taskDetailStatus');
  statusBadge.innerHTML = `<span class="tag ${statusColors[task.status] || 'is-info'}">${statusLabels[task.status] || task.status}</span>`;

  document.getElementById('taskDetailPath').textContent = proj.path;

  // Reset to details tab
  switchTaskDetailTab('details');

  // Start 1-minute polling for task updates
  startTaskDetailPolling();

  openModal('modal-task-detail');
}

function switchTaskDetailTab(tabName) {
  state.taskDetail.activeTab = tabName;

  // Update tab buttons
  document.querySelectorAll('.task-detail-tab').forEach(tab => {
    tab.classList.remove('active');
    if (tab.dataset.tab === tabName) {
      tab.classList.add('active');
    }
  });

  // Show/hide content
  document.getElementById('task-detail-content-details').style.display = tabName === 'details' ? 'block' : 'none';
  document.getElementById('task-detail-content-logs').style.display = tabName === 'logs' ? 'block' : 'none';

  // Load xterm and logs when switching to logs tab
  if (tabName === 'logs' && state.taskDetail.taskId) {
    loadXTermAndLogs();
  }
}

async function loadTaskLogs() {
  if (!state.taskDetail.taskId) return;

  try {
    const result = await API.getTaskLogs(state.taskDetail.taskId);
    const logsContainer = document.getElementById('taskDetailLogs');

    // Only update if the old text-based logs container exists
    if (logsContainer) {
      logsContainer.textContent = result.logs || 'No logs available.';
    }
    // If using xterm.js interactive terminal, logs are streamed via WebSocket
  } catch (err) {
    debugError('Failed to load logs:', err);
    const logsContainer = document.getElementById('taskDetailLogs');
    if (logsContainer) {
      logsContainer.textContent = 'Failed to load logs.';
    }
  }
}

async function refreshTaskLogs() {
  // First check if session is running
  try {
    const status = await API.getSessionStatus(state.taskDetail.taskId);
    if (!status.running) {
      showTerminalNotRunningMessage();
      showToast('Session is not running. Start the session first.', 'warning');
      return;
    }
  } catch (err) {
    debugError('Failed to check session status:', err);
  }

  // In interactive mode, just ensure terminal is connected
  if (state.xterm.terminal && state.xterm.isConnected) {
    // Terminal is already connected and streaming
    showToast('Terminal is live and streaming!', 'success');
  } else if (state.xterm.terminal && !state.xterm.isConnected) {
    // Reconnect if disconnected
    await connectInteractiveTerminal();
    showToast('Terminal reconnected!', 'success');
  } else {
    // Load terminal fresh
    await loadXTermAndLogs();
  }
}

// Load xterm.js on-demand as ES module
async function loadXTerm() {
  if (state.xterm.loaded || state.xterm.loading) return;

  state.xterm.loading = true;

  try {
    // Load xterm.js CSS
    const cssLink = document.createElement('link');
    cssLink.rel = 'stylesheet';
    cssLink.href = 'https://cdn.jsdelivr.net/npm/xterm@5.3.0/css/xterm.css';
    document.head.appendChild(cssLink);

    // Create a module script to load xterm.js as ES module
    const moduleScript = document.createElement('script');
    moduleScript.type = 'module';

    moduleScript.textContent = `
      import { Terminal } from 'https://esm.sh/xterm@5.3.0';
      import { FitAddon } from 'https://esm.sh/xterm-addon-fit@0.8.0?deps=xterm@5.3.0';

      // Expose to global scope for our app
      window.Terminal = Terminal;
      window.FitAddon = { FitAddon };

      // Dispatch custom event when loaded
      window.dispatchEvent(new CustomEvent('xterm-loaded'));
    `;

    document.head.appendChild(moduleScript);

    // Wait for the custom event
    await new Promise((resolve, reject) => {
      const handler = () => {
        window.removeEventListener('xterm-loaded', handler);
        resolve();
      };
      window.addEventListener('xterm-loaded', handler);

      // Timeout after 10 seconds
      setTimeout(() => {
        window.removeEventListener('xterm-loaded', handler);
        reject(new Error('Timeout loading xterm.js'));
      }, 10000);
    });

    state.xterm.loaded = true;
    state.xterm.loading = false;
    initXTerm();
  } catch (err) {
    state.xterm.loading = false;
    throw new Error(`Failed to load xterm.js: ${err.message}`);
  }
}

function initXTerm() {
  const container = document.getElementById('terminal-container');
  if (!container || state.xterm.terminal) return;

  // Clear container content (e.g., from "SESSION NOT RUNNING" message)
  container.innerHTML = '';

  // Get Terminal from global scope (loaded by ES module)
  const Terminal = window.Terminal;
  const FitAddon = window.FitAddon?.FitAddon;

  if (!Terminal) {
    console.error('Terminal not loaded');
    return;
  }

  // Create terminal instance
  state.xterm.terminal = new Terminal({
    cursorBlink: true,
    fontSize: 14,
    fontFamily: 'Cascadia Code, monospace, "Courier New"',
    theme: {
      background: '#1e1e1e',
      foreground: '#d4d4d4',
      cursor: '#d4d4d4',
      selection: '#264f78',
      black: '#000000',
      red: '#cd3131',
      green: '#0dbc79',
      yellow: '#e5e510',
      blue: '#2472c8',
      magenta: '#bc3fbc',
      cyan: '#11a8cd',
      white: '#e5e5e5',
      brightBlack: '#666666',
      brightRed: '#f14c4c',
      brightGreen: '#23d18b',
      brightYellow: '#f5f543',
      brightBlue: '#3b8eea',
      brightMagenta: '#d670d6',
      brightCyan: '#29b8db',
      brightWhite: '#ffffff'
    },
    rows: 24,
    cols: 80,
    allowProposedApi: true
  });

  // Attach to container
  state.xterm.terminal.open(container);

  // Load fit addon if available
  try {
    if (FitAddon) {
      const fitAddon = new FitAddon();
      state.xterm.terminal.loadAddon(fitAddon);
      fitAddon.fit();
      // Store reference for later use
      state.xterm.fitAddon = fitAddon;
      // Fit on window resize - store handler for cleanup
      state.xterm.resizeHandler = () => {
        if (state.xterm.fitAddon) {
          state.xterm.fitAddon.fit();
        }
      };
      window.addEventListener('resize', state.xterm.resizeHandler);
    }
  } catch (e) {
    debugLog('Fit addon not available');
  }

  // Terminal ready - will be cleared when connecting
}

async function loadXTermAndLogs() {
  // First check if session is running
  try {
    const status = await API.getSessionStatus(state.taskDetail.taskId);
    if (!status.running) {
      // Show message that session is not running
      showTerminalNotRunningMessage();
      return;
    }
  } catch (err) {
    debugError('Failed to check session status:', err);
  }

  // Load xterm.js if not loaded
  if (!state.xterm.loaded) {
    try {
      await loadXTerm();
    } catch (err) {
      debugError('Failed to load xterm.js:', err);
      showToast('Failed to load terminal', 'danger');
      return;
    }
  }

  // Create terminal if not exists
  if (!state.xterm.terminal) {
    initXTerm();
  }

  // Clear terminal and connect to interactive WebSocket
  if (state.xterm.terminal) {
    state.xterm.terminal.clear();
    state.xterm.terminal.reset();
    await connectInteractiveTerminal();
  }
}

// Show message when terminal session is not running
function showTerminalNotRunningMessage() {
  const container = document.getElementById('terminal-container');
  if (!container) return;

  // Clear any existing terminal
  if (state.xterm.terminal) {
    state.xterm.terminal.dispose();
    state.xterm.terminal = null;
  }

  // Remove resize listener
  if (state.xterm.resizeHandler) {
    window.removeEventListener('resize', state.xterm.resizeHandler);
    state.xterm.resizeHandler = null;
  }
  if (state.xterm.fitAddon) {
    state.xterm.fitAddon = null;
  }

  // Show a message instead
  container.innerHTML = `
    <div style="height: 100%; display: flex; flex-direction: column; align-items: center; justify-content: center; color: #888; padding: 2rem;">
      <i class="bx bx-terminal" style="font-size: 3rem; margin-bottom: 1rem;"></i>
      <p style="font-size: 1.1rem; font-weight: 600; margin-bottom: 0.5rem;">SESSION NOT RUNNING</p>
      <p style="font-size: 0.9rem; margin-bottom: 1.5rem;">Start the session to view the terminal logs</p>
      <button class="button is-success" onclick="handleTaskAction('${state.taskDetail.taskId}', 'start')">
        <span class="icon"><i class="bx bx-play"></i></span>
        <span>Start Session</span>
      </button>
    </div>
  `;
}

// Connect to interactive terminal via WebSocket
async function connectInteractiveTerminal() {
  if (!state.xterm.terminal || !state.taskDetail.taskId) return;

  const taskId = state.taskDetail.taskId;

  // Close existing connection if any
  if (state.xterm.ws) {
    state.xterm.ws.close();
    state.xterm.ws = null;
  }

  state.xterm.taskId = taskId;
  state.xterm.isConnected = false;

  // Clear and reset terminal before connecting
  state.xterm.terminal.clear();
  state.xterm.terminal.reset();

  try {
    // Connect to WebSocket terminal
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const host = window.location.host;
    const wsUrl = `${protocol}//${host}/terminal?taskId=${taskId}`;

    state.xterm.ws = new WebSocket(wsUrl);

    state.xterm.ws.onopen = () => {
      debugLog('Terminal WebSocket connected');
      state.xterm.isConnected = true;

      // Fit terminal to container first
      if (state.xterm.fitAddon) {
        state.xterm.fitAddon.fit();
      }
    };

    state.xterm.ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data);

        if (msg.type === 'output') {
          // Write data to terminal
          state.xterm.terminal.write(msg.data);
        } else if (msg.type === 'exit') {
          state.xterm.terminal.write('\r\n\x1b[1;33m' + msg.data + '\x1b[0m\r\n');
          state.xterm.isConnected = false;
        } else if (msg.type === 'error') {
          state.xterm.terminal.write('\r\n\x1b[1;31mError: ' + msg.data + '\x1b[0m\r\n');
        }
      } catch (e) {
        debugError('Failed to parse WebSocket message:', e);
      }
    };

    state.xterm.ws.onclose = () => {
      debugLog('Terminal WebSocket disconnected');
      state.xterm.isConnected = false;
      state.xterm.ws = null;
    };

    state.xterm.ws.onerror = (error) => {
      debugError('WebSocket error:', error);
      state.xterm.terminal.write('\r\n\x1b[1;31mConnection error\x1b[0m\r\n');
    };

    // Handle terminal input - send to WebSocket
    state.xterm.terminal.onData((data) => {
      if (state.xterm.ws && state.xterm.ws.readyState === WebSocket.OPEN) {
        state.xterm.ws.send(JSON.stringify({ type: 'input', input: data }));
      }
    });

    // Handle terminal resize
    state.xterm.terminal.onResize((dims) => {
      if (state.xterm.ws && state.xterm.ws.readyState === WebSocket.OPEN) {
        state.xterm.ws.send(JSON.stringify({
          type: 'resize',
          cols: dims.cols,
          rows: dims.rows
        }));
      }
    });

    // Enable paste support via terminal API
    state.xterm.terminal.paste = (text) => {
      if (state.xterm.ws && state.xterm.ws.readyState === WebSocket.OPEN) {
        // Send each character individually for better compatibility
        for (const char of text) {
          state.xterm.ws.send(JSON.stringify({ type: 'input', input: char }));
        }
      }
    };

  } catch (err) {
    debugError('Failed to connect terminal:', err);
    state.xterm.terminal.write('\r\n\x1b[1;31mFailed to connect to terminal\x1b[0m\r\n');
    showToast('Failed to connect to terminal', 'danger');
  }
}

async function interruptTerminal() {
  if (!state.xterm.terminal || !state.xterm.isConnected) {
    showToast('Terminal not connected', 'warning');
    return;
  }

  // Send Ctrl+C via WebSocket
  if (state.xterm.ws && state.xterm.ws.readyState === WebSocket.OPEN) {
    state.xterm.ws.send(JSON.stringify({ type: 'input', input: '\x03' })); // Ctrl+C
    showToast('Interrupt sent (Ctrl+C)', 'success');
  }
}

// Paste from clipboard to terminal
async function pasteToTerminal() {
  if (!state.xterm.terminal) {
    showToast('Terminal not ready', 'warning');
    return;
  }

  try {
    // Try to get text from clipboard
    const text = await navigator.clipboard.readText();

    if (!text) {
      showToast('Clipboard is empty', 'warning');
      return;
    }

    // Use the terminal's paste method
    if (typeof state.xterm.terminal.paste === 'function') {
      state.xterm.terminal.paste(text);
    } else {
      // Fallback: send via WebSocket
      if (state.xterm.ws && state.xterm.ws.readyState === WebSocket.OPEN) {
        state.xterm.ws.send(JSON.stringify({ type: 'input', input: text }));
      }
    }

    showToast('Pasted to terminal', 'success');
  } catch (err) {
    debugError('Clipboard API failed:', err);
    showToast('Could not access clipboard. Press Ctrl+Shift+V in terminal.', 'warning');
  }
}

function startTaskDetailPolling() {
  // Clear existing interval
  if (state.taskDetail.updateInterval) {
    clearInterval(state.taskDetail.updateInterval);
  }

  // Poll every 1 minute (60000ms) for task updates
  state.taskDetail.updateInterval = setInterval(async () => {
    if (state.taskDetail.taskId && state.taskDetail.activeTab === 'details') {
      try {
        // Reload the board to get updated task status
        await selectBoard(state.currentBoard.id);

        // Update the stored task
        const updatedTask = findTask(state.taskDetail.taskId);
        if (updatedTask) {
          state.taskDetail.task = { ...state.taskDetail.task, ...updatedTask };

          // Update status badge
          const statusColors = {
            'todo': 'is-info',
            'inprogress': 'is-warning',
            'done': 'is-success'
          };
          const statusLabels = {
            'todo': 'To Do',
            'inprogress': 'In Progress',
            'done': 'Done'
          };
          const statusBadge = document.getElementById('taskDetailStatus');
          statusBadge.innerHTML = `<span class="tag ${statusColors[updatedTask.status] || 'is-info'}">${statusLabels[updatedTask.status] || updatedTask.status}</span>`;
        }
      } catch (err) {
        debugError('Polling error:', err);
      }
    }
  }, 60000); // 1 minute
}

async function saveTask() {
  const editId = document.getElementById('taskEditId')?.value || '';
  const projectName = document.getElementById('taskProjectSelect')?.value || '';
  const title = document.getElementById('taskTitle')?.value || '';
  const description = document.getElementById('taskDescription')?.value || '';
  const aiAgent = {
    autoStart: document.getElementById('aiAutoStart')?.checked ?? true,
    executor: document.getElementById('aiExecutor')?.value || 'CLAUDE_CODE',
    shellOnly: document.getElementById('aiShellOnly')?.checked ?? false
  };

  // Find project by name (case-insensitive)
  const project = state.currentBoard?.projects.find(p =>
    p.name.toLowerCase() === projectName.toLowerCase()
  );

  if (!project) {
    showToast('Select a valid project', 'warning');
    return;
  }
  const projectId = project.id;

  if (!title) {
    showToast('Enter a task title', 'warning');
    return;
  }

  try {
    if (editId) {
      const proj = findProjectByTask(editId);
      await API.updateTask(state.currentBoard.id, proj.id, editId, title, description, null, aiAgent);
      showToast('Task updated!', 'success');
    } else {
      await API.createTask(state.currentBoard.id, projectId, title, description, aiAgent);
      showToast('Task created!', 'success');
    }
    closeModal('modal-task');
    await selectBoard(state.currentBoard.id);
    clearTaskForm();
  } catch (err) {
    showToast(err.toString(), 'danger');
  }
}

function clearTaskForm() {
  document.getElementById('taskEditId').value = '';
  document.getElementById('taskProjectSelect').value = '';
  document.getElementById('taskTitle').value = '';
  document.getElementById('taskDescription').value = '';
  document.getElementById('aiAutoStart').checked = true;
  document.getElementById('aiExecutor').value = 'CLAUDE_CODE';
  document.getElementById('aiShellOnly').checked = false;
}

function openAddTaskModal() {
  if (!state.currentBoard) {
    showToast('Select a board first', 'warning');
    return;
  }
  if (!state.currentBoard.projects?.length) {
    showToast('No projects found. Please add a project first.', 'warning');
    openModal('modal-projects');
    return;
  }
  clearTaskForm();
  renderTaskForm();
  openModal('modal-task');
}
window.openAddTaskModal = openAddTaskModal;

// Monaco Editor
async function openMonaco(taskId) {
  const task = findTask(taskId);
  if (!task) return;

  console.log('[OPEN MONACO] Task projectPath:', task.projectPath);
  state.monaco.taskId = task.id;
  state.monaco.projectPath = task.projectPath;
  state.monaco.currentPath = task.projectPath; // Track current browsing path
  console.log('[OPEN MONACO] state.monaco.currentPath:', state.monaco.currentPath);
  console.log('[OPEN MONACO] state.monaco.projectPath:', state.monaco.projectPath);

  // Open modal first
  openModal('modal-monaco');

  // Wait a bit for the modal to be fully visible and DOM to update
  await new Promise(resolve => setTimeout(resolve, 50));

  if (!state.monaco.loaded) {
    // Show loading spinner
    const loadingEl = document.getElementById('monaco-loading');
    if (loadingEl) loadingEl.style.display = 'flex';
    try {
      await loadMonaco();
    } catch (err) {
      console.error('[OPEN MONACO] Failed to load Monaco:', err);
      if (loadingEl) loadingEl.style.display = 'none';
      showToast('Failed to load code editor', 'danger');
      return;
    }
    // Hide loading spinner
    if (loadingEl) loadingEl.style.display = 'none';
  }

  // Always initialize/editor layout when opening modal
  initMonacoEditor();

  await loadMonacoFiles();
  startLiveServerPolling();
}

async function loadMonaco() {
  // If already loaded, resolve immediately
  if (state.monaco.loaded && window.monaco) {
    console.log('[MONACO] Already loaded, skipping');
    return Promise.resolve();
  }
  // If currently loading, wait for it to complete
  if (state.monaco.loading) {
    console.log('[MONACO] Already loading, waiting...');
    return new Promise((resolve) => {
      const checkInterval = setInterval(() => {
        if (state.monaco.loaded && window.monaco) {
          clearInterval(checkInterval);
          resolve();
        }
      }, 50);
    });
  }

  // Start loading
  state.monaco.loading = true;
  console.log('[MONACO] Starting load from CDN...');

  return new Promise((resolve, reject) => {
    const loader = document.createElement('script');
    loader.src = 'https://cdn.jsdelivr.net/npm/monaco-editor@0.45.0/min/vs/loader.js';
    loader.onload = () => {
      console.log('[MONACO] Loader script loaded, configuring...');
      window.require.config({ paths: { vs: 'https://cdn.jsdelivr.net/npm/monaco-editor@0.45.0/min/vs' } });
      window.require(['vs/editor/editor.main'], () => {
        console.log('[MONACO] Monaco editor loaded successfully');
        state.monaco.loaded = true;
        state.monaco.loading = false;
        initMonacoEditor();
        resolve();
      });
    };
    loader.onerror = () => {
      console.error('[MONACO] Failed to load Monaco from CDN');
      state.monaco.loading = false;
      state.monaco.loaded = false;
      reject(new Error('Failed to load Monaco from CDN'));
    };
    document.head.appendChild(loader);
  });
}

function initMonacoEditor() {
  const container = document.getElementById('monaco-container');
  if (!container) {
    console.log('[MONACO] Container not found');
    return;
  }

  console.log('[MONACO] Container dimensions:', {
    offsetWidth: container.offsetWidth,
    offsetHeight: container.offsetHeight,
    display: getComputedStyle(container).display,
    visibility: getComputedStyle(container).visibility
  });

  // Check if container has valid dimensions
  if (container.offsetWidth === 0 || container.offsetHeight === 0) {
    console.log('[MONACO] Container has no dimensions, waiting...');
    // Wait a bit and try again (max 10 retries)
    if (!container._initRetries) container._initRetries = 0;
    if (container._initRetries < 10) {
      container._initRetries++;
      setTimeout(() => initMonacoEditor(), 100);
      return;
    } else {
      console.error('[MONACO] Container still has no dimensions after retries, giving up');
      delete container._initRetries;
      return;
    }
  }
  delete container._initRetries;

  // Check if editor exists and container is valid
  if (state.monaco.editor) {
    console.log('[MONACO] Editor already exists, reusing');
    // Verify the editor's container is still attached to DOM
    const editorDomNode = state.monaco.editor.getDomNode();
    const containerValid = editorDomNode && container.contains(editorDomNode);

    if (!containerValid) {
      console.log('[MONACO] Editor DOM node not in container, recreating');
      try {
        state.monaco.editor.dispose();
      } catch (e) {
        // Ignore dispose errors
      }
      state.monaco.editor = null;
      // Fall through to create new editor
    } else {
      // Force layout update to handle container size changes
      try {
        state.monaco.editor.layout();
        console.log('[MONACO] Layout updated successfully');
        return; // Done, no need to create new editor
      } catch (e) {
        console.error('[MONACO] Layout failed, recreating:', e);
        // If layout fails, dispose and recreate
        try {
          state.monaco.editor.dispose();
        } catch (e2) {
          // Ignore dispose errors
        }
        state.monaco.editor = null;
        // Fall through to create new editor
      }
    }
  }

  // Editor doesn't exist or was disposed - verify Monaco is loaded
  if (!window.monaco) {
    console.error('[MONACO] Monaco not loaded yet, cannot create editor');
    // Wait a bit and try again (max 10 retries)
    if (!container._monacoRetries) container._monacoRetries = 0;
    if (container._monacoRetries < 10) {
      container._monacoRetries++;
      setTimeout(() => initMonacoEditor(), 200);
      return;
    } else {
      console.error('[MONACO] Monaco still not loaded after retries, giving up');
      delete container._monacoRetries;
      return;
    }
  }
  delete container._monacoRetries;

  if (!state.monaco.editor) {
    console.log('[MONACO] Creating new editor instance');
    // Clear container first to ensure clean state
    container.innerHTML = '';
    state.monaco.editor = window.monaco.editor.create(container, {
      value: '// Select a file to edit',
      language: 'javascript',
      theme: 'vs-dark',
      minimap: { enabled: false },
      fontSize: 14,
      lineNumbers: 'on',
      scrollBeyondLastLine: false,
      automaticLayout: true
    });
    console.log('[MONACO] Editor created successfully');
  }
}

async function loadMonacoFiles() {
  try {
    const result = await API.listFiles(state.monaco.projectPath);
    state.monaco.files = (result.files || []).map(f => ({
      ...f,
      path: f.path || f.fullPath || `${state.monaco.projectPath}/${f.name}`,
      name: f.name,
      type: f.type || (f.name.includes('.') ? 'file' : 'directory')
    }));
    // Build the file tree
    state.monaco.fileTree = buildFileTree(state.monaco.files, state.monaco.projectPath);
    renderMonacoFiles();
  } catch (err) {
    debugError('Failed to load files:', err);
    showToast('Failed to load files', 'danger');
  }
}

function renderMonacoFiles() {
  const container = document.getElementById('monacoFilesList');
  const pathDisplay = document.getElementById('monacoCurrentPath');

  if (!container) return;

  // Update current path display
  if (pathDisplay) {
    pathDisplay.textContent = state.monaco.currentPath || state.monaco.projectPath || '/';
  }

  if (Object.keys(state.monaco.fileTree).length === 0) {
    container.innerHTML = '<p class="text-muted has-text-centered">No files found</p>';
    return;
  }

  // Render the tree with project path as base
  container.innerHTML = renderFileTree(state.monaco.fileTree, 0, state.monaco.projectPath);
}

// Build file tree from flat file list
function buildFileTree(files, basePath = '') {
  const tree = {};

  files.forEach(file => {
    const relativePath = file.path.startsWith(basePath)
      ? file.path.substring(basePath.length).replace(/^\//, '')
      : file.path;

    if (!relativePath) return;

    const parts = relativePath.split('/');
    let current = tree;

    parts.forEach((part, index) => {
      if (!current[part]) {
        const isFile = index === parts.length - 1 && file.type !== 'directory';
        // Store the full absolute path in _file object
        current[part] = isFile ? { _file: { ...file, absolutePath: file.path } } : {};
      }
      if (index < parts.length - 1 || file.type === 'directory') {
        if (current[part]._file) current[part] = {};
        current = current[part];
      }
    });
  });

  return tree;
}

// Render file tree recursively
function renderFileTree(tree, depth, parentPath = '') {
  const entries = Object.entries(tree).sort(([a, valA], [b, valB]) => {
    const aIsFile = '_file' in valA;
    const bIsFile = '_file' in valB;
    if (aIsFile && !bIsFile) return 1;
    if (!aIsFile && bIsFile) return -1;
    return a.localeCompare(b);
  });

  if (entries.length === 0) return '';

  return entries.map(([name, value]) => {
    const isFile = '_file' in value;
    // Build absolute path
    const fullPath = parentPath ? `${parentPath}/${name}` : name;
    const isExpanded = state.monaco.expandedFolders.has(fullPath);
    const isSelected = state.monaco.currentFile === fullPath;

    if (isFile) {
      const file = value._file;
      // Use stored absolute path if available, otherwise use constructed path
      const absolutePath = file.absolutePath || fullPath;
      const icon = getFileIcon(file.name);
      const escapedPath = absolutePath.replace(/'/g, "\\'").replace(/\\/g, '\\\\');
      return `
        <div class="file-tree-item file ${isSelected ? 'selected' : ''}"
             style="padding-left: ${depth * 16 + 8}px">
          <span class="tree-toggle invisible"></span>
          <span class="icon"><i class="bx ${icon}"></i></span>
          <span class="truncate" style="flex: 1" onclick="openMonacoFile('${escapedPath}')">${name}</span>
          <span class="file-actions" onclick="event.stopPropagation()">
            <span class="icon is-small" style="cursor: pointer; margin-left: 4px;" onclick="renameMonacoItem('${escapedPath}', false)" title="Rename">
              <i class="bx bx-edit"></i>
            </span>
            <span class="icon is-small has-text-danger" style="cursor: pointer; margin-left: 4px;" onclick="deleteMonacoItem('${escapedPath}', false)" title="Delete">
              <i class="bx bx-trash"></i>
            </span>
          </span>
        </div>
      `;
    } else {
      // Directory
      const children = Object.keys(value).length > 0 ? renderFileTree(value, depth + 1, fullPath) : '';
      const isCurrentPath = state.monaco.currentPath === fullPath;
      const escapedPath = fullPath.replace(/'/g, "\\'").replace(/\\/g, '\\\\');
      return `
        <div>
          <div class="file-tree-item folder ${isCurrentPath ? 'selected' : ''}"
               style="padding-left: ${depth * 16 + 8}px">
            <span class="tree-toggle ${isExpanded ? 'expanded' : ''} ${children ? '' : 'invisible'}"
                  onclick="toggleFolder('${escapedPath}')">
              <i class="bx bx-chevron-right"></i>
            </span>
            <span class="icon" onclick="toggleFolder('${escapedPath}')"><i class="bx ${isExpanded ? 'bx-folder-open' : 'bx-folder'}"></i></span>
            <span class="truncate" style="flex: 1" onclick="toggleFolder('${escapedPath}')">${name}</span>
            <span class="file-actions" onclick="event.stopPropagation()">
              <span class="icon is-small" style="cursor: pointer; margin-left: 4px;" onclick="renameMonacoItem('${escapedPath}', true)" title="Rename">
                <i class="bx bx-edit"></i>
              </span>
              <span class="icon is-small has-text-danger" style="cursor: pointer; margin-left: 4px;" onclick="deleteMonacoItem('${escapedPath}', true)" title="Delete">
                <i class="bx bx-trash"></i>
              </span>
            </span>
          </div>
          <div class="file-tree-children" style="display: ${isExpanded ? 'block' : 'none'};">
            ${children}
          </div>
        </div>
      `;
    }
  }).join('');
}

// Get file icon based on extension
function getFileIcon(filename) {
  const ext = filename.split('.').pop().toLowerCase();
  const iconMap = {
    'js': 'bx-bracket',
    'ts': 'bx-bracket',
    'jsx': 'bx-bracket',
    'tsx': 'bx-bracket',
    'html': 'bx-html5',
    'css': 'bx-css3',
    'json': 'bx-data',
    'md': 'bx-file',
    'txt': 'bx-file',
    'py': 'bx-code-alt',
    'go': 'bx-code-alt',
    'rs': 'bx-code-alt',
    'java': 'bx-code-alt',
    'cpp': 'bx-code-alt',
    'c': 'bx-code-alt',
    'h': 'bx-code-alt',
    'php': 'bx-code-alt',
    'rb': 'bx-code-alt',
    'vue': 'bx-vuejs',
    'svg': 'bx-image',
    'png': 'bx-image',
    'jpg': 'bx-image',
    'jpeg': 'bx-image',
    'gif': 'bx-image',
    'woff': 'bx-font',
    'woff2': 'bx-font',
    'ttf': 'bx-font',
    'eot': 'bx-font',
  };
  return iconMap[ext] || 'bx-file';
}

// Toggle folder expansion
window.toggleFolder = function (folderPath) {
  console.log('[TOGGLE FOLDER] folderPath:', folderPath);
  console.log('[TOGGLE FOLDER] Is absolute:', folderPath.startsWith('/'));

  if (state.monaco.expandedFolders.has(folderPath)) {
    state.monaco.expandedFolders.delete(folderPath);
  } else {
    state.monaco.expandedFolders.add(folderPath);
  }
  // Set as current path for creating new files/folders
  state.monaco.currentPath = folderPath;
  console.log('[TOGGLE FOLDER] Set currentPath to:', state.monaco.currentPath);
  renderMonacoFiles();
};

// Navigate to a directory (for compatibility)
window.navigateToDirectory = async function (dirPath) {
  // Expand the folder
  state.monaco.expandedFolders.add(dirPath);
  state.monaco.currentPath = dirPath;
  renderMonacoFiles();
};

// Navigate to parent directory
window.navigateToParent = async function () {
  const current = state.monaco.currentPath || state.monaco.projectPath;
  const parent = current.split('/').slice(0, -1).join('/') || '/';
  state.monaco.currentPath = parent;
  await loadMonacoFiles();
};

// Navigate to project root
window.navigateToRoot = async function () {
  state.monaco.currentPath = state.monaco.projectPath;
  await loadMonacoFiles();
};

// Create new file
window.createNewFile = async function () {
  const currentPath = state.monaco.currentPath || state.monaco.projectPath;
  const fileName = prompt('Enter file name:', 'untitled.js');

  if (!fileName) return;

  const fullPath = currentPath.endsWith('/')
    ? `${currentPath}${fileName}`
    : `${currentPath}/${fileName}`;

  console.log('[CREATE FILE] Path:', fullPath);
  console.log('[CREATE FILE] Current path:', currentPath);

  try {
    const createResult = await API.createFile(fullPath, '');
    console.log('[CREATE FILE] Result:', createResult);
    showToast('File created!', 'success');
    await loadMonacoFiles();
    // Small delay to ensure file is written
    await new Promise(resolve => setTimeout(resolve, 200));
    // Open the new file - use empty content if read fails
    try {
      await openMonacoFile(fullPath);
    } catch (readErr) {
      console.log('[CREATE FILE] Read failed, opening with empty content:', readErr);
      // File was created but read failed - open with empty content
      openMonacoFileWithContent(fullPath, '');
    }
  } catch (err) {
    console.error('[CREATE FILE] Error:', err);
    showToast(err.toString(), 'danger');
  }
};

// Create new folder
window.createNewFolder = async function () {
  const currentPath = state.monaco.currentPath || state.monaco.projectPath;
  const folderName = prompt('Enter folder name:', 'new-folder');

  if (!folderName) return;

  const fullPath = currentPath.endsWith('/')
    ? `${currentPath}${folderName}`
    : `${currentPath}/${folderName}`;

  try {
    await API.createFolder(fullPath);
    showToast('Folder created!', 'success');
    await loadMonacoFiles();
  } catch (err) {
    showToast(err.toString(), 'danger');
  }
};

// Delete file or folder
window.deleteMonacoItem = async function (itemPath, isFolder = false) {
  const itemType = isFolder ? 'folder' : 'file';
  const itemName = itemPath.split('/').pop();

  console.log('[DELETE] Item path:', itemPath);

  if (!confirm(`Are you sure you want to delete ${itemType} "${itemName}"?`)) {
    return;
  }

  try {
    console.log('[DELETE] Calling API.deleteFile with:', itemPath);
    await API.deleteFile(itemPath);
    showToast(`${itemType.charAt(0).toUpperCase() + itemType.slice(1)} deleted!`, 'success');
    await loadMonacoFiles();
    // If the deleted item is currently open, clear the editor
    if (state.monaco.currentFile === itemPath && state.monaco.editor) {
      state.monaco.editor.setValue('');
      state.monaco.currentFile = null;
    }
  } catch (err) {
    showToast(err.toString(), 'danger');
  }
};

// Rename file or folder
window.renameMonacoItem = async function (itemPath, isFolder = false) {
  const itemType = isFolder ? 'folder' : 'file';
  const oldName = itemPath.split('/').pop();
  const newName = prompt(`Enter new name for ${itemType}:`, oldName);

  if (!newName || newName === oldName) return;

  const dirPath = itemPath.substring(0, itemPath.lastIndexOf('/'));
  const newPath = dirPath.endsWith('/')
    ? `${dirPath}${newName}`
    : `${dirPath}/${newName}`;

  try {
    await API.renameFile(itemPath, newPath);
    showToast(`${itemType.charAt(0).toUpperCase() + itemType.slice(1)} renamed!`, 'success');
    await loadMonacoFiles();
    // If the renamed item is currently open, update the current file path
    if (state.monaco.currentFile === itemPath) {
      state.monaco.currentFile = newPath;
    }
  } catch (err) {
    showToast(err.toString(), 'danger');
  }
};

// Open Monaco file with direct content (bypasses file read)
function openMonacoFileWithContent(filePath, content = '') {
  // filePath should always be absolute now
  state.monaco.currentFile = filePath;

  if (state.monaco.editor) {
    const ext = filePath.split('.').pop();
    const langMap = { js: 'javascript', ts: 'typescript', py: 'python', go: 'go', rs: 'rust', java: 'java', cpp: 'cpp', c: 'c', html: 'html', css: 'css', json: 'json', md: 'markdown' };
    state.monaco.editor.setValue(content);
    window.monaco.editor.setModelLanguage(state.monaco.editor.getModel(), langMap[ext] || 'plaintext');
  }
  renderMonacoFiles();
}

window.openMonacoFile = async function (filePath) {
  try {
    // filePath should always be absolute now
    console.log('[OPEN FILE] Path:', filePath);
    console.log('[OPEN FILE] Starts with /:', filePath.startsWith('/'));

    const result = await API.readFile(filePath);
    state.monaco.currentFile = filePath;

    if (state.monaco.editor) {
      const ext = filePath.split('.').pop();
      const langMap = { js: 'javascript', ts: 'typescript', py: 'python', go: 'go', rs: 'rust', java: 'java', cpp: 'cpp', c: 'c', html: 'html', css: 'css', json: 'json', md: 'markdown' };
      state.monaco.editor.setValue(result.content);
      window.monaco.editor.setModelLanguage(state.monaco.editor.getModel(), langMap[ext] || 'plaintext');
    }
    renderMonacoFiles();
  } catch (err) {
    console.error('[OPEN FILE] Error:', err);
    showToast(err.toString(), 'danger');
  }
};

async function saveMonacoFile() {
  if (!state.monaco.currentFile || !state.monaco.editor) return;
  try {
    const content = state.monaco.editor.getValue();
    await API.writeFile(state.monaco.currentFile, content);
    showToast('File saved!', 'success');
  } catch (err) {
    showToast(err.toString(), 'danger');
  }
}

// ============================================
// Live Server Functions
// ============================================

async function checkLiveServerStatus() {
  if (!state.monaco.taskId) return;

  try {
    const status = await API.getLiveServerStatus(state.monaco.taskId);
    state.monaco.liveServerRunning = status.running;
    state.monaco.liveServerUrl = status.url || null;
    updateLiveServerUI();
  } catch (err) {
    console.error('[LIVE SERVER] Failed to check status:', err);
  }
}

function startLiveServerPolling() {
  // Clear existing interval
  stopLiveServerPolling();

  // Check immediately
  checkLiveServerStatus();

  // Set up polling every 5 seconds
  state.monaco.liveServerInterval = setInterval(checkLiveServerStatus, 5000);
}

function stopLiveServerPolling() {
  if (state.monaco.liveServerInterval) {
    clearInterval(state.monaco.liveServerInterval);
    state.monaco.liveServerInterval = null;
  }
}

function updateLiveServerUI() {
  const btn = document.getElementById('btnLiveServer');
  const btnText = document.getElementById('btnLiveServerText');
  const statusEl = document.getElementById('liveServerStatus');

  console.log('[LIVE SERVER UI] updateLiveServerUI called');
  console.log('[LIVE SERVER UI] liveServerRunning:', state.monaco.liveServerRunning);
  console.log('[LIVE SERVER UI] liveServerUrl:', state.monaco.liveServerUrl);
  console.log('[LIVE SERVER UI] openServerUrl:', state.monaco.openServerUrl);

  if (!btn || !btnText) {
    console.log('[LIVE SERVER UI] Button elements not found');
    return;
  }

  if (state.monaco.liveServerRunning && state.monaco.liveServerUrl) {
    // Server is running - show stop button
    console.log('[LIVE SERVER UI] Setting button to STOP state');
    btn.classList.remove('is-success');
    btn.classList.add('is-danger');
    btnText.textContent = 'STOP SERVER';
    if (statusEl) {
      const displayUrl = state.monaco.openServerUrl || state.monaco.liveServerUrl;
      statusEl.innerHTML = '<a href="' + displayUrl + '" target="_blank" style="color: #48c774;">Running at ' + displayUrl + '</a>';
      console.log('[LIVE SERVER UI] Status updated with URL:', displayUrl);
    }
  } else {
    // Server is not running - show start button
    console.log('[LIVE SERVER UI] Setting button to START state');
    btn.classList.remove('is-danger');
    btn.classList.add('is-success');
    btnText.textContent = 'LIVE SERVER';
    if (statusEl) {
      statusEl.textContent = '';
    }
  }
}

window.toggleLiveServer = async function () {
  console.log('[LIVE SERVER] Toggle clicked');
  console.log('[LIVE SERVER] taskId:', state.monaco.taskId);
  console.log('[LIVE SERVER] projectPath:', state.monaco.projectPath);
  console.log('[LIVE SERVER] currentFile:', state.monaco.currentFile);
  console.log('[LIVE SERVER] liveServerRunning:', state.monaco.liveServerRunning);

  if (!state.monaco.taskId || !state.monaco.projectPath) {
    console.error('[LIVE SERVER] Missing taskId or projectPath');
    showToast('No task selected', 'warning');
    return;
  }

  const btn = document.getElementById('btnLiveServer');
  const btnText = document.getElementById('btnLiveServerText');

  // Show loading state
  if (btn) btn.disabled = true;
  if (btnText) btnText.textContent = 'WORKING...';

  try {
    if (state.monaco.liveServerRunning) {
      // Stop the server
      console.log('[LIVE SERVER] Stopping server...');
      showToast('Stopping live server...', 'info');
      const stopResult = await API.stopLiveServer(state.monaco.taskId);
      console.log('[LIVE SERVER] Stop result:', stopResult);
      state.monaco.liveServerRunning = false;
      state.monaco.liveServerUrl = null;
      showToast('Live server stopped!', 'success');
    } else {
      // Start the server - pass current file if one is open
      console.log('[LIVE SERVER] Starting server...');
      const startFile = state.monaco.currentFile || null;
      console.log('[LIVE SERVER] Calling API.startLiveServer with:', {
        taskId: state.monaco.taskId,
        projectPath: state.monaco.projectPath,
        startFile: startFile
      });
      showToast('Starting live server...', 'info');

      const result = await API.startLiveServer(state.monaco.taskId, state.monaco.projectPath, startFile);
      console.log('[LIVE SERVER] Start result:', result);

      // Update state with server info
      state.monaco.liveServerRunning = true;
      state.monaco.liveServerUrl = result.url;
      state.monaco.openServerUrl = result.openUrl || result.url;

      console.log('[LIVE SERVER] Server running, updating UI');
      console.log('[LIVE SERVER] URL:', result.url);
      console.log('[LIVE SERVER] Open URL:', state.monaco.openServerUrl);

      showToast('Live server started!', 'success');

      // Auto-open in new tab with the file-specific URL if available
      const openUrl = result.openUrl || result.url;
      console.log('[LIVE SERVER] Opening new tab with URL:', openUrl);
      setTimeout(() => {
        window.open(openUrl, '_blank');
      }, 500);
    }
    updateLiveServerUI();
  } catch (err) {
    console.error('[LIVE SERVER] Error:', err);
    showToast(err.message || 'Failed to toggle live server', 'danger');
    // Reset button state on error
    updateLiveServerUI();
  } finally {
    if (btn) btn.disabled = false;
  }
};

// Drag and drop
function initDragDrop() {
  const columns = state.currentBoard?.columns || [];
  columns.forEach(col => {
    const el = document.getElementById(col.id);
    if (!el) return;

    // Remove existing sortable instance if any
    if (el._sortable) {
      el._sortable.destroy();
    }

    // Create new sortable instance
    el._sortable = new Sortable(el, {
      group: 'board',
      animation: 150,
      ghostClass: 'dragging',
      onEnd: async (evt) => {
        const taskId = evt.item.dataset.taskId;
        const newStatus = evt.to.id;
        try {
          await API.moveTask(state.currentBoard.id, taskId, newStatus, null);
          await selectBoard(state.currentBoard.id);
        } catch (err) {
          debugError('Move task error:', err);
          showToast(err.toString(), 'danger');
        }
      }
    });
  });
}

// Attach all event listeners
function attachEventListeners() {
  // Board selector
  const boardSelector = document.getElementById('boardSelector');
  if (boardSelector) {
    boardSelector.addEventListener('change', (e) => selectBoard(e.target.value));
  }

  // Mobile menu toggle
  const burger = document.getElementById('navbarBurger');
  if (burger) {
    burger.addEventListener('click', () => {
      state.mobileMenuOpen = !state.mobileMenuOpen;
      burger.classList.toggle('is-active', state.mobileMenuOpen);
      const menu = document.getElementById('navbarMenu');
      if (menu) menu.classList.toggle('is-active', state.mobileMenuOpen);
    });
  }

  // Board modal buttons
  document.getElementById('btnCreateBoard')?.addEventListener('click', createBoard);
  document.getElementById('openBoardModal')?.addEventListener('click', () => {
    document.getElementById('newBoardName').value = '';
    openModal('modal-board');
  });
  document.getElementById('editBoardBtn')?.addEventListener('click', openEditBoardModal);
  document.getElementById('btnSaveBoardEdit')?.addEventListener('click', saveBoardEdit);

  // Projects modal buttons
  document.getElementById('openProjectsModal')?.addEventListener('click', () => {
    renderProjectsModal();
    openModal('modal-projects');
  });

  // Project modal buttons
  document.getElementById('openProjectModal')?.addEventListener('click', () => {
    clearProjectForm();
    openModal('modal-project');
    closeModal('modal-projects');
  });
  document.getElementById('btnSaveProject')?.addEventListener('click', saveProject);

  // Columns modal buttons
  document.getElementById('btnAddColumn')?.addEventListener('click', window.addColumn);
  document.getElementById('btnSaveColumns')?.addEventListener('click', saveColumns);

  // Live folder validation
  const projectPathInput = document.getElementById('projectPath');
  if (projectPathInput) {
    projectPathInput.addEventListener('input', validateProjectPath);
    projectPathInput.addEventListener('blur', validateProjectPath);
  }

  // Task modal buttons
  document.getElementById('openTaskModal')?.addEventListener('click', openAddTaskModal);
  document.getElementById('btnSaveTask')?.addEventListener('click', saveTask);

  // Monaco modal buttons
  document.getElementById('btnSaveMonaco')?.addEventListener('click', saveMonacoFile);

  // Task detail modal buttons
  document.getElementById('btnRefreshTaskLogs')?.addEventListener('click', refreshTaskLogs);
  document.getElementById('btnInterruptTerminal')?.addEventListener('click', interruptTerminal);
  document.getElementById('btnPasteTerminal')?.addEventListener('click', pasteToTerminal);

  // Task detail modal tabs
  document.querySelectorAll('.task-detail-tab').forEach(tab => {
    tab.addEventListener('click', () => {
      switchTaskDetailTab(tab.dataset.tab);
    });
  });

  // Close modal buttons
  document.querySelectorAll('[data-close]').forEach(btn => {
    btn.addEventListener('click', () => {
      const modalId = btn.dataset.close;
      closeModal(modalId);
    });
  });

  // Close modal on background click
  document.querySelectorAll('.modal').forEach(modal => {
    modal.addEventListener('click', (e) => {
      if (e.target === modal) {
        modal.classList.remove('is-active');
      }
    });
  });
}

function attachTaskButtonListeners() {
  // Task buttons are handled via onclick attributes in HTML
}

// Mobile menu
function toggleMobileMenu() {
  state.mobileMenuOpen = !state.mobileMenuOpen;
  const burger = document.getElementById('navbarBurger');
  const menu = document.getElementById('navbarMenu');
  if (burger) burger.classList.toggle('is-active', state.mobileMenuOpen);
  if (menu) menu.classList.toggle('is-active', state.mobileMenuOpen);
}

// Initialization
async function init() {
  try {
    state.systemInfo = await API.getSystemInfo();
  } catch (err) {
    debugLog('Using default system info');
  }

  await loadBoards();
  attachEventListeners();
  debugLog('TruthBoard initialized successfully');
}

// Page unload cleanup - free all resources
window.addEventListener('beforeunload', () => {
  debugLog('Page unloading - cleaning up resources');

  // Stop all intervals
  if (state.taskDetail.updateInterval) {
    clearInterval(state.taskDetail.updateInterval);
  }

  if (state.monaco.liveServerInterval) {
    clearInterval(state.monaco.liveServerInterval);
  }

  // Close WebSocket connections
  if (state.xterm.ws) {
    state.xterm.ws.close();
  }

  // Dispose Monaco editor
  if (state.monaco.editor) {
    try {
      state.monaco.editor.dispose();
    } catch (e) {
      // Ignore disposal errors
    }
  }

  // Dispose terminal
  if (state.xterm.terminal) {
    try {
      state.xterm.terminal.dispose();
    } catch (e) {
      // Ignore disposal errors
    }
  }

  debugLog('Resource cleanup complete');
});

// Start when DOM and API are ready
function waitForDependencies() {
  if (typeof API !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', init);
    } else {
      init();
    }
  } else {
    setTimeout(waitForDependencies, 10);
  }
}

waitForDependencies();
