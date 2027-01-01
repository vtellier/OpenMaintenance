import { Trans } from '@lingui/react/macro'
import { InvitesApi } from '@generated/api'
import { apiConfig } from '@/api/config'
import { InvitesPanel } from '@/components/InvitesPanel'
import type { InvitesSource } from '@/components/InvitesPanel'
import { adminInviteNote, cancelInvite, createInvite } from '@/lib/instance'

const invitesApi = new InvitesApi(apiConfig)

const source: InvitesSource = {
  list: signal => invitesApi.listInvites({ signal }),
  create: () => createInvite(window.location.origin, invitesApi),
  cancel: id => cancelInvite(id, invitesApi),
}

/** The admin's invites, in Settings → Instance (doc/gui/settings.md). */
export function AdminInvites() {
  return (
    <InvitesPanel
      source={source}
      heading={<h3 className="settings-subsection__title"><Trans>Invites</Trans></h3>}
      note={adminInviteNote()}
      className="settings-subsection"
    />
  )
}
