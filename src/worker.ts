import type { OrcaWorkerApi } from 'orca/worker'
import type {
  FocusSettings,
  FocusSnapshot,
  MachineSummary,
  ProjectSummary,
  ThreadSummary,
  WorkspaceSummary
} from './protocol'

const DEFAULT_SETTINGS: FocusSettings = {
  autoHide: false,
  autoUnhide: true,
  inactiveHours: 24
}

function parseSettings(raw: Record<string, unknown>): FocusSettings {
  const autoHide = typeof raw.autoHide === 'boolean' ? raw.autoHide : DEFAULT_SETTINGS.autoHide
  const autoUnhide =
    typeof raw.autoUnhide === 'boolean' ? raw.autoUnhide : DEFAULT_SETTINGS.autoUnhide
  const inactiveHours =
    typeof raw.inactiveHours === 'number' && Number.isFinite(raw.inactiveHours) && raw.inactiveHours >= 0
      ? raw.inactiveHours
      : DEFAULT_SETTINGS.inactiveHours
  return { autoHide, autoUnhide, inactiveHours }
}

function hostLabel(hostId: string | null): string {
  if (!hostId || hostId === 'local') return 'Local'
  if (hostId.startsWith('ssh:')) return hostId.slice(4)
  if (hostId.startsWith('runtime:')) return hostId.slice(8)
  return hostId
}

type SessionRow = {
  sessionId?: string | null
  title: string | null
  agent: string | null
  running: boolean
  updatedAt: number
  branch: string | null
  hostId: string
  workspaceId: string | null
}

type WorkspaceStatus = 'working' | 'permission' | 'done' | 'active' | 'inactive'

function threadStateOf(status: WorkspaceStatus | undefined, running: boolean, hasSession: boolean): ThreadSummary['state'] {
  if (status === 'permission') return 'permission'
  if (running || status === 'working') return 'working'
  if (hasSession || status === 'done' || status === 'active') return 'done'
  return 'idle'
}

function toThread(
  session: SessionRow,
  status: { state: WorkspaceStatus; lastActivityAt: number | null } | undefined
): ThreadSummary {
  const running = Boolean(session.running)
  return {
    sessionId: session.sessionId ?? session.workspaceId ?? '',
    workspaceId: session.workspaceId ?? '',
    title: session.title?.trim() || 'Untitled thread',
    agent: session.agent,
    running,
    updatedAt: session.updatedAt,
    branch: session.branch,
    hostId: session.hostId,
    hostLabel: hostLabel(session.hostId),
    state: threadStateOf(status?.state, running, true)
  }
}

function isWorkspaceActiveNow(ws: {
  status?: {
    state: 'working' | 'permission' | 'done' | 'active' | 'inactive'
    unread: boolean
    terminalCount: number
  }
}): boolean {
  const st = ws.status
  if (!st) return false
  if (st.state === 'working' || st.state === 'permission' || st.state === 'active') return true
  if (st.unread) return true
  return false
}

function isWorkspaceUrgent(ws: WorkspaceSummary): boolean {
  return ws.state === 'working' || ws.state === 'permission' || ws.unread
}

export default function activate(orca: OrcaWorkerApi): () => void {
  let syncTimer: ReturnType<typeof setTimeout> | null = null
  let syncing = false

  async function readSettings(): Promise<FocusSettings> {
    const raw = await orca.settings.get()
    return parseSettings(raw)
  }

  async function buildSnapshot(): Promise<FocusSnapshot> {
    const [settings, projectRes, wsRes, sessionsRes] = await Promise.all([
      readSettings(),
      orca.host.call('project.list'),
      orca.host.call('workspace.list', { includeStatus: true }),
      orca.host.call('agent.listSessions', { limit: 200 }).catch(() => null)
    ])
    const sessions = sessionsRes?.sessions ?? []

    const now = Date.now()
    const thresholdMs = settings.inactiveHours * 3600_000

    const wsByProject = new Map<string, WorkspaceSummary[]>()
    for (const ws of wsRes.workspaces) {
      if (!ws.projectId) continue
      const key = `${ws.hostId ?? 'local'}::${ws.projectId}`
      const state = ws.status?.state ?? 'inactive'
      const summary: WorkspaceSummary = {
        id: ws.id,
        name: ws.name,
        branch: ws.branch,
        hostId: ws.hostId,
        state,
        unread: ws.status?.unread ?? false,
        terminalCount: ws.status?.terminalCount ?? 0,
        lastActivityAt: ws.status?.lastActivityAt ?? null,
        isActiveNow: isWorkspaceActiveNow(ws)
      }
      const list = wsByProject.get(key)
      if (list) list.push(summary)
      else wsByProject.set(key, [summary])
    }

    const wsStatusById = new Map<
      string,
      { state: WorkspaceStatus; lastActivityAt: number | null }
    >()
    for (const w of wsRes.workspaces) {
      if (w.status) wsStatusById.set(w.id, { state: w.status.state, lastActivityAt: w.status.lastActivityAt })
    }

    const sessionsByWs = new Map<string, SessionRow[]>()
    for (const s of sessions as SessionRow[]) {
      if (!s.workspaceId) continue
      if (!s.running && (thresholdMs <= 0 || now - s.updatedAt > thresholdMs)) continue
      const list = sessionsByWs.get(s.workspaceId)
      if (list) list.push(s)
      else sessionsByWs.set(s.workspaceId, [s])
    }

    const looseThreads: ThreadSummary[] = []
    for (const w of wsRes.workspaces) {
      if (w.projectId) continue
      const status = wsStatusById.get(w.id)
      const session = sessionsByWs.get(w.id)?.[0]
      if (session) {
        looseThreads.push(toThread(session, status))
      } else {
        const running = status?.state === 'working' || status?.state === 'permission'
        looseThreads.push({
          sessionId: w.id,
          workspaceId: w.id,
          title: w.name,
          agent: null,
          running,
          updatedAt: status?.lastActivityAt ?? now,
          branch: w.branch,
          hostId: w.hostId,
          hostLabel: hostLabel(w.hostId),
          state: threadStateOf(status?.state, running, false)
        })
      }
    }
    looseThreads.sort((a, b) => Number(b.running) - Number(a.running) || b.updatedAt - a.updatedAt)

    const activeProjects: ProjectSummary[] = []
    const sleepingProjects: ProjectSummary[] = []
    let hiddenCount = 0

    for (const proj of projectRes.projects) {
      const key = `${proj.hostId ?? 'local'}::${proj.id}`
      const workspaces = wsByProject.get(key) ?? []

      workspaces.sort((a, b) => {
        const uDiff = Number(isWorkspaceUrgent(b)) - Number(isWorkspaceUrgent(a))
        if (uDiff !== 0) return uDiff
        const aDiff = Number(b.isActiveNow) - Number(a.isActiveNow)
        if (aDiff !== 0) return aDiff
        return (b.lastActivityAt ?? 0) - (a.lastActivityAt ?? 0)
      })

      let lastActivityAt: number | null = null
      let hasUrgent = false
      let isActive = false

      for (const ws of workspaces) {
        if (ws.lastActivityAt != null && (lastActivityAt == null || ws.lastActivityAt > lastActivityAt)) {
          lastActivityAt = ws.lastActivityAt
        }
        if (isWorkspaceUrgent(ws)) hasUrgent = true
        if (ws.isActiveNow) {
          isActive = true
        } else if (thresholdMs > 0 && ws.lastActivityAt != null && now - ws.lastActivityAt < thresholdMs) {
          isActive = true
        }
      }

      const hidden = Boolean(proj.hidden)
      if (hidden) hiddenCount += 1

      const threads: ThreadSummary[] = []
      for (const w of workspaces) {
        for (const s of sessionsByWs.get(w.id) ?? []) {
          threads.push(toThread(s, wsStatusById.get(w.id)))
        }
      }
      threads.sort((a, b) => b.updatedAt - a.updatedAt)

      const summary: ProjectSummary = {
        id: proj.id,
        name: proj.name,
        hostId: proj.hostId,
        hostLabel: hostLabel(proj.hostId),
        hidden,
        isActive,
        hasUrgent,
        lastActivityAt,
        workspaces,
        threads: threads.slice(0, 5)
      }

      if (isActive) activeProjects.push(summary)
      else sleepingProjects.push(summary)
    }

    const sortProjects = (a: ProjectSummary, b: ProjectSummary) => {
      const uDiff = Number(b.hasUrgent) - Number(a.hasUrgent)
      if (uDiff !== 0) return uDiff
      const tDiff = (b.lastActivityAt ?? 0) - (a.lastActivityAt ?? 0)
      if (tDiff !== 0) return tDiff
      return a.name.localeCompare(b.name)
    }

    activeProjects.sort(sortProjects)
    sleepingProjects.sort(sortProjects)

    const hostKey = (h: string | null | undefined): string =>
      !h || h === 'local' ? 'local' : h
    const skippedHosts = new Map<string, string>()
    for (const s of wsRes.skippedHosts ?? []) skippedHosts.set(hostKey(s.hostId), s.reason)

    const projectCountByHost = new Map<string, number>()
    for (const p of projectRes.projects) {
      const k = hostKey(p.hostId)
      projectCountByHost.set(k, (projectCountByHost.get(k) ?? 0) + 1)
    }

    const machineKeys = new Set<string>(['local'])
    for (const k of projectCountByHost.keys()) machineKeys.add(k)
    for (const w of wsRes.workspaces) machineKeys.add(hostKey(w.hostId))
    for (const k of skippedHosts.keys()) machineKeys.add(k)

    const machines: MachineSummary[] = [...machineKeys].map((k) => {
      const offlineReason = skippedHosts.get(k) ?? null
      return {
        hostId: k,
        label: hostLabel(k),
        connected: offlineReason === null,
        offlineReason,
        projectCount: projectCountByHost.get(k) ?? 0,
        activeProjects: activeProjects.filter((p) => hostKey(p.hostId) === k).length
      }
    })
    machines.sort((a, b) => {
      if (a.hostId === 'local') return -1
      if (b.hostId === 'local') return 1
      return a.label.localeCompare(b.label)
    })

    return {
      activeProjects,
      sleepingProjects,
      looseThreads,
      machines,
      settings,
      hiddenCount,
      totalProjects: projectRes.projects.length
    }
  }

  async function updateStatusBar(snap: FocusSnapshot): Promise<void> {
    const activeN = snap.activeProjects.length
    const hiddenN = snap.hiddenCount
    const text = snap.settings.autoHide
      ? `Focus: ${activeN} active${hiddenN > 0 ? ` · ${hiddenN} hidden` : ''}`
      : `Focus: Off${hiddenN > 0 ? ` (${hiddenN} hidden)` : ''}`
    const tone = snap.settings.autoHide ? 'accent' : 'neutral'
    const tooltip = snap.settings.autoHide
      ? `Auto-hide ON (${snap.settings.inactiveHours}h threshold). Click to turn off.`
      : 'Auto-hide OFF. Click to enable auto-hiding sleeping projects.'

    await orca.host.call('statusBar.update', {
      id: 'focus-status',
      text,
      tone,
      tooltip,
      visible: true
    })
  }

  async function publishSnapshot(snap?: FocusSnapshot): Promise<FocusSnapshot> {
    const current = snap ?? (await buildSnapshot())
    await updateStatusBar(current).catch(() => {})
    orca.panels.post('state.changed', current)
    return current
  }

  async function runAutoSync(): Promise<FocusSnapshot> {
    if (syncing) return buildSnapshot()
    syncing = true
    try {
      const snap = await buildSnapshot()
      if (!snap.settings.autoHide) {
        return publishSnapshot(snap)
      }

      let changed = false
      for (const proj of snap.sleepingProjects) {
        if (!proj.hidden) {
          await orca.host
            .call('project.setHidden', {
              projectId: proj.id,
              ...(proj.hostId ? { hostId: proj.hostId } : {}),
              hidden: true
            })
            .then(() => {
              changed = true
            })
            .catch((err) => {
              orca.log(`Failed to hide ${proj.name}: ${String(err)}`)
            })
        }
      }

      if (snap.settings.autoUnhide) {
        for (const proj of snap.activeProjects) {
          if (proj.hidden) {
            await orca.host
              .call('project.setHidden', {
                projectId: proj.id,
                ...(proj.hostId ? { hostId: proj.hostId } : {}),
                hidden: false
              })
              .then(() => {
                changed = true
              })
              .catch((err) => {
                orca.log(`Failed to unhide ${proj.name}: ${String(err)}`)
              })
          }
        }
      }

      return publishSnapshot(changed ? undefined : snap)
    } finally {
      syncing = false
    }
  }

  async function hideSleepingNow(): Promise<FocusSnapshot> {
    const snap = await buildSnapshot()
    for (const proj of snap.sleepingProjects) {
      if (!proj.hidden) {
        await orca.host
          .call('project.setHidden', {
            projectId: proj.id,
            ...(proj.hostId ? { hostId: proj.hostId } : {}),
            hidden: true
          })
          .catch(() => {})
      }
    }
    return publishSnapshot()
  }

  async function showAllProjects(): Promise<FocusSnapshot> {
    const snap = await buildSnapshot()
    const all = [...snap.activeProjects, ...snap.sleepingProjects]
    for (const proj of all) {
      if (proj.hidden) {
        await orca.host
          .call('project.setHidden', {
            projectId: proj.id,
            ...(proj.hostId ? { hostId: proj.hostId } : {}),
            hidden: false
          })
          .catch(() => {})
      }
    }
    return publishSnapshot()
  }

  function scheduleSync(delayMs = 500): void {
    if (syncTimer) clearTimeout(syncTimer)
    syncTimer = setTimeout(() => {
      syncTimer = null
      void runAutoSync()
    }, delayMs)
  }

  // Panel request handlers
  orca.panels.handle('state.get', async () => publishSnapshot())

  orca.panels.handle('sync.hideSleeping', async () => hideSleepingNow())

  orca.panels.handle('sync.showAll', async () => showAllProjects())

  orca.panels.handle('project.setHidden', async ({ projectId, hostId, hidden }) => {
    await orca.host.call('project.setHidden', {
      projectId,
      ...(hostId ? { hostId } : {}),
      hidden
    })
    return publishSnapshot()
  })

  orca.panels.handle('workspace.open', async ({ workspaceId }) => {
    const res = await orca.host.call('workspace.open', { workspaceId })
    return { opened: Boolean(res.opened) }
  })

  orca.panels.handle('settings.update', async (patch) => {
    if (typeof patch.autoHide === 'boolean') {
      await orca.settings.set('autoHide', patch.autoHide)
    }
    if (typeof patch.autoUnhide === 'boolean') {
      await orca.settings.set('autoUnhide', patch.autoUnhide)
    }
    if (typeof patch.inactiveHours === 'number' && Number.isFinite(patch.inactiveHours) && patch.inactiveHours >= 0) {
      await orca.settings.set('inactiveHours', patch.inactiveHours)
    }
    return runAutoSync()
  })

  // Commands
  const disposables = [
    orca.commands.register('focus-sidebar.hideSleeping', async () => {
      await hideSleepingNow()
    }),
    orca.commands.register('focus-sidebar.showAll', async () => {
      await showAllProjects()
    }),
    orca.commands.register('focus-sidebar.toggleAutoHide', async () => {
      const current = await readSettings()
      await orca.settings.set('autoHide', !current.autoHide)
      await runAutoSync()
    }),
    orca.events.on('agent.status.changed', () => scheduleSync(400)),
    orca.events.on('workspace.created', () => scheduleSync(400)),
    orca.events.on('workspace.removed', () => scheduleSync(400)),
    orca.events.on('workspace.changed', () => scheduleSync(600)),
    orca.settings.onDidChange(() => scheduleSync(200))
  ]

  // Periodic check for time-based inactivity expiration
  const interval = setInterval(() => {
    void runAutoSync()
  }, 60_000)
  // Node timers carry `unref`; the DOM lib types setInterval as a bare `number`.
  const nodeTimer = interval as unknown as { unref?: () => void }
  nodeTimer.unref?.()

  // Initial sync on startup
  void runAutoSync()

  return () => {
    if (syncTimer) clearTimeout(syncTimer)
    clearInterval(interval)
    for (const d of disposables) d.dispose()
  }
}
