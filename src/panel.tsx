import {
  atom,
  Badge,
  Button,
  Collapsible,
  EmptyState,
  Heading,
  IconButton,
  List,
  ListItem,
  plugin,
  read,
  RelativeTime,
  Row,
  Select,
  Separator,
  set,
  Spinner,
  Stack,
  Switch,
  Text,
  type IconName,
  type Tone,
  type PanelContext
} from 'orca'
import type { FocusSnapshot, ProjectSummary, ThreadSummary, WorkspaceSummary } from './protocol'

const snapshot = atom<FocusSnapshot | null>(null)
const busy = atom(false)

const THRESHOLD_OPTIONS = [
  { value: '0', label: 'Live only' },
  { value: '2', label: '2 hours' },
  { value: '12', label: '12 hours' },
  { value: '24', label: '24 hours' },
  { value: '72', label: '3 days' },
  { value: '168', label: '7 days' }
] as const

async function refresh(): Promise<void> {
  set(busy, true)
  try {
    const next = await plugin.request('state.get')
    set(snapshot, next)
  } finally {
    set(busy, false)
  }
}

async function hideSleeping(): Promise<void> {
  set(busy, true)
  try {
    const next = await plugin.request('sync.hideSleeping')
    set(snapshot, next)
  } finally {
    set(busy, false)
  }
}

async function showAll(): Promise<void> {
  set(busy, true)
  try {
    const next = await plugin.request('sync.showAll')
    set(snapshot, next)
  } finally {
    set(busy, false)
  }
}

async function toggleAutoHide(checked: boolean): Promise<void> {
  set(busy, true)
  try {
    const next = await plugin.request('settings.update', { autoHide: checked })
    set(snapshot, next)
  } finally {
    set(busy, false)
  }
}

async function changeThreshold(value: string): Promise<void> {
  const hours = Number(value)
  if (!Number.isFinite(hours) || hours < 0) return
  set(busy, true)
  try {
    const next = await plugin.request('settings.update', { inactiveHours: hours })
    set(snapshot, next)
  } finally {
    set(busy, false)
  }
}

async function toggleProjectHidden(proj: ProjectSummary): Promise<void> {
  set(busy, true)
  try {
    const next = await plugin.request('project.setHidden', {
      projectId: proj.id,
      hostId: proj.hostId,
      hidden: !proj.hidden
    })
    set(snapshot, next)
  } finally {
    set(busy, false)
  }
}

async function openWorkspace(ws: { id: string }): Promise<void> {
  await plugin.request('workspace.open', { workspaceId: ws.id })
}

function wsTone(ws: WorkspaceSummary): Tone {
  if (ws.state === 'permission') return 'danger'
  if (ws.state === 'working') return 'accent'
  if (ws.unread) return 'warning'
  if (ws.state === 'done' || ws.state === 'active') return 'success'
  return 'neutral'
}

function wsLabel(ws: WorkspaceSummary): string {
  if (ws.state === 'permission') return 'needs input'
  if (ws.state === 'working') return 'working'
  if (ws.unread) return 'unread'
  if (ws.state === 'done') return 'done'
  if (ws.state === 'active') return 'active'
  return 'idle'
}

/** Icon for the machine a host id names — local Mac, SSH host or paired runtime. */
function machineIcon(hostId: string | null): IconName {
  const id = hostId ?? ''
  if (id.startsWith('ssh:')) return 'globe'
  if (id.startsWith('runtime:')) return 'plug'
  return 'database'
}

const THREAD_TONE: Record<ThreadSummary['state'], Tone> = {
  permission: 'danger',
  working: 'accent',
  done: 'success',
  idle: 'neutral'
}

const THREAD_LABEL: Record<ThreadSummary['state'], string> = {
  permission: 'needs input',
  working: 'working',
  done: 'done',
  idle: 'idle'
}

function ThreadRow({ thread }: { thread: ThreadSummary }) {
  const remote = thread.hostLabel !== 'Local'
  const description = thread.branch
    ? remote
      ? `${thread.branch} · ${thread.hostLabel}`
      : thread.branch
    : remote
      ? thread.hostLabel
      : undefined
  return (
    <ListItem
      icon={machineIcon(thread.hostId)}
      title={thread.title}
      description={description}
      onPress={() => openWorkspace({ id: thread.workspaceId })}
    >
      <Row gap="sm" align="center">
        <Badge tone={THREAD_TONE[thread.state]}>{THREAD_LABEL[thread.state]}</Badge>
        <Text muted size="xs">
          <RelativeTime at={thread.updatedAt} />
        </Text>
      </Row>
    </ListItem>
  )
}

/** Traffic light for a project: red needs you, blue running, yellow unread, green ready. */
function projStatus(proj: ProjectSummary): { tone: Tone; label: string } {
  if (proj.workspaces.some((w) => w.state === 'permission')) {
    return { tone: 'danger', label: 'needs input' }
  }
  if (proj.workspaces.some((w) => w.state === 'working')) return { tone: 'accent', label: 'working' }
  if (proj.workspaces.some((w) => w.unread)) return { tone: 'warning', label: 'unread' }
  if (proj.workspaces.some((w) => w.state === 'done' || w.state === 'active')) {
    return { tone: 'success', label: 'ready' }
  }
  return { tone: 'neutral', label: 'idle' }
}

function ProjectCard({ proj, isBusy }: { proj: ProjectSummary; isBusy: boolean }) {
  const status = projStatus(proj)
  return (
    <Stack gap="xs">
      <Row justify="between" align="center" gap="xs">
        <Row gap="xs" align="center">
          {proj.workspaces.length > 0 ? (
            <Button
              variant="ghost"
              size="md"
              icon={machineIcon(proj.hostId)}
              tooltip={`Open ${proj.name}`}
              disabled={isBusy}
              onPress={() => openWorkspace(proj.workspaces[0])}
            >
              {proj.name}
            </Button>
          ) : (
            <Button variant="ghost" size="md" icon={machineIcon(proj.hostId)}>
              {proj.name}
            </Button>
          )}
          <Badge tone={status.tone}>{status.label}</Badge>
          {proj.hidden ? <Badge tone="warning">hidden</Badge> : null}
        </Row>
        <Button
          variant="ghost"
          size="xs"
          disabled={isBusy}
          onPress={() => toggleProjectHidden(proj)}
        >
          {proj.hidden ? 'Show' : 'Hide'}
        </Button>
      </Row>

      {proj.threads.length > 0 ? (
        <List label={proj.name}>
          {proj.threads.map((thread) => (
            <ThreadRow key={thread.sessionId} thread={thread} />
          ))}
        </List>
      ) : proj.workspaces.length > 0 ? (
        <List label={proj.name}>
          {proj.workspaces.map((ws) => {
            const machine =
              ws.hostId && ws.hostId !== 'local'
                ? ws.hostId.startsWith('ssh:')
                  ? ws.hostId.slice(4)
                  : ws.hostId.startsWith('runtime:')
                    ? ws.hostId.slice(8)
                    : ws.hostId
                : null
            const branchLine = ws.branch && ws.branch !== ws.name ? ws.branch : null
            const description = branchLine
              ? machine
                ? `${branchLine} · ${machine}`
                : branchLine
              : machine
                ? machine
                : undefined
            return (
              <ListItem
                key={ws.id}
                title={ws.name}
                description={description}
                icon={machineIcon(ws.hostId)}
                onPress={() => openWorkspace(ws)}
              >
                <Row gap="sm" align="center">
                  <Badge tone={wsTone(ws)}>{wsLabel(ws)}</Badge>
                  {ws.lastActivityAt != null ? (
                    <Text muted size="xs">
                      <RelativeTime at={ws.lastActivityAt} />
                    </Text>
                  ) : null}
                </Row>
              </ListItem>
            )
          })}
        </List>
      ) : (
        <Text muted size="xs">
          No open workspaces
        </Text>
      )}
    </Stack>
  )
}

export function setup(ctx: PanelContext): void {
  ctx.subscriptions.push(plugin.on('state.changed', (next) => set(snapshot, next)))
  void refresh()
}

export default function Panel() {
  const data = read(snapshot)
  const isBusy = read(busy)

  if (!data) {
    return (
      <Row gap="sm" align="center">
        <Spinner label="Loading projects" labelHidden />
        <Text muted size="sm">
          Loading projects...
        </Text>
      </Row>
    )
  }

  const thresholdValue = String(data.settings.inactiveHours)
  const thresholdKnown = THRESHOLD_OPTIONS.some((o) => o.value === thresholdValue)
  const selectOptions = thresholdKnown
    ? THRESHOLD_OPTIONS
    : [...THRESHOLD_OPTIONS, { value: thresholdValue, label: `${thresholdValue} hours` }]

  return (
    <Stack gap="md">
      <Row justify="between" align="center">
        <Heading level={2}>Focus Sidebar</Heading>
        <IconButton
          icon="refresh"
          label="Refresh"
          variant="ghost"
          size="xs"
          disabled={isBusy}
          onPress={refresh}
        />
      </Row>

      <Stack gap="xs">
        <Switch
          label="Auto-hide sleeping in sidebar"
          checked={data.settings.autoHide}
          disabled={isBusy}
          onChange={toggleAutoHide}
        />
        <Select
          label="Sleeping after"
          value={thresholdValue}
          options={selectOptions}
          disabled={isBusy}
          onChange={changeThreshold}
        />
        <Row gap="xs" wrap>
          <Button
            size="xs"
            variant="outline"
            disabled={isBusy || data.sleepingProjects.length === 0}
            onPress={hideSleeping}
          >
            Hide sleeping ({data.sleepingProjects.filter((p) => !p.hidden).length})
          </Button>
          <Button
            size="xs"
            variant="ghost"
            disabled={isBusy || data.hiddenCount === 0}
            onPress={showAll}
          >
            Show all ({data.hiddenCount})
          </Button>
        </Row>
      </Stack>

      <Separator />

      <Stack gap="xs">
        <Row justify="between" align="center">
          <Heading level={3}>Machines</Heading>
          <Badge tone="accent">{String(data.machines.length)}</Badge>
        </Row>
        <List label="Machines">
          {data.machines.map((m) => (
            <ListItem
              key={m.hostId}
              icon={machineIcon(m.hostId)}
              title={m.hostId === 'local' ? undefined : m.label}
            >
              <Row gap="xs" align="center">
                <Badge tone={m.connected ? 'success' : 'warning'}>
                  {m.connected ? 'connected' : (m.offlineReason ?? 'offline')}
                </Badge>
                <Text size="xs" muted>
                  {m.projectCount} projects
                  {m.activeProjects > 0 ? ` · ${m.activeProjects} active` : ''}
                </Text>
              </Row>
            </ListItem>
          ))}
        </List>
      </Stack>

      {data.looseThreads.length > 0 ? (
        <Stack gap="xs">
          <Row justify="between" align="center">
            <Heading level={3}>Threads</Heading>
            <Badge tone="accent">{String(data.looseThreads.length)}</Badge>
          </Row>
          <List label="Threads">
            {data.looseThreads.map((thread) => (
              <ThreadRow key={thread.sessionId} thread={thread} />
            ))}
          </List>
        </Stack>
      ) : null}

      <Stack gap="sm">
        <Row justify="between" align="center">
          <Heading level={3}>Active & Recent</Heading>
          <Badge tone="accent">{String(data.activeProjects.length)}</Badge>
        </Row>

        {data.activeProjects.length === 0 ? (
          <EmptyState
            icon="filter"
            title="No active projects"
            description="Projects with running agents, unread threads, or recent activity appear here."
          />
        ) : (
          <Stack gap="sm">
            {data.activeProjects.map((proj) => (
              <ProjectCard
                key={`${proj.hostId ?? 'local'}::${proj.id}`}
                proj={proj}
                isBusy={isBusy}
              />
            ))}
          </Stack>
        )}
      </Stack>

      <Separator />

      <Collapsible
        title={`Sleeping (${data.sleepingProjects.length})`}
        description={
          data.hiddenCount > 0 ? `${data.hiddenCount} hidden in sidebar` : 'All visible in sidebar'
        }
        defaultOpen={false}
      >
        {data.sleepingProjects.length === 0 ? (
          <Text muted size="xs">
            No sleeping projects.
          </Text>
        ) : (
          <Stack gap="sm">
            {data.sleepingProjects.map((proj) => (
              <ProjectCard
                key={`${proj.hostId ?? 'local'}::${proj.id}`}
                proj={proj}
                isBusy={isBusy}
              />
            ))}
          </Stack>
        )}
      </Collapsible>
    </Stack>
  )
}
