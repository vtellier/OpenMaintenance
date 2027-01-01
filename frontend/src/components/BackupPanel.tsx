import { useEffect, useState } from 'react'
import { Trans } from '@lingui/react/macro'
import { SystemApi } from '@generated/api'
import { apiConfig } from '@/api/config'
import { BackupSummary, backupSummaryOf, unknownBackupSummary } from '@/lib/backups'
import { formatFileSize } from '@/lib/format'
import { relativeTime } from '@/lib/timestamp'

const systemApi = new SystemApi(apiConfig)

/**
 * Settings → Instance → Backup (doc/gui/settings.md): the backup
 * configuration and the backups made so far. Only rendered where the backups
 * are shown (an admin, or an open instance): the route answers 403 otherwise.
 */
export function BackupPanel() {
  // Null until the backup status has loaded: the panel shows only its title.
  const [backups, setBackups] = useState<BackupSummary | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    async function load() {
      let summary = unknownBackupSummary()
      try {
        summary = backupSummaryOf(await systemApi.getBackupStatus({ signal }))
      } catch {
        // Shown as unknown, with no error.
      }
      if (signal.aborted) return
      setBackups(summary)
    }
    load()
    return () => controller.abort()
  }, [])

  return (
    <div className="settings-subsection">
      <div className="settings-subsection__header">
        <h3 className="settings-subsection__title"><Trans>Backup</Trans></h3>
      </div>
      {backups && (
        <>
          <p className="settings-about__line"><Trans>Status: {backups.status}</Trans></p>
          <p className="settings-about__line"><Trans>Directory: {backups.directory}</Trans></p>
          <p className="settings-about__line"><Trans>Retention: {backups.retention}</Trans></p>
          {backups.files && (
            <div className="backup-files">
              {backups.files.length === 0
                ? <p className="backup-files__empty"><Trans>No backups yet.</Trans></p>
                : (
                  <div className="backup-file-list">
                    {backups.files.map(f => (
                      <div key={f.name} className="backup-file-item">
                        <span className="backup-file-item__name">{f.name}</span>
                        <span className="backup-file-item__size">{formatFileSize(f.size)}</span>
                        <span className="backup-file-item__date">{relativeTime(f.createdAt)}</span>
                      </div>
                    ))}
                  </div>
                )}
            </div>
          )}
        </>
      )}
    </div>
  )
}
