# Deployment

One container, no database. Running tables are saved to `/data/rooms.json` (volume) every two seconds and on shutdown.
Run **exactly one** instance, because the tables live in its memory.

```sh
docker compose -f docker-compose.yml -f docker-compose.traefik.yml up -d --build
```

- The Traefik file expects the external network `web_proxy`, the entrypoint `https` and the certificate resolver `httpchallenge`.
- No port is published on the host; Docker Compose 2.24 or newer is needed for that (`!reset`).
- knüffel.app is `xn--knffel-4ya.app` in DNS and in the router rule.
- WebSockets (`/ws`) need the original `Host` header, because the server compares it with `Origin`. Traefik keeps it.
- `TRUST_PROXY=1` behind a proxy, and only there: the client address for the abuse limits then comes from `X-Forwarded-For`. Without it all visitors count as one address.
- Limits: 60 wrong codes or new tables per address in 10 minutes, 50 connections per address, 30 spectators per table.
- The container has a read-only file system, no capabilities, 512 MB of memory and 100 processes; only `/data` can be written.
- `/data/stats.jsonl` holds the anonymous turn statistics (see [balance.md](balance.md)); it stops growing at 50 MB.
- Health check: `/healthz`. An update takes a few seconds; browsers reconnect and games go on.
- `public/datenschutz.html` and `public/privacy.html` describe what this server stores. Adapt them if you run your own copy.

## Automatic updates

`tools/auto-update.sh` takes the newest `main` from GitHub, builds it and starts it. It waits while somebody is playing
(a game with a move in the last five minutes), and brings the version before back if the new one does not become healthy.
For cron, every five minutes:

```cron
*/5 * * * * $HOME/path/to/knueffel/tools/auto-update.sh >> $HOME/.local/state/knueffel/update.log 2>&1
```

Once a week it also builds the running version again with the newest Node image (`REBUILD_DAYS`, default 7), for security fixes.
A version that failed is not built again until the next commit.

It remembers the last version in `~/.local/state/knueffel` (create this folder first). Everything on `main` goes live this
way, so push only what has been tested.

## Settings

| Variable | Default | Meaning |
| --- | --- | --- |
| `PORT` | `3000` | port inside the container |
| `DATA_DIR` | `/data` (Docker), `./data` | folder for `rooms.json` |
| `TRUST_PROXY` | `0` | `1`: read `X-Forwarded-For` |
| `KNUEFFEL_PORT` | `127.0.0.1:3000` | published address (compose) |
