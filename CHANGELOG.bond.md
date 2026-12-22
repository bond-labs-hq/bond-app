# Bond changelog

## [1.5.0] - 2026-12-22

### New
- **Start on the ticket board.** Open a ticket to inspect its team, then switch to a map of dependencies across tickets and repositories. Import dependencies from Kanvas after previewing the changes. Long columns have pages and search covers them all (#32).
- **Supervised loops are the default.** Choose local agents and models in Settings → Loop. Review each phase, its commit and its checks before accepting the result. Free mode remains available.
- **Run loops without Docker.** Choose a local folder or managed clone on Linux or macOS. Pair this version with bond-orchestrator 0.9.0 for the new loop and map controls.

### Fixed
- On macOS, long terminal sessions stay responsive while you type and scroll. Terminal programs redraw sooner after wheel and drag input (#28, thanks to Ogulcan Celik and hieu).
- Opening a Dockerless delegate brings you to its ticket alongside Gru, including when you were looking at Supervisor (#29).
- Return from Supervisor to the right ticket and terminal. Keyboard focus stays inside dialogs, even with UI zoom (#31).
- Create local tickets with Pi, edit longer stories and cancel theme previews without losing your previous appearance (#31).

## [1.4.0] - 2026-12-21

### New
- **Supervisor mode.** A «Supervisor» button next to «Agentes» opens a persistent agent that supervises the ticket factory: hc session state, a proposal queue with approve/reject (destructive actions only ever through explicit approval), history, a Factoría section with the vigilia digest and a report viewer, and settings (agent, pi-only model, YOLO behind an explicit confirmation, vigilia interval and cap). New tickets carry a «Supervisable» check, ticked by default. You can converse with the supervisor from the central console; its sidebar shows the factory's decisions and state and each run's wait, and Dockerless delegates open in the ticket's space (#30).

## [1.3.4] - 2026-12-11

### New
- **A run whose agent terminal closed offers to relaunch it, not to answer.** When a run was still waiting but its agent's terminal was gone — a Dockerless agent that ended, or the machine rebooted — the Agents panel and the run's space offered to answer a terminal that no longer existed. They now offer to relaunch it: the new agent starts where the old one was and picks the work up from the handoff (#26).

### Fixed
- Updated `ecdsa` and `p521` past RUSTSEC-2026-0662 (#26).

## [1.3.3] - 2026-12-09

### Fixed
- **A Dockerless ticket opens in its own space, even with a container ticket open.** If you were looking at a ticket with a container, opening a Dockerless ticket put its space inside that other container, with no agent in it, and Bond kept making more of them every few seconds. Its space now always goes on this computer, and Bond remembers it, so renaming it or adding tabs no longer makes a new one (#23).

## [1.3.2] - 2026-12-09

### New
- **A «Dockerless» chip on tickets without a container.** Both kinds show it next to their state, on the card and in the session bar: the ticket in a folder you already have, and the one that clones a repo on your computer. A folder ticket shows its folder with `~` (the full path in its tooltip) instead of «Host».

### Fixed
- **Opening a Dockerless folder ticket shows its agent.** Its session opened empty, and clicking the agent said «pane.focus failed: no such pane». The run now gets a space of its own on this computer with the agent's tab, and never takes one of your own spaces.

## [1.3.1] - 2026-12-09

### New
- **No container (on this computer).** «New ticket» → Options has a «No container (on this computer)» box: the ticket is created like any other, and its run clones the repo on your computer and runs the agent there with your own logins, no Docker. It delivers like any run. Single-repo tickets for now. Requires bond-orchestrator 0.7.1.

## [1.3.0] - 2026-12-09

### New
- **New Dockerless ticket.** Open the title bar’s «⋯» menu and choose an existing folder on the host. Launching the ticket opens the locally installed agent in that folder without a container. Requires bond-orchestrator 0.7.0.

## [1.2.1] - 2026-12-07

### Fixed
- «Start loop» is offered again after a loop finishes. The agents panel's loop strip showed no actions once the loop ended, even while the run was still alive (e.g. waiting after a negative evaluation), so the loop could never be started again; it now offers «Start loop» again whenever the run lives, like it already did for a stopped loop.

## [1.2.0] - 2026-12-07

### New
- **Container memory per ticket.** The ticket's «⋯» menu has «Container memory…» — the current size, presets from 2 to 64 GiB, or «default» — and the new-ticket form has a «Memory GiB» field (empty = the orchestrator's). Needs bond-orchestrator 0.6.0. With a live run the change applies to the running container right away (docker update, no restart); otherwise it applies the next time the ticket launches.

### Fixed
- Bond's logo shows in Plasma instead of a nested SVG placeholder.

## [1.1.0] - 2026-12-07

### New
- **Bond in English or Spanish.** Pick the language on the welcome's first page or in Settings › Look; until you do, Bond follows your system's language. The whole app changes at once: the board, its dialogs, Settings, the agents panel, the menus and the messages bond-orchestrator sends (with bond-orchestrator 0.5.0).
- **The theme sets the look.** Picking a dark theme keeps Bond dark and a light one keeps it light, whatever your system shows; Bond's own theme has both and follows the system. In the welcome and in the title bar's Theme.
- **The welcome's last page is Your Bond:** pick a theme (the installed ones and more to download) and the size. The page about changing Bond through AGENTS.md is gone.

### Changed
- The Agents button in the title bar shows a robot.

## [1.0.2] - 2026-12-07

### New
- **A welcome about Bond.** The board, its runs and bond-orchestrator (with the setup command when it doesn't answer); then pick your agents and the runner image starts building right away, while you go on; then the terminals that outlive the window, and how to make Bond yours. Bond's setup (agent accounts, GitHub, integrations) opens after it and finds the image built or building.

### Fixed
- Dialogs with a lot in them, like «Iniciar loop» with many plans, scroll instead of losing their buttons below the window.
- Bond's logo replaces herdr's in the welcome and What's new.

## [1.0.1] - 2026-12-04

### New
- **Web ports on a chosen local port.** The «Puertos web» dialog takes the local port next to the container's (empty for automatic) and has a 1:1 button for the same port on both sides. Needs bond-orchestrator 0.4.2.

### Fixed
- The title bar showed `vdev` instead of Bond's version.

## [1.0.0] - 2026-12-04

### New
- **Bond, the desktop app for bond.** Based on Herdr 0.1.20 (`herdrdev/herdr-app`): same spaces, tabs, terminals and agents, on the same herdr-core.
- **The bond layout is the window:** the board of tickets and runs, the console with each run's terminals, the agents of each run, Ajustes and the status bar, in the bond-light and bond-dark themes.
- Its own name, icon and home (`~/.config/bond-app`), so it runs beside an installed Herdr without sharing its windows or layout.
- No usage data leaves your computer. Send feedback opens a GitHub issue you review before submitting.
- Updates come from Bond's GitHub releases. herdr-core is pinned to the version Bond is tested with (0.1.22): Bond installs and offers that one, never upstream's latest; a newer core you installed yourself stays.
