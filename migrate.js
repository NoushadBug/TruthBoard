#!/usr/bin/env node
/**
 * TruthBoard Data Migration Script
 * Migrates existing tasks to include aiAgent configuration
 */

const fs = require('fs');
const path = require('path');

const DATA_DIR = path.join(__dirname, 'data');
const BOARDS_FILE = path.join(DATA_DIR, 'boards.json');

// Default AI agent configuration
const DEFAULT_AI_CONFIG = {
  autoStart: true,
  executor: 'CLAUDE_CODE',
  shellOnly: false
};

function migrate() {
  console.log('🔄 Starting TruthBoard migration...');

  // Ensure data directory exists
  if (!fs.existsSync(DATA_DIR)) {
    console.log('📁 Creating data directory...');
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }

  // Check if boards file exists
  if (!fs.existsSync(BOARDS_FILE)) {
    console.log('✅ No existing boards file found. Nothing to migrate.');
    return;
  }

  // Load boards
  console.log('📖 Loading boards...');
  const content = fs.readFileSync(BOARDS_FILE, 'utf-8');
  let boards;

  try {
    boards = JSON.parse(content);
  } catch (e) {
    console.error('❌ Failed to parse boards.json:', e.message);
    return;
  }

  console.log(`📊 Found ${boards.length} board(s)`);

  let migratedTasks = 0;
  let migratedBoards = 0;

  // Migrate each board
  boards.forEach((board, boardIndex) => {
    let boardMigrated = false;

    // Migrate each project
    board.projects?.forEach((project) => {
      // Migrate each task
      project.tasks?.forEach((task) => {
        if (!task.aiAgent) {
          console.log(`  └─ Migrating task: "${task.title}"`);
          task.aiAgent = { ...DEFAULT_AI_CONFIG };
          migratedTasks++;
          boardMigrated = true;
        }
      });
    });

    if (boardMigrated) {
      migratedBoards++;
    }
  });

  if (migratedTasks > 0) {
    // Backup original file
    const backupFile = BOARDS_FILE + '.backup-' + Date.now();
    fs.copyFileSync(BOARDS_FILE, backupFile);
    console.log(`💾 Backup created: ${path.basename(backupFile)}`);

    // Save migrated data
    fs.writeFileSync(BOARDS_FILE, JSON.stringify(boards, null, 2));
    console.log('💾 Migrated data saved');
  }

  console.log('\n✅ Migration complete!');
  console.log(`   - Boards affected: ${migratedBoards}`);
  console.log(`   - Tasks migrated: ${migratedTasks}`);
}

// Run migration
migrate();
