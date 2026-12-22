# Installation and Requirements

## Prerequisites

1. **[Node.js](https://nodejs.org/) 20+ & [pnpm](https://pnpm.io/) 9+**
   - Required for the release pipeline and TypeScript orchestration scripts.

2. **[Docker](https://www.docker.com/)**
   - Required for the reproducible LaTeX build process.
   - Image: `kjarosh/latex:2024.4-full` (downloaded automatically).
   - The building user must be in the `docker` group — the official
     [post-install steps](https://docs.docker.com/engine/install/linux-postinstall/)
     are `sudo usermod -aG docker "$USER"` and then a **full** log out/log
     back in.  A fresh terminal window is not enough: group tokens are fixed
     when the session starts, and on a desktop where the `systemd --user`
     manager outlives the logout (fast re-login, surviving flatpak session
     helper), everything it spawns keeps receiving the pre-usermod groups
     until the manager itself restarts — verify with `groups` that `docker`
     is listed, and reboot if it is not.
   - Without re-login, `sg docker -c 'pnpm run build'` grants the token for
     one command.
   - `pnpm run build` probes the daemon first (`docker info`) and fails fast
     with the remedy above instead of reporting a generic latexmk failure
     next to a log that was never written.

3. **[uv](https://github.com/astral-sh/uv)** *(optional)*
   - Python package manager, only needed if the project includes numerical verification or figure generation.

## Setup

```bash
git clone https://github.com/omega-pcf/<repo>.git
cd <repo>
pnpm install
```

## Build

```bash
pnpm run build          # Compile PDF via Docker
pnpm run release        # Full release (version bump + build + GitHub + Zenodo)
pnpm run release:dry-run # Dry-run, no changes
```
