export interface WorkspaceSummary {
  id: string
  name: string
  branch: string | null
  hostId: string | null
  state: 'working' | 'permission' | 'done' | 'active' | 'inactive'
  unread: boolean
  terminalCount: number
  lastActivityAt: number | null
  isActiveNow: boolean
}

export interface ThreadSummary {
  sessionId: string
  workspaceId: string
  title: string
  agent: string | null
  running: boolean
  updatedAt: number
  branch: string | null
  hostId: string | null
  hostLabel: string
  state: 'permission' | 'working' | 'done' | 'idle'
}

export interface ProjectSummary {
  id: string
  name: string
  hostId: string | null
  hostLabel: string
  hidden: boolean
  isActive: boolean
  hasUrgent: boolean
  lastActivityAt: number | null
  workspaces: WorkspaceSummary[]
  threads: ThreadSummary[]
}

export interface FocusSettings {
  autoHide: boolean
  autoUnhide: boolean
  inactiveHours: number
}

export interface MachineSummary {
  hostId: string
  label: string
  connected: boolean
  offlineReason: string | null
  projectCount: number
  activeProjects: number
}

export interface FocusSnapshot {
  activeProjects: ProjectSummary[]
  sleepingProjects: ProjectSummary[]
  looseThreads: ThreadSummary[]
  machines: MachineSummary[]
  settings: FocusSettings
  hiddenCount: number
  totalProjects: number
}

declare module 'orca' {
  interface PluginRequests {
    'state.get': { output: FocusSnapshot }
    'sync.hideSleeping': { output: FocusSnapshot }
    'sync.showAll': { output: FocusSnapshot }
    'project.setHidden': {
      input: { projectId: string; hostId: string | null; hidden: boolean }
      output: FocusSnapshot
    }
    'workspace.open': {
      input: { workspaceId: string }
      output: { opened: boolean }
    }
    'settings.update': {
      input: Partial<FocusSettings>
      output: FocusSnapshot
    }
  }

  interface PluginPanelEvents {
    'state.changed': FocusSnapshot
  }
}
