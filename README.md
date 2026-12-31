# Focus Sidebar for Orca

**Auto-hide sleeping projects in Orca's left sidebar — and keep an activity-sorted view of everything you actually work on.**

![Focus Sidebar panel](docs/screenshot.png)

If your Orca sidebar has grown into a wall of projects nobody has touched for weeks, this plugin cleans it up:

- **Auto-hide** — projects with no active agent, no unread threads and no recent activity are hidden from the left sidebar automatically, exactly like Orca's own *Hide Project*.
- **Auto-show** — the moment something happens in a hidden project (an agent starts, a thread gets unread), it comes back on its own.
- **Focus Sidebar panel** — a right-side panel with *Active & Recent* on top (running agents and unread threads first, then recency) and every sleepy project collapsed into one **Sleeping** group. Project names are set larger and bold so the list reads at a glance, and clicking one opens its most relevant workspace.
- **Threads, like the sidebar** — every project lists its live and recent agent threads by title, with the same state lights, and threads that belong to no project (a session living outside any branch) get their own **Threads** section at the top of the panel — so they are visible too. Click a thread to open its workspace.
- **Machine icons, like the left sidebar** — every project and workspace carries a small machine glyph from Orca's own set (`terminal`/`globe`/`plug`) instead of spelled-out host names, and remote workspaces read the way Orca labels them: `main · VPS`.
- **Status lights** — every project and workspace carries a colored state pill: green `ready` when the work is done or the agent is active, blue `working`, yellow `unread`, red `needs input`, gray `idle`.
- **Machines at a glance** — a strip under the controls shows every machine (this Mac, SSH hosts) with a `connected`/`offline` badge and per-machine project counts.
- **Status bar + commands** — a `Focus` status-bar counter and three Command Palette commands, so you never have to open the panel for the common moves.

## Install

```sh
orca plugin install zaharenok/orca-focus-sidebar
```

Orca asks for approval before a plugin that runs code may start — review the listed access and re-run the `--approve` command Orca prints:

```sh
orca plugin install zaharenok/orca-focus-sidebar --approve ap1-…
```

Requires Orca with plugin support (Host API 1.9+ for hiding projects programmatically). Installs track release tags (`vX.Y.Z`), so `orca plugin update zaharenok.focus-sidebar` moves you to the newest release.

## How it works

The plugin's worker listens to `agent.status.changed` and `workspace.created/removed/changed`, plus a once-a-minute timer for the time-based threshold, and recomputes which projects are sleeping:

- A project is **active** if any of its workspaces has a working agent, needs permission, has unread threads, or saw activity within the threshold.
- Everything else is **sleeping**. With auto-hide on, sleeping projects get hidden from the sidebar; with *auto-show* on (default), they return as soon as they become active again.

The panel just renders that snapshot: projects sorted by urgency, then by last activity, with sleeping ones grouped at the bottom. Clicking a workspace opens it (`workspace.open`); the `Hide`/`Show` buttons per project do what Orca's own *Hide Project* does — view-only, your terminals and agents keep running.

## Settings

| Setting | Default | What it does |
| --- | --- | --- |
| `autoHide` | off | Hide sleeping projects from the left sidebar automatically. |
| `autoUnhide` | on | Show a project again as soon as it becomes active. |
| `inactiveHours` | 24 | Hours without activity before a project counts as sleeping. `0` = only live/unread workspaces are active. |

The panel exposes all three: the **Auto-hide** switch, the **Sleeping after** threshold (`Live only`, `2h`, `12h`, `24h`, `3d`, `7d`), and one-click **Hide sleeping** / **Show all** buttons.

## Commands

Open the Command Palette (`Cmd/Ctrl+Shift+P`) and type "Focus":

- `Focus Sidebar: Hide Sleeping Projects`
- `Focus Sidebar: Show All Projects`
- `Focus Sidebar: Toggle Auto-Hide Sleeping Projects`

The status-bar `Focus` item shows `Focus: N active · M hidden` (or `Focus: Off`) and toggles auto-hide on click.

## What it can access

The plugin asks for exactly what it needs, and Orca shows the full list before install:

| Capability | Why |
| --- | --- |
| `workspace:read`, `agent:read` | Read your projects, workspaces and agent status; get notified when they change. |
| `history:read` | Read Agent Session History for thread titles, running state and recency. |
| `workspace:write` | Hide/show projects in the sidebar (`project.setHidden`), open workspaces (`workspace.open`). |
| `settings:own`, `storage:own` | Store its own settings (threshold, auto-hide). |
| Trusted worker | Run its own Node.js process on the Orca host. |

Nothing leaves your machine; there is no network access and no telemetry.

## Limitations

Orca's plugin API does not expose **paired environments** (a remote Orca runtime paired through *Environments*): `project.list` and `workspace.list` explicitly skip them — *"Workspaces on other paired computers are not listed"* — and the local Agent Session History contains no sessions from them. A machine group that Orca's own sidebar shows from such an environment will not appear in this panel until Orca publishes an API for it. Local, SSH and WSL machines are fully covered.

Thread titles come from Orca's Agent Session History (Settings → Agent Session History); with it switched off the panel falls back to workspace names.

## Development

```sh
orca plugin validate .   # manifest + structure
orca plugin check .      # renders each panel scenario in src/panel.check.ts
npx -y -p typescript tsc -p .   # type-check against `orca plugin types` output in .orca/types
orca plugin dev watch .  # load this folder as a dev plugin, stream logs, hot-reload
```

There is no build step: Orca transpiles `src/worker.ts` and `src/panel.tsx` when it loads them. `src/protocol.ts` types the requests both sides speak.

To publish a change: commit, `git push`, then

```sh
orca plugin update zaharenok.focus-sidebar
```

Install with `--ref main` to track the branch: every push is then one `orca plugin update` away. The plain install in [Install](#install) tracks release tags instead, so end users only get tagged releases.

Orca names the publisher from where the plugin is installed from (the GitHub owner for a repository install). Plugin authoring reference: https://github.com/stablyai/orca/blob/main/docs/reference/plugin-authoring.md

## Uninstall

```sh
orca plugin uninstall zaharenok.focus-sidebar
```

Hidden projects stay hidden after uninstall — run *Show all* (or use Orca's **Hidden projects** list) before removing it if you want them back first.

## License

[MIT](LICENSE)
