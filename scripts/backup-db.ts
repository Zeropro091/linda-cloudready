import { exec, spawn } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const BACKUP_DIR = path.join(__dirname, '../backups');

function ensureBackupDir() {
  if (!fs.existsSync(BACKUP_DIR)) {
    fs.mkdirSync(BACKUP_DIR, { recursive: true });
    console.log(`[Backup System] Created backups directory at: ${BACKUP_DIR}`);
  }
}

function cleanOldBackups() {
  try {
    const files = fs.readdirSync(BACKUP_DIR)
      .filter(f => f.startsWith('backup-') && f.endsWith('.sql'))
      .map(f => {
        const filePath = path.join(BACKUP_DIR, f);
        return {
          name: f,
          path: filePath,
          time: fs.statSync(filePath).mtime.getTime()
        };
      })
      .sort((a, b) => b.time - a.time); // Newest first

    // Keep only the 30 most recent backups
    if (files.length > 30) {
      console.log(`[Backup System] Found ${files.length} backups. Cleaning up older ones...`);
      for (let i = 30; i < files.length; i++) {
        fs.unlinkSync(files[i].path);
        console.log(`[Backup System] Deleted old backup file: ${files[i].name}`);
      }
    }
  } catch (err: any) {
    console.error('[Backup System] Failed to clean up old backups:', err.message);
  }
}

function runBackup() {
  ensureBackupDir();
  
  const date = new Date();
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  const hours = String(date.getHours()).padStart(2, '0');
  const minutes = String(date.getMinutes()).padStart(2, '0');
  const seconds = String(date.getSeconds()).padStart(2, '0');
  
  const timestamp = `${year}${month}${day}-${hours}${minutes}${seconds}`;
  const backupFile = path.join(BACKUP_DIR, `backup-${timestamp}.sql`);
  
  console.log(`[Backup System] [${date.toLocaleString()}] Starting database backup...`);
  
  // Check if docker is running and container is active
  const check = spawn('docker', ['ps', '-q', '-f', 'name=supabase_db_lin']);
  let checkOutput = '';
  check.stdout.on('data', (data) => { checkOutput += data.toString(); });
  
  check.on('close', (checkCode) => {
    if (checkCode !== 0 || !checkOutput.trim()) {
      console.error(`[Backup System] Backup execution failed: Docker container 'supabase_db_lin' is not running.`);
      return;
    }
    
    // Run pg_dump inside container using spawn
    const fileStream = fs.createWriteStream(backupFile);
    const pgDump = spawn('docker', ['exec', '-i', 'supabase_db_lin', 'pg_dump', '-U', 'postgres', '-d', 'postgres']);
    
    pgDump.stdout.pipe(fileStream);
    
    let stderr = '';
    pgDump.stderr.on('data', (data) => {
      stderr += data.toString();
    });
    
    pgDump.on('close', (code) => {
      fileStream.close();
      if (code !== 0) {
        console.error(`[Backup System] Backup execution failed with exit code ${code}`);
        console.error(`[Backup System] stderr: ${stderr.trim()}`);
        if (fs.existsSync(backupFile)) {
          fs.unlinkSync(backupFile);
        }
        return;
      }
      
      try {
        if (fs.existsSync(backupFile)) {
          const stats = fs.statSync(backupFile);
          if (stats.size > 0) {
            console.log(`[Backup System] Backup completed successfully!`);
            console.log(`[Backup System] File: ${backupFile} (${stats.size} bytes)`);
            cleanOldBackups();
          } else {
            console.error(`[Backup System] Backup file was created but is empty (0 bytes).`);
            fs.unlinkSync(backupFile);
          }
        } else {
          console.error(`[Backup System] Backup file was not created.`);
        }
      } catch (err: any) {
        console.error(`[Backup System] Error checking backup file: ${err.message}`);
      }
    });
  });
}

function scheduleNextBackup() {
  const now = new Date();
  const target = new Date();
  target.setHours(6, 0, 0, 0); // Target 6:00:00 AM local time
  
  if (now >= target) {
    // If it is already past 6am today, schedule for tomorrow
    target.setDate(target.getDate() + 1);
  }
  
  const msUntilTarget = target.getTime() - now.getTime();
  console.log(`[Backup System] Current local time: ${now.toLocaleString()}`);
  console.log(`[Backup System] Next daily backup scheduled at: ${target.toLocaleString()} (in ${Math.round(msUntilTarget / 1000 / 60)} minutes)`);
  
  setTimeout(() => {
    try {
      runBackup();
    } catch (err: any) {
      console.error(`[Backup System] Error running scheduled backup: ${err.message}`);
    }
    // Schedule the next one for the subsequent day
    scheduleNextBackup();
  }, msUntilTarget);
}

// Start the daemon
console.log('==================================================');
console.log('      LIN Database Backup Daemon Starting');
console.log('==================================================');
ensureBackupDir();

// Run an initial backup check on start to verify Docker connectivity & configuration
console.log('[Backup System] Running startup verification backup...');
runBackup();

// Start the scheduling cycle
scheduleNextBackup();
