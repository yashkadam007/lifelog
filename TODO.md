# To do

In the order it makes sense to do them.

## Needs a decision or an account first

- [ ] **HTTPS.** Get a certificate for the app's own domain through a DNS challenge, renew it on a timer, and point `deploy/gateway.py` at it. Needs a DNS API token limited to that one zone. Offline logging and voice both depend on this.
- [ ] **A second home for backups.** Nightly copies sit on the same disk as the log. Send an encrypted copy to another machine or a cloud folder, and warn in Settings when the last one is old.

## After HTTPS

- [ ] **Offline logging.** Keep what you type on the device when the server can't be reached, and send it once it can, without saving it twice.
- [ ] **Voice.** Speak into quick add.

## Bringing in the past

- [ ] **CSV import.** Preview the rows, match columns, skip what is already logged, and allow one undo for the whole file.
- [ ] **Google Calendar import.** One way, matched by event ID like Fitlog. Needs Google sign-in to be set up.

## Photos and maps

- [ ] **Photos** on entries, included in backups and export.
- [ ] **Trip suggestions** from where and when photos were taken.
- [ ] **Maps** on places, the atlas and trips.

## Smaller things

- [ ] **Tags** on entries, with their own tab in the atlas.
- [ ] **Repeating to-dos**, such as bike oil every three months.

## Fitlog

Tracked here because this app depends on it.

- [ ] Publish the workout-type dropdowns to the public repository.
- [ ] Run the live app from the public repository, so a change is made once. Move the data with a tested migration.
- [ ] Finish the weekly review.
