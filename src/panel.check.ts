import { defineCheck } from 'orca/testing'

const now = Date.now()
const HOUR = 3600_000
const DAY = 24 * HOUR

export default defineCheck({
  demo: {
    theme: 'dark',
    settings: { autoHide: false, autoUnhide: true, inactiveHours: 24 },
    results: {
      'project.list': {
        projects: [
          { id: 'p-acme', name: 'acme-web', kind: 'git', hostId: null, path: '/Users/you/dev/acme-web' },
          { id: 'p-design', name: 'design-system', kind: 'git', hostId: null, path: '/Users/you/dev/design-system' },
          { id: 'p-mobile', name: 'mobile-app', kind: 'git', hostId: 'ssh:vps', path: '/home/you/projects/mobile-app' },
          { id: 'p-docs', name: 'docs-site', kind: 'git', hostId: null, path: '/Users/you/dev/docs-site', hidden: true },
          { id: 'p-old', name: 'archive-2024', kind: 'folder', hostId: null, path: '/Users/you/archive-2024' }
        ],
        truncated: false
      },
      'workspace.list': {
        workspaces: [
          {
            id: 'w-acme-main',
            kind: 'worktree',
            name: 'acme-web',
            projectId: 'p-acme',
            path: '/Users/you/dev/acme-web',
            branch: 'main',
            hostId: null,
            status: { state: 'working', unread: false, terminalCount: 2, lastActivityAt: now - 2 * 60_000 }
          },
          {
            id: 'w-acme-feat',
            kind: 'worktree',
            name: 'feat-checkout',
            projectId: 'p-acme',
            path: '/Users/you/dev/acme-web-feat-checkout',
            branch: 'feat/checkout',
            hostId: null,
            status: { state: 'permission', unread: true, terminalCount: 1, lastActivityAt: now - 5 * 60_000 }
          },
          {
            id: 'w-design',
            kind: 'folder',
            name: 'design-system',
            projectId: 'p-design',
            path: '/Users/you/dev/design-system',
            branch: 'main',
            hostId: null,
            status: { state: 'inactive', unread: true, terminalCount: 0, lastActivityAt: now - 3 * HOUR }
          },
          {
            id: 'w-mobile',
            kind: 'worktree',
            name: 'mobile-app',
            projectId: 'p-mobile',
            path: '/home/you/projects/mobile-app',
            branch: 'main',
            hostId: 'ssh:vps',
            status: { state: 'inactive', unread: false, terminalCount: 0, lastActivityAt: now - 6 * HOUR }
          },
          {
            id: 'w-docs',
            kind: 'folder',
            name: 'docs-site',
            projectId: 'p-docs',
            path: '/Users/you/dev/docs-site',
            branch: 'main',
            hostId: null,
            status: { state: 'inactive', unread: false, terminalCount: 0, lastActivityAt: now - 2 * DAY }
          },
          {
            id: 'w-old',
            kind: 'folder',
            name: 'archive-2024',
            projectId: 'p-old',
            path: '/Users/you/archive-2024',
            branch: null,
            hostId: null,
            status: { state: 'inactive', unread: false, terminalCount: 0, lastActivityAt: now - 400 * DAY }
          }
        ],
        truncated: false,
        skippedHosts: [{ hostId: 'runtime:wsl:devbox', reason: 'offline' }]
      },
      'statusBar.update': { ok: true },
      'project.setHidden': (params: { hostId?: string; hidden: boolean }) => ({
        hostId: params.hostId ?? 'local',
        hidden: params.hidden
      })
    }
  }
})
