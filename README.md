# Lifelog

A private, searchable record of your days. Type what you did in plain words, and it lands on a timeline with the right people, place and chapter. Runs on your own machine and is reachable only from your own Tailscale devices.

- **Today, week and month** with overlapping, untimed and past-midnight entries
- **Quick add** that reads a sentence and marks what it guessed
- **Going out, then back**: say "going out" now and "I'm back, had dinner with Sam" later
- **To-dos** with completion dates, searchable history, recurring schedules, deadlines and in-app reminders
- **Task planning** with time estimates, categories, subtasks, dependencies, a Someday list and a weekend planner
- **Favourites** you pin once and log again with only the details you chose
- **A day drawn to scale**, with chapters above it, open gaps you can fill or skip, and plans to confirm where they sit
- **Weekly review** of highlights, workouts, people, time by category and open to-dos
- **Search** in plain words, such as "every run over 15 km" or "How many times did I go out last month?", answered on your own server
- **Year, People and Atlas** for a heatmap of every day, who you spend time with, and where you've been, month by month
- **Chapters** for trips, home visits, projects and habits, nested or overlapping
- **Fitlog sync** by workout ID, with a choice to merge or keep similar manual workouts
- **Your own categories**, an optional passcode, and dark mode
- **Export** to JSON or CSV, and a checked backup every night

## Everyday logging

Tap **+** or press ⌘K and type a sentence. Each detail comes back as a chip. A dashed chip is a guess, and tapping any chip changes just that detail. Enter saves. Switch from **Log** to **To-do** at the top to add something for later, or type it under **To do** on Today. It gets a day only when you name one, such as "today" or "on Sunday".

On a day, a gap offers **Fill it in** or **Skip**, a plan offers **It happened** or **Skipped**, and the note at the end saves as you type. Notes and highlights leave logged time unchanged. To correct an entry, try "Actually, I got back at 9:30 pm" or "Dinner lasted 45 minutes". Choose the matching entry, check the change and press Apply. Undo is available in the confirmation.

If "Changed the bike oil" matches a to-do, select it in quick add to link the completion to that entry. Reopening a matched task keeps the entry. Choose a calendar schedule to keep the original cadence or repeat after completion to count from the day you did the work.

To plan free time, use **Free time** in To-do. Pick an opening and tap a task that fits. Undo is in the confirmation. Openings come from your waking hours, timed entries and scheduled tasks, so commitments you haven't logged won't show. On a phone, swipe a day to move to the next or previous one. Swipe a to-do right to complete it or left to change it. The confirmation has Undo and **It was yesterday**.

Timed reminders appear in Today and To-do. They do not send phone notifications. Quick add can recover an interrupted draft in the same tab for up to 24 hours while the server keeps running. The tab stores a random lookup key. Save or Cancel clears the draft. With a passcode enabled, the screen locks after 15 minutes of inactivity.

## History and workout data

Trips and home visits count in days across People, Atlas, Year, Search and weekly reviews. A stop inside a trip can add a new place. Overlapping dates count once. Logged activities supply the hours.

Fitlog owns workout corrections and training charts. Lifelog keeps the timing and your annotations. It reads individual measurements and distance matches over the private socket. If Fitlog is down, you can still edit notes and browse the timeline. Search flags incomplete distance results.

Before upgrading an existing installation to `0007`, deploy Fitlog's `/api/workouts` and `/api/workouts/query` endpoints and follow the [migration checks](docs/adr/0004-unified-log.md#upgrade-and-rollback).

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

To track cost and failures, point the bridge at a [Langfuse](https://langfuse.com/self-hosting) project, ideally one you host yourself. It reports the model, token counts, timing and outcome of each call, never the sentence or the answer. Put this in `~/.config/lifelog/langfuse.json`, readable only by you, then restart `lifelog-claude`:

```json
{"url": "http://127.0.0.1:3100", "project": "lifelog", "secret_key": "sk-lf-..."}
```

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
