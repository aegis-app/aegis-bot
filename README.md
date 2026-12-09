# A.E.G.I.S

A Discord bot that delivers Japanese disaster information — earthquakes,
Earthquake Early Warnings (EEW), tsunamis, weather warnings, and more —
from [A.A.S (Aegis Alert Service)](https://github.com/aegis-app/aegis-alert-system)
to Discord channels.

[日本語版 README](README.ja.md)

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![CI](https://github.com/aegis-app/aegis-bot/actions/workflows/ci.yml/badge.svg)](https://github.com/aegis-app/aegis-bot/actions/workflows/ci.yml)

| Item | Detail |
|---|---|
| Version | v1.20.0 |
| Status | Live (recreated v1.0.0, cut over to production on 2026-11-29) |
| Hosting | Server 2 (mabu) |
| Implementation | TypeScript / discord.js v14 / Node.js 20 or later |

## Overview

A.E.G.I.S subscribes to the normalized event stream of an A.A.S hub and
posts notifications to Discord channels that opted in. The bot talks to
A.A.S only: live events arrive over SSE (`/v1/stream`), gaps after a
reconnect are backfilled over REST with `since=`, and the master data
used for map rendering (intensity stations, tsunami zones, coastlines,
and more) is fetched from the hub's `/v1/master/*` endpoints. The bot
never connects to P2P or Wolfx feeds directly.

This repository is a from-scratch recreation (v1.0.0) of the bot that
has been in production since 2026-11-27. The established behaviour —
message formats, notation rules, subscription model, and storage
format — is preserved; see [DESIGN.md](DESIGN.md) for the parity
inventory and the decision log.

## Features

- **28 event kinds** (the A.A.S hub provides 34 in total; the other
  6 are hub-only): quake, EEW, tsunami, weather warnings,
  typhoon, flood, sediment disaster, tornado, record-breaking
  short-duration heavy rain, linear rain band, volcano, river, dam,
  heatstroke alerts, evacuation information, quake advisories,
  weather information, power outage information, telecom
  outage information, road closure information, lightning
  activity, hazard risk distribution, disaster damage
  reports, marine warnings, marine forecasts, long-range
  outlooks, tide observations, and traffic volume anomalies. Each kind declares a subscription default: kinds are on
  by default for channels that never configured them, except
  lightning activity, hazard risk distribution, disaster
  damage reports, marine warnings, marine forecasts,
  long-range outlooks, tide observations, and traffic volume anomalies, which are off by default and only delivered
  to channels that explicitly enable it
- **Report-style map images** (1280×720) for all 21 kinds — quakes,
  EEW, tsunamis, volcanoes, weather warnings, tornado advisories,
  record-breaking short-duration heavy rain, linear rain bands,
  heatstroke alerts, flood forecasts, typhoons, river observations,
  dam observations, sediment disaster alerts, evacuation
  information, lightning activity, hazard risk distribution,
  marine warnings, marine forecasts, tide observations, and traffic volume anomalies — whenever the affected area
  or coordinates can be
  determined; rendered with @napi-rs/canvas and bundled fonts;
  coordinates are never altered, only marker placement is adjusted
- **Per-channel subscriptions** with per-kind on/off switches and a
  minimum intensity filter for quakes
- **Stale-quake guard**: quakes first seen 60+ minutes after occurrence
  are recorded silently and only re-notified when a correction raises
  the maximum intensity
- **Daily quake summary** for the previous day, posted at 07:00 JST
- **Master data served by the hub** — no dataset files bundled with
  the bot
- **Aegis Global Alert Service (A.G.A.S) (English profile)** — this
  repository also contains the English, worldwide-earthquakes-only
  profile formerly presented as "Global Aegis" and developed as the
  separate `global-aegis-bot` repository (integrated
  2026-12-02: single codebase, two processes). It runs as its own
  Discord application with its own A.A.S token and subscription
  file, and is started with its own env file:
  `node --env-file=.env dist/src/index-global.js`
  (or `npm run start:global`). Its code lives under `src/global/`;
  see `docs/COMMON-SPEC.md` §9 for the profile's spec exceptions.

## Commands

| Command | Description | Notes |
|---|---|---|
| `/subscribe` | Toggle notifications per kind in this channel | One subcommand per kind (all 28 kinds), grouped by category (`earthquake` / `tsunami` / `weather` / `water` / `infrastructure`); the quake subcommand also takes the minimum intensity. `/subscribe list` shows the current per-kind state. Command and subcommand group names are English; descriptions and replies are in Japanese, and all replies are ephemeral (visible only to the invoker). Requires the Manage Channel permission |
| `/unsubscribe` | Stop notifications in this channel | The command name is English; the description and replies are in Japanese, and replies are ephemeral (visible only to the invoker). Requires the Manage Channel permission |
| `/status` | Show the A.A.S connection state and this channel's subscription | Includes the counts of 12 master datasets (a fixed subset of the 67 datasets the hub serves; the index is re-fetched at invocation) |
| `/quake` | Show the latest earthquake information | Fetched from the A2S REST API |
| `/forecast` | Compare weather forecasts from multiple sources (JMA official, ECMWF, GFS, and the JMA model) for a prefectural capital, today and tomorrow | Fetched directly from the JMA forecast JSON and Open-Meteo (not via A.A.S); Japanese profile only |
| `/monitor` | Show A.A.S status (version, EEW delivery, ingest paths, retained counts) and bot status | |
| `/stats` | Show quake statistics for the retention window (up to 72 hours) | Counts, maximum intensity, per-intensity counts |
| `/test` | Post sample notifications to this channel (display check) | Kind: any of the 28 kinds / all (30 posts for all). Requires the Manage Channel permission. Samples are fictional and clearly marked as tests |
| `/help` | Show usage | |

## Requirements

- Node.js 20 or later
- A Discord application with a bot user
- A running [A.A.S (A2S) hub](https://github.com/aegis-app/aegis-alert-system)
  and a client token for it

## Setup

```bash
git clone https://github.com/aegis-app/aegis-bot.git
cd aegis-bot
npm ci
cp .env.example .env   # fill in your tokens
npm run build
npm run deploy         # optional: register the slash commands without starting the bot (startup registers them too)
npm start
```

Invite the bot to your server with the `bot` and `applications.commands`
scopes (permissions value `117760` covers what the bot needs).

## Configuration

| Variable | Required | Description |
|---|---|---|
| `DISCORD_TOKEN` | Yes | The Discord bot token |
| `DISCORD_CLIENT_ID` | No | The Discord application client ID. Only needed for guild registration (when `DISCORD_GUILD_ID` is set); otherwise the ID is resolved from the token at registration time |
| `DISCORD_GUILD_ID` | No | Guild ID for instant command registration during development. Omit for global registration |
| `A2S_BASE_URL` | No | Base URL of your A.A.S hub. Defaults to `http://localhost:8730` |
| `A2S_TOKEN` | Yes | A client token for the A.A.S hub |
| `SUBSCRIPTIONS_FILE` | No | Where the subscription store is saved. Defaults to `data/subscriptions.json` |

Real tokens live only in `.env`, which is git-ignored. Never commit them.

## Development

See [CONTRIBUTING.md](CONTRIBUTING.md) for the workflow (issue first,
then branch, PR, and rebase merge), the commit message convention, and
the release procedure. Design decisions are recorded in
[DESIGN.md](DESIGN.md) (in Japanese), and changes are listed in
[CHANGELOG.md](CHANGELOG.md) (in Japanese).

## License

MIT — see [LICENSE](LICENSE).

Full attribution for every data source used by the self-drawn maps
(world overview, regional overviews, and the simple administrative
map) is listed in [CREDITS.md](CREDITS.md).

The bundled fonts in `assets/fonts/` (BIZ UDPGothic as the primary
font, with Noto Sans JP as a fallback and Noto Sans TC as a second
fallback for Traditional-Chinese place names) are licensed under the
SIL Open Font License 1.1 — see `assets/fonts/OFL-BIZ-UDPGothic.txt`
and `assets/fonts/OFL.txt`.
Report-map base layers are drawn in-house from boundary data (the
simple administrative map renderer); no external map tiles are
fetched at runtime.

Alert contents originate from public sources such as the Japan
Meteorological Agency; redistributed telegrams are marked as edited
telegrams (編集電文) in accordance with the source terms.
