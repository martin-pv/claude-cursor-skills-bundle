# Claude / Cursor agent skills snapshot

This repository is a flattened export of skill folders used with **Claude Code**, **Claude Desktop** (personal skills under `~/.claude/skills` / `%USERPROFILE%\.claude\skills`), and optionally **Cursor** (`~/.cursor/skills-cursor`).

## Layout

| Path | Source on the machine that produced this snapshot |
| --- | --- |
| [`skills/claude/`](skills/claude/) | `~/.claude/skills/` (symlinks were resolved into real files) |
| [`skills/cursor-agents/`](skills/cursor-agents/) | `~/.cursor/skills-cursor/` |

## Install (macOS / Linux)

Claude Code and Claude Desktop pick up skills from **`$HOME/.claude/skills/<skill>/SKILL.md`**. Installing **both trees into that folder merges them**: the Claude tree is applied first; the Cursor tree is applied second so overlapping skill names prefer the Claude copy unless you reorder the commands in [`install-mac.sh`](install-mac.sh).

```bash
chmod +x install-mac.sh
./install-mac.sh
```

Install **Cursor IDE** copies as well (`~/.cursor/skills-cursor/`):

```bash
./install-mac.sh --cursor
```

Dry run (shows what would be copied):

```bash
./install-mac.sh --dry-run
./install-mac.sh --cursor --dry-run
```

## Install (Windows)

Run PowerShell **as your normal user** (not Administrator required). Scripts install under `%USERPROFILE%\.claude\skills`. Optional `--cursor` also copies into `%USERPROFILE%\.cursor\skills-cursor`.

```powershell
Set-ExecutionPolicy -Scope CurrentUser RemoteSigned -Force
.\install-windows.ps1
```

```powershell
.\install-windows.ps1 -Cursor
```

```powershell
.\install-windows.ps1 -DryRun
```

## Licenses and provenance

Skill contents often come from open-source projects, ClawdHub, plugins, or custom edits. Redistribution may be constrained by upstream licenses—review folders you depend on before republishing downstream. Nothing here is authored by Anthropic as this bundle.
