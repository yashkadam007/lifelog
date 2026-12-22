# 1. One container and SQLite

One person uses this on one always-on machine. SQLite handles that load, and a backup is a single file. Postgres, Redis and a job queue would add things to run without solving a problem here. Revisit if a second person ever writes to the log.
