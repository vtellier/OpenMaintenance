import { useMemo } from 'react'
import { Trans } from '@lingui/react/macro'
import { InvitesApi, SpacesApi } from '@generated/api'
import { apiConfig } from '@/api/config'
import { InvitesPanel } from '@/components/InvitesPanel'
import type { InvitesSource } from '@/components/InvitesPanel'
import { cancelSpaceInvite, createSpaceInvite, spaceInviteNote } from '@/lib/spaceInvites'

const invitesApi = new InvitesApi(apiConfig)
const spacesApi = new SpacesApi(apiConfig)

/** The invites into a space, on its page (doc/gui/spaces.md, "Invites"). */
export function SpaceInvites({ slug, name }: { slug: string, name: string }) {
  const source = useMemo<InvitesSource>(() => ({
    list: signal => spacesApi.listSpaceInvites({ slug }, { signal }),
    create: () => createSpaceInvite(slug, window.location.origin, spacesApi),
    cancel: id => cancelSpaceInvite(id, invitesApi),
  }), [slug])
  return (
    <InvitesPanel
      source={source}
      heading={<h2 className="settings-section__title settings-section__title--inline"><Trans>Invites</Trans></h2>}
      note={spaceInviteNote(name)}
    />
  )
}
