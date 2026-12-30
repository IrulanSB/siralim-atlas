/**
 * Command Palette "Export backup" action: same backup+timestamp helpers as Settings so the
 * "Last export" reminder clears no matter which entry point the user exports from.
 */
import {
  downloadBackup, exportBackup, type BackupStorage, type BackupV1,
} from '../../lib/backup';
import { writeLastExport } from '../../lib/lastExport';
import type { Build } from '../../lib/types';

export interface CommandPaletteExportOptions {
  now?: Date;
  download?: (backup: BackupV1) => void;
}

export function runCommandPaletteBackupExport(
  storage: BackupStorage | null | undefined,
  builds: Build[],
  options: CommandPaletteExportOptions = {},
): BackupV1 | null {
  if (!storage) return null;
  const backup = exportBackup(storage, builds);
  const download = options.download ?? downloadBackup;
  download(backup);
  writeLastExport(storage, options.now ?? new Date());
  return backup;
}
