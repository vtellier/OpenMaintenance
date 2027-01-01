import { Trans } from '@lingui/react/macro'
import { AccountsPanel } from '@/components/AccountsPanel'
import { BackupPanel } from '@/components/BackupPanel'
import { AdminInvites } from '@/components/AdminInvites'
import type { InstanceAccess } from '@/lib/instance'

/**
 * Settings → Instance (doc/gui/settings.md): shown to admins, and on an open
 * instance, where it holds only Backup. `me` is the signed-in username, null
 * on an open instance.
 */
export function InstanceSection({ access, me }: { access: InstanceAccess, me: string | null }) {
  return (
    <section className="settings-section">
      <h2 className="settings-section__title"><Trans>Instance</Trans></h2>
      {access.accounts && me !== null && <AccountsPanel me={me} />}
      {access.accounts && <AdminInvites />}
      <BackupPanel />
    </section>
  )
}
