import { t } from '../../i18n/locale';

/** Native diagnostics stay in logs; storage APIs expose stable codes. */
export function storageErrorMessage(code: string): string {
  switch (code) {
    case 'STORAGE_POINTER_INVALID':
    case 'STORAGE_POINTER_UNREADABLE': return t('无法读取有效的工程目录记录。请保留原目录并检查 data-dir.json。');
    case 'STORAGE_RELOCATION_INVALID': return t('迁移目录或任务无效，请重新选择绝对路径。');
    case 'STORAGE_RELOCATION_UNAVAILABLE': return t('当前运行模式不支持迁移，请在未固定存储路径的桌面应用中重试。');
    case 'STORAGE_RELOCATION_LOW_SPACE': return t('目标磁盘空间不足，请释放空间或选择其他目录。');
    case 'STORAGE_RELOCATION_CONFLICT': return t('迁移目录存在冲突。请选择空目录，并避免路径重叠或符号链接。');
    case 'STORAGE_RELOCATION_BUSY': return t('工程库或迁移任务正在使用中，请完成当前操作后重试。');
    case 'STORAGE_RELOCATION_RECOVERY_REQUIRED': return t('目录切换尚未恢复。请保留原目录与迁移记录，检查恢复状态后重试。');
    case 'STORAGE_RELOCATION_FAILED': return t('存储迁移失败，原目录已保留。请检查目标目录和应用日志。');
    default: return code;
  }
}
