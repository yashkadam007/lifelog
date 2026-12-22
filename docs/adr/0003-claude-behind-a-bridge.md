# 3. Claude is called from a bridge on the host

The app's container has no network access and never sees the API key. A small host process holds the key, accepts one sentence over a private socket, calls the Claude API and returns JSON. The app checks that JSON like any other untrusted input. If Claude is slow, over its limit or unreachable, the built-in rules have already produced a draft.

Only the sentence, the date and the time are sent. Known people and places are matched on this machine afterwards.

The first version ran the Claude Code command with a personal login. Logins expire on an unattended server, so it was replaced by an API key with its own spending limit.
