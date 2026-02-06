// TruthBoard - Simple Kanban Board
// State
let boards = [];
let currentBoard = null;
let systemInfo = { home: '/home', user: 'user', hostname: 'localhost' };

// Folder browser state
let folderCallback = null;
let currentFolderPath = '/home';
let allDirectories = [];
let selectedFolderPath = null;

// DOM helper
const el = (id) => document.getElementById(id);

// Toast Notification
function showToast(message, type = 'info') {
  const toast = el('toast');
  const colors = {
    success: 'bg-green-600',
    error: 'bg-red-600',
    info: 'bg-blue-600',
    warning: 'bg-yellow-600'
  };
  toast.className = `fixed bottom-4 right-4 px-4 py-3 rounded shadow-lg text-white ${colors[type]} max-w-sm z-50`;
  toast.textContent = message;
  toast.classList.remove('hidden');
  setTimeout(() => toast.classList.add('hidden'), 3000);
}

// Modal helpers
function openModal(id) {
  el(id).showModal();
}

function closeModal(id) {
  el(id).close();
  const form = el(id).querySelector('form');
  if (form) form.reset();
}

// Escape HTML
function esc(str) {
  if (!str) return '';
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

// Load system info
async function loadSystemInfo() {
  try {
    systemInfo = await API.getSystemInfo();
    currentFolderPath = systemInfo.home;
  } catch (err) {
    console.log('Using default system info');
  }
}

// Load boards
async function loadBoards() {
  try {
    boards = await API.getBoards();
    updateBoardSelector();
  } catch (err) {
    console.error('Failed to load boards:', err);
  }
}

// Update board selector
function updateBoardSelector() {
  const sel = el('boardSelector');
  sel.innerHTML = '<option value="">Select Board...</option>';
  boards.forEach(b => {
    const opt = document.createElement('option');
    opt.value = b.id;
    opt.textContent = b.name;
    sel.appendChild(opt);
  });

  if (!currentBoard && boards.length > 0) {
    selectBoard(boards[0].id);
  } else if (currentBoard) {
    sel.value = currentBoard.id;
  }
}

// Select board
async function selectBoard(boardId) {
  if (!boardId) {
    currentBoard = null;
    renderBoard();
    return;
  }

  try {
    const all = await API.getBoards();
    currentBoard = all.find(b => b.id === boardId);
    renderBoard();
  } catch (err) {
    console.error('Failed to select board:', err);
  }
}

// Update statistics
function updateStats() {
  let total = 0, done = 0, inProgress = 0, sessions = 0;
  currentBoard?.projects?.forEach(proj => {
    proj.tasks.forEach(task => {
      total++;
      if (task.status === 'done') done++;
      if (task.status === 'inprogress') inProgress++;
      if (task.sessionRunning) sessions++;
    });
  });
  el('statTotal').textContent = total;
  el('statDone').textContent = done;
  el('statProgress').textContent = inProgress;
  el('statSessions').textContent = sessions;
}

// Render board
function renderBoard() {
  const columns = ['todo', 'inprogress', 'done'];
  const counts = { todo: 0, inprogress: 0, done: 0 };

  columns.forEach(col => el(col).innerHTML = '');

  if (!currentBoard) {
    el('boardSection').classList.add('hidden');
    el('emptyState').classList.remove('hidden');
    updateStats();
    return;
  }

  el('boardSection').classList.remove('hidden');
  el('emptyState').classList.add('hidden');

  currentBoard.projects.forEach(proj => {
    proj.tasks.forEach(task => {
      const col = task.status;
      if (columns.includes(col)) {
        el(col).appendChild(createTaskCard(task));
        counts[col]++;
      }
    });
  });

  columns.forEach(col => el(`count-${col}`).textContent = counts[col]);
  updateStats();
}

// Create task card
function createTaskCard(task) {
  const li = document.createElement('li');
  li.className = 'card-bg rounded-xl p-3 cursor-move border border-gray-800/50';
  li.dataset.taskId = task.id;
  li.dataset.status = task.status;

  const statusDot = task.sessionRunning
    ? '<span class="w-2 h-2 rounded-full bg-green-500 inline-block mr-1" title="Running"></span>'
    : '<span class="w-2 h-2 rounded-full bg-gray-500 inline-block mr-1" title="Stopped"></span>';

  li.innerHTML = `
    <div class="mb-2">
      <p class="text-sm font-medium text-white truncate">${statusDot}${esc(task.title)}</p>
      <p class="text-xs text-gray-500 truncate">${esc(task.projectName || '')}</p>
    </div>
    ${task.description ? `<p class="text-xs text-gray-600 mb-3 truncate">${esc(task.description)}</p>` : ''}
    <div class="flex gap-1.5">
      <button onclick="startTask('${task.id}')" class="flex-1 px-2 py-1.5 rounded-lg bg-green-600/20 hover:bg-green-600/30 text-green-400 text-xs" title="Start">
        <i class="bx bx-play"></i>
      </button>
      <button onclick="stopTask('${task.id}')" class="flex-1 px-2 py-1.5 rounded-lg bg-red-600/20 hover:bg-red-600/30 text-red-400 text-xs" title="Stop">
        <i class="bx bx-stop"></i>
      </button>
      <button onclick="openTerminal('${task.id}')" class="flex-1 px-2 py-1.5 rounded-lg bg-gray-700 hover:bg-gray-600 text-gray-400 text-xs" title="Terminal">
        <i class="bx bx-terminal"></i>
      </button>
      <button onclick="openVSCode('${task.id}')" class="flex-1 px-2 py-1.5 rounded-lg bg-blue-600/20 hover:bg-blue-600/30 text-blue-400 text-xs" title="VS Code">
        <i class="bx bx-code-alt"></i>
      </button>
      <button onclick="editTask('${task.id}')" class="flex-1 px-2 py-1.5 rounded-lg bg-gray-700 hover:bg-gray-600 text-gray-400 text-xs" title="Edit">
        <i class="bx bx-pencil"></i>
      </button>
      <button onclick="deleteTask('${task.id}')" class="flex-1 px-2 py-1.5 rounded-lg bg-red-600/20 hover:bg-red-600/30 text-red-400 text-xs" title="Delete">
        <i class="bx bx-trash"></i>
      </button>
    </div>
  `;

  return li;
}

// Find helpers
function findTask(taskId) {
  let found = null;
  currentBoard?.projects?.forEach(proj => {
    const t = proj.tasks.find(x => x.id === taskId);
    if (t) found = t;
  });
  return found;
}

function findProjectByTask(taskId) {
  return currentBoard?.projects?.find(proj =>
    proj.tasks.some(t => t.id === taskId)
  );
}

// === Board Actions ===

async function createBoard(name) {
  try {
    const board = await API.createBoard(name, '');
    boards.push(board);
    updateBoardSelector();
    selectBoard(board.id);
    closeModal('boardModal');
    showToast('Board created!', 'success');
  } catch (err) {
    showToast(err.toString(), 'error');
  }
}

// === Project Actions ===

function loadProjects() {
  const list = el('projectsList');
  if (!currentBoard?.projects?.length) {
    list.innerHTML = '<li class="text-gray-500 text-center py-8 text-sm">No projects yet. Add one to get started.</li>';
    return;
  }

  list.innerHTML = '';
  currentBoard.projects.forEach(p => {
    const taskCount = p.tasks?.length || 0;
    const li = document.createElement('li');
    li.className = 'card-bg rounded-xl p-4 flex justify-between items-center border border-gray-800/50';
    li.innerHTML = `
      <div class="overflow-hidden flex-1">
        <div class="flex items-center gap-2 mb-1">
          <i class="bx bx-folder text-yellow-500"></i>
          <p class="font-medium text-sm truncate">${esc(p.name)}</p>
        </div>
        <p class="text-xs text-gray-500 font-mono truncate">${esc(p.path)}</p>
        <p class="text-xs text-gray-600 mt-1"><span class="text-accent">${taskCount}</span> tasks</p>
      </div>
      <div class="flex gap-2 ml-3">
        <button onclick="editProject('${p.id}')" class="w-8 h-8 rounded-lg bg-gray-800 hover:bg-gray-700 text-gray-400 hover:text-white flex items-center justify-center">
          <i class="bx bx-pencil text-sm"></i>
        </button>
        <button onclick="deleteProject('${p.id}')" class="w-8 h-8 rounded-lg bg-red-600/20 hover:bg-red-600/30 text-red-400 flex items-center justify-center">
          <i class="bx bx-trash text-sm"></i>
        </button>
      </div>
    `;
    list.appendChild(li);
  });
}

function loadQuickPaths() {
  const container = el('quickPaths');
  container.innerHTML = '';

  // Common project paths
  const quickPaths = [
    { name: 'projects', path: `${systemInfo.home}/projects` },
    { name: 'dev', path: `${systemInfo.home}/dev` },
    { name: 'work', path: `${systemInfo.home}/work` },
    { name: 'code', path: `${systemInfo.home}/code` },
  ];

  quickPaths.forEach(p => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'text-xs px-2 py-1 bg-gray-700 hover:bg-gray-600 rounded';
    btn.textContent = p.name;
    btn.onclick = () => {
      el('projectPath').value = p.path;
      // Auto-generate name from last folder
      const folderName = p.path.split('/').filter(Boolean).pop() || '';
      if (folderName && !el('projectName').value) {
        el('projectName').value = folderName;
      }
    };
    container.appendChild(btn);
  });
}

async function addProject(name, path) {
  try {
    await API.createProject(currentBoard.id, name, path);
    await selectBoard(currentBoard.id);
    closeModal('projectModal');
    // Reload and reopen projects modal
    loadProjects();
    openModal('projectsModal');
    showToast('Project added!', 'success');
  } catch (err) {
    showToast(err.toString(), 'error');
  }
}

async function editProject(projectId) {
  const p = currentBoard.projects.find(x => x.id === projectId);
  if (!p) return;

  el('editProjectId').value = projectId;
  el('projectName').value = p.name;
  el('projectPath').value = p.path;
  el('projectModalTitle').textContent = 'Edit Project';
  loadQuickPaths();
  closeModal('projectsModal');
  openModal('projectModal');
}

async function updateProject(projectId, name, path) {
  try {
    await API.updateProject(currentBoard.id, projectId, name, path);
    await selectBoard(currentBoard.id);
    closeModal('projectModal');
    el('projectModalTitle').textContent = 'Add Project';
    // Reload and reopen projects modal
    loadProjects();
    openModal('projectsModal');
    showToast('Project updated!', 'success');
  } catch (err) {
    showToast(err.toString(), 'error');
  }
}

async function deleteProject(projectId) {
  if (!confirm('Delete this project and all its tasks?')) return;
  try {
    await API.deleteProject(currentBoard.id, projectId);
    await selectBoard(currentBoard.id);
    loadProjects();
    showToast('Project deleted!', 'success');
  } catch (err) {
    showToast(err.toString(), 'error');
  }
}

// === Folder Browser ===

function openFolderBrowser(callback) {
  folderCallback = callback;
  selectedFolderPath = null;
  el('selectedFolderDisplay').textContent = 'None';
  loadFolder(currentFolderPath);
  openModal('folderModal');
}

async function loadFolder(path) {
  const list = el('folderList');
  const pathDisplay = el('currentPathDisplay');

  list.innerHTML = '<li class="p-3 text-center text-gray-500 text-sm">Loading...</li>';
  pathDisplay.textContent = path;
  el('selectedFolderDisplay').textContent = 'None';
  selectedFolderPath = null;

  try {
    const entries = await API.listDirectory(path);
    allDirectories = entries;

    pathDisplay.textContent = path;
    currentFolderPath = path;

    // Disable up button if at root
    el('folderUpBtn').disabled = (path === '/');

    renderFolderList(entries);
  } catch (err) {
    list.innerHTML = `<li class="p-3 text-center text-red-400 text-sm">Error: ${esc(err.toString())}</li>`;
  }
}

function renderFolderList(entries, search = '') {
  const list = el('folderList');
  list.innerHTML = '';

  // Filter by search
  const filtered = search
    ? entries.filter(e => e.name.toLowerCase().includes(search.toLowerCase()))
    : entries;

  if (filtered.length === 0) {
    list.innerHTML = '<li class="p-3 text-center text-gray-500 text-sm">No folders found</li>';
    return;
  }

  filtered.forEach(entry => {
    const li = document.createElement('li');
    li.className = 'folder-item px-3 py-2 cursor-pointer flex items-center gap-2 text-sm';
    li.dataset.path = entry.full_path;

    // Highlight search match
    let name = esc(entry.name);
    if (search) {
      const regex = new RegExp(`(${escRegex(search)})`, 'gi');
      name = name.replace(regex, '<mark class="bg-yellow-600/50 text-white">$1</mark>');
    }

    li.innerHTML = `
      <i class="bx bx-folder text-yellow-500"></i>
      <span class="flex-1 truncate">${name}</span>
    `;

    li.onclick = () => selectFolderInList(entry.full_path, entry.name, li);
    li.ondblclick = () => loadFolder(entry.full_path);

    list.appendChild(li);
  });
}

function selectFolderInList(path, name, li) {
  selectedFolderPath = path;
  el('selectedFolderDisplay').textContent = name;

  // Update selection visual
  document.querySelectorAll('.folder-item').forEach(item => item.classList.remove('selected'));
  if (li) li.classList.add('selected');
}

function escRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// === Task Actions ===

function updateTaskProjectSelector() {
  const sel = el('taskProject');
  sel.innerHTML = '<option value="">Select Project...</option>';
  currentBoard?.projects?.forEach(p => {
    const opt = document.createElement('option');
    opt.value = p.id;
    opt.textContent = p.name;
    sel.appendChild(opt);
  });
}

async function addTask(projectId, title, description) {
  try {
    await API.createTask(currentBoard.id, projectId, title, description);
    await selectBoard(currentBoard.id);
    closeModal('taskModal');
    showToast('Task created!', 'success');
  } catch (err) {
    showToast(err.toString(), 'error');
  }
}

async function editTask(taskId) {
  const task = findTask(taskId);
  const proj = findProjectByTask(taskId);
  if (!task || !proj) return;

  el('editTaskId').value = taskId;
  el('taskProject').value = proj.id;
  el('taskTitle').value = task.title;
  el('taskDescription').value = task.description || '';
  el('taskModalTitle').textContent = 'Edit Task';
  updateTaskProjectSelector();
  openModal('taskModal');
}

async function updateTask(taskId, projectId, title, description) {
  try {
    const proj = findProjectByTask(taskId);
    if (!proj) return;
    await API.updateTask(currentBoard.id, proj.id, taskId, title, description, null);
    await selectBoard(currentBoard.id);
    closeModal('taskModal');
    el('taskModalTitle').textContent = 'Add Task';
    showToast('Task updated!', 'success');
  } catch (err) {
    showToast(err.toString(), 'error');
  }
}

async function deleteTask(taskId) {
  if (!confirm('Delete this task?')) return;
  try {
    const proj = findProjectByTask(taskId);
    if (!proj) return;
    await API.deleteTask(currentBoard.id, proj.id, taskId);
    await selectBoard(currentBoard.id);
    showToast('Task deleted!', 'success');
  } catch (err) {
    showToast(err.toString(), 'error');
  }
}

// === Session Actions ===

async function startTask(taskId) {
  const task = findTask(taskId);
  if (!task) return;
  try {
    await API.startSession(taskId, task.project_path);
    await selectBoard(currentBoard.id);
    showToast('Session started!', 'success');
  } catch (err) {
    showToast(err.toString(), 'error');
  }
}

async function stopTask(taskId) {
  try {
    await API.stopSession(taskId);
    await selectBoard(currentBoard.id);
    showToast('Session stopped!', 'success');
  } catch (err) {
    showToast(err.toString(), 'error');
  }
}

async function openTerminal(taskId) {
  const task = findTask(taskId);
  if (!task) return;
  try {
    await API.openTerminal(taskId, task.project_path);
    showToast('Terminal opened!', 'success');
  } catch (err) {
    showToast(err.toString(), 'error');
  }
}

async function openVSCode(taskId) {
  const task = findTask(taskId);
  if (!task) return;
  try {
    await API.openVSCode(task.project_path);
    showToast('VS Code opened!', 'success');
  } catch (err) {
    showToast(err.toString(), 'error');
  }
}

// === Drag and Drop ===

function initSortable() {
  ['todo', 'inprogress', 'done'].forEach(colId => {
    new Sortable(el(colId), {
      group: 'board',
      animation: 150,
      ghostClass: 'dragging',
      onEnd: async (evt) => {
        const taskId = evt.item.dataset.taskId;
        const newStatus = evt.to.id;
        await moveTask(taskId, newStatus);
      }
    });
  });
}

async function moveTask(taskId, newStatus) {
  try {
    await API.moveTask(currentBoard.id, taskId, newStatus, null);
    await selectBoard(currentBoard.id);
  } catch (err) {
    showToast(err.toString(), 'error');
  }
}

// === Event Listeners Setup ===

function setupEventListeners() {
  el('boardSelector').addEventListener('change', (e) => selectBoard(e.target.value));

  el('createBoardBtn').addEventListener('click', () => openModal('boardModal'));

  el('boardForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const name = el('boardName').value.trim();
    if (name) createBoard(name);
  });

  // Manage projects button
  el('manageProjectsBtn').addEventListener('click', () => {
    if (!currentBoard) {
      showToast('Select a board first', 'warning');
      return;
    }
    loadProjects();
    openModal('projectsModal');
  });

  // Add project from list button
  el('addProjectFromListBtn').addEventListener('click', () => {
    el('projectForm').reset();
    el('editProjectId').value = '';
    el('projectModalTitle').textContent = 'Add Project';
    loadQuickPaths();
    closeModal('projectsModal');
    openModal('projectModal');
  });

  // Add task buttons for each column
  el('addTodoBtn').addEventListener('click', () => openAddTaskModal());
  el('addProgressBtn').addEventListener('click', () => openAddTaskModal());
  el('addTaskBtn').addEventListener('click', () => openAddTaskModal());

  el('projectForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const editId = el('editProjectId').value;
    const name = el('projectName').value.trim();
    const path = el('projectPath').value.trim();

    if (editId) {
      updateProject(editId, name, path);
    } else {
      addProject(name, path);
    }
  });

  // Folder browser button
  el('browseFolderBtn').addEventListener('click', () => {
    openFolderBrowser((path) => {
      el('projectPath').value = path;
      const folderName = path.split('/').filter(Boolean).pop() || '';
      if (folderName && !el('projectName').value) {
        el('projectName').value = folderName;
      }
    });
  });

  // Folder browser controls
  el('folderUpBtn').addEventListener('click', () => {
    const parent = currentFolderPath.split('/').slice(0, -1).join('/') || '/';
    loadFolder(parent);
  });

  el('folderHomeBtn').addEventListener('click', () => {
    loadFolder(systemInfo.home || '/home');
  });

  el('folderSelectBtn').addEventListener('click', () => {
    if (folderCallback && selectedFolderPath) {
      folderCallback(selectedFolderPath);
      folderCallback = null;
      closeModal('folderModal');
    } else if (folderCallback && currentFolderPath) {
      folderCallback(currentFolderPath);
      folderCallback = null;
      closeModal('folderModal');
    }
  });

  // Folder search with debouncing
  let searchTimeout;
  el('folderSearchInput').addEventListener('input', (e) => {
    const search = e.target.value.trim();
    clearTimeout(searchTimeout);
    searchTimeout = setTimeout(() => {
      renderFolderList(allDirectories, search);
    }, 150);
  });

  el('folderSearchInput').addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.target.value = '';
      renderFolderList(allDirectories);
      e.stopPropagation();
    }
  });

  el('taskForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const editId = el('editTaskId').value;
    const projectId = el('taskProject').value;
    const title = el('taskTitle').value.trim();
    const description = el('taskDescription').value.trim();

    if (!projectId) {
      showToast('Select a project', 'warning');
      return;
    }

    if (editId) {
      updateTask(editId, projectId, title, description);
    } else {
      addTask(projectId, title, description);
    }
  });

  // Close modals
  document.querySelectorAll('.close-modal').forEach(btn => {
    btn.addEventListener('click', () => {
      const modal = btn.closest('dialog');
      if (modal) closeModal(modal.id);
    });
  });

  // Keyboard shortcuts
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      document.querySelectorAll('dialog[open]').forEach(d => d.close());
    }
  });
}

function openAddTaskModal() {
  if (!currentBoard) {
    showToast('Select a board first', 'warning');
    return;
  }
  if (!currentBoard.projects?.length) {
    showToast('No projects found. Please add a project first.', 'warning');
    // Open the projects modal to add a project
    loadProjects();
    openModal('projectsModal');
    return;
  }
  el('taskForm').reset();
  el('editTaskId').value = '';
  el('taskModalTitle').textContent = 'Add Task';
  updateTaskProjectSelector();
  openModal('taskModal');
}

// === Init ===

// Wait for DOM to be ready first
document.addEventListener('DOMContentLoaded', async () => {
  console.log('DOM Content Loaded');
  // Setup event listeners first
  setupEventListeners();

  // Then wait for Tauri to be ready
  if (window.__TAURI_INVOKE__) {
    await loadSystemInfo();
    initSortable();
    loadBoards();
  } else {
    // Wait for tauri-ready event
    window.addEventListener('tauri-ready', async () => {
      await loadSystemInfo();
      initSortable();
      loadBoards();
    });
  }
});
