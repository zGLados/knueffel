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
- `TRUST_PROXY=1` only behind a proxy: the client address for the abuse limit then comes from `X-Forwarded-For`.
- `/data/stats.jsonl` holds the anonymous turn statistics (see [balance.md](balance.md)); it stops growing at 50 MB.
- Health check: `/healthz`. An update takes a few seconds; browsers reconnect and games go on.
- `public/datenschutz.html` and `public/privacy.html` describe what this server stores. Adapt them if you run your own copy.

| Variable | Default | Meaning |
| --- | --- | --- |
| `PORT` | `3000` | port inside the container |
| `DATA_DIR` | `/data` (Docker), `./data` | folder for `rooms.json` |
| `TRUST_PROXY` | `0` | `1`: read `X-Forwarded-For` |
| `KNUEFFEL_PORT` | `127.0.0.1:3000` | published address (compose) |
