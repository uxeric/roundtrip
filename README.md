# Roundtrip

A live map of your local network and your Tailscale tailnet, drawn around the computer it runs on. Everything is placed by **how long it takes to answer**:

- **Distance from the centre is round-trip time**, on a log scale. The rings mark 0.1 ms, 1 ms, 10 ms and 100 ms. Docker containers sit near the middle, LAN devices in the 1–10 ms band, and Tailscale relay cities and remote peers further out.
- **Direction is real for anything on the internet.** Tailscale's DERP relay cities sit on their compass bearing from your location, so a relayed connection visibly bends through the city it goes through. Directions for local devices are arbitrary.
- **Machines on both networks are drawn once.** A teal halo marks a direct tailnet path and a dashed magenta halo marks a relayed one.
- **Offline machines** stay on the dotted outer ring, so you can see what's missing.

## Run it

```sh
node server.js          # then open http://localhost:4280
```

It needs Node 20 or newer and has no npm dependencies. `PORT` and `HOST` environment variables change where it listens. It listens on 127.0.0.1 by default; set `HOST=0.0.0.0` to open it from other devices. It has no login, so only do that on a network you trust.

It uses these tools if they're installed, and skips what's missing:

| Tool | What it adds |
| --- | --- |
| `ip` (iproute2) | Interfaces, gateway, neighbor table (required) |
| `nmap` | Ping sweep that finds quiet devices; on-demand port scans |
| `avahi-browse` | Device names and the services they advertise (printers, Hue, AirPlay…) |
| `tailscale` | Tailnet peers, direct vs relayed paths, latency, relay "weather" |
| `docker` | Container networks shown as "Virtual networks" |
| `/usr/share/hwdata/oui.txt` | Manufacturer from the MAC address |

None of it needs root. Without root, nmap can't do OS fingerprinting, so device types are guessed from mDNS services, open ports, manufacturer and Tailscale's reported OS. The detail panel says which clue it used.

## What it does on your network

- **Every 60 s:** pings every address on your LAN subnet (`nmap -sn`), reads the neighbor table, browses mDNS, and pings each device that's present.
- **Every 15 s:** reads `tailscale status`.
- **Every 60 s:** runs `tailscale ping` against each online peer.
- **Every 10 min:** runs `tailscale netcheck` for relay latencies.
- **Port crawler** works through every online LAN device and tailnet machine in the background, one at a time, at most 100 probes a second:
  1. The ~270 common and web-dev ports (Vite, Next, Angular, Storybook, debuggers, local databases, mail catchers…) on every device first.
  2. The rest of nmap's top 1,000.
  3. The remaining ports, 2,048 at a time.

  A device takes about 15 minutes to explore fully. After that, open ports and the common set are rechecked hourly, and everything is swept again weekly. Newly opened and closed ports appear in the change log. Pause it from the line under **Rescan now**.
- **Manual scans** from a device's panel: **Scan common ports now** (under a minute) or **Scan all ports now** (a few minutes; it can be stopped). nmap asks each open port what software is answering. The panel explains each port in plain words, links web interfaces, and flags risky ones such as Telnet, open databases, VNC and Node/Java debuggers. Tailnet machines are scanned on their Tailscale address, so your tailnet's access rules decide what's reachable.

## Where data lives

Everything is in SQLite at `data/roundtrip.db`, using Node's built-in `node:sqlite`, so there's still no npm install:

| Table | Holds |
| --- | --- |
| `devices` | LAN devices seen, names you gave them, first/last seen |
| `peers` | Tailnet machines: your names, and which LAN device each runs on |
| `ports` | Every port ever seen open per device: service, first seen, last open, when it closed |
| `coverage` | How far the crawler has explored each device |
| `events` | The change log (last 5,000 entries) |
| `settings` | Your map location, crawler paused or not |

Earlier versions used `data/state.json`; it's imported automatically on first start and renamed to `state.json.imported`.

## Files

```
server.js          HTTP server, live updates over Server-Sent Events
lib/collect.js     Wrappers around ip, nmap, avahi, tailscale, docker
lib/scanner.js     Scan loops, merging LAN and tailnet, change history
lib/crawler.js     Background port crawler
lib/portsets.js    Common, web-dev and sweep port lists
lib/store.js       SQLite storage
lib/classify.js    Device-type guesses with reasons
public/map.js      The round-trip map: layout, labels, tweening, pan/zoom
public/panel.js    Inventory and detail panel
public/ports.js    Plain-language guide to common ports
```
