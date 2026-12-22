# Lifelog

A private, searchable record of your days. Type what you did in plain words, and it lands on a timeline with the right people, place and chapter. Runs on your own machine and is reachable only from your own Tailscale devices.

- **Today, week and month** with overlapping, untimed and past-midnight entries
- **Quick add** that reads a sentence and marks what it guessed
- **Going out, then back**: say "going out" now and "I'm back, had dinner with Sam" later
- **To-dos** to jot down now and give a day when you have time; ticking one off logs it
- **Search** in plain words, such as "every run over 15 km", read on your own server
- **Year, People and Atlas** for totals, who you spend time with, and where you've been
- **Chapters** for trips, home visits, projects and habits, nested or overlapping
- **Fitlog sync** that brings workouts in one way, without duplicates
- **Your own categories**, an optional passcode, and dark mode
- **Export** to JSON or CSV, and a checked backup every night

## Run it locally

```bash
uv sync && (cd web && npm ci && npm run build)
LIFELOG_DATA_DIR=./.local LIFELOG_WEB_DIR=web/out uv run uvicorn --factory lifelog.api.app:create_app --port 8092
```

## Install on a server

Needs Podman, podman-compose and Tailscale. Clone to `~/Projects/lifelog`, then create `~/.config/lifelog/host`:

```ini
LIFELOG_IP=100.x.y.z
LIFELOG_HOSTS=100.x.y.z:8092,myserver:8092,myserver.tailnet-name.ts.net:8092
LIFELOG_TIMEZONE=Asia/Kolkata
LIFELOG_FITLOG_SOCKET_DIR=/home/me/.local/state/fitlog/socket
LIFELOG_FITLOG_HOST=myserver:8091
LIFELOG_FITLOG_URL=http://myserver:8091
```

```bash
mkdir -p -m 700 ~/.local/share/lifelog ~/.local/share/lifelog-backups ~/.local/state/lifelog/{socket,claude}
podman build -t localhost/lifelog:stable .
cp deploy/*.service deploy/*.timer ~/.config/systemd/user/ && systemctl --user daemon-reload
systemctl --user enable --now lifelog-claude lifelog lifelog-access lifelog-nightly.timer
```

Quick add works with built-in rules alone. To have Claude refine them, put an API key (ideally one with a low spending limit) in a file only you can read:

```bash
(umask 077; read -rs KEY; echo "$KEY" > ~/.config/lifelog/anthropic-key)
```

Claude is sent the sentence, the date and time, and the names and words of your categories. Nothing else in your log leaves the server.

## Forgotten passcode

```bash
podman exec lifelog-web python -m lifelog.services.passcode
```

## Restore a backup

```bash
systemctl --user stop lifelog
cp ~/.local/share/lifelog-backups/lifelog-YYYY-MM-DD.db ~/.local/share/lifelog/lifelog.db
rm -f ~/.local/share/lifelog/lifelog.db-wal ~/.local/share/lifelog/lifelog.db-shm
systemctl --user start lifelog
```

Backups sit on the same disk as the log. Copy them somewhere else too.

See the [product roadmap](ROADMAP.md) for priorities and examples, and the [open checklist](TODO.md) for work still to do.
