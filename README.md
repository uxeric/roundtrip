# Roundtrip

A live map of your local network and your Tailscale tailnet, drawn around the computer it runs on. Everything is placed by **how long it takes to answer**:

- **Distance from the centre is round-trip time**, on a log scale. The rings mark 0.1 ms, 1 ms, 10 ms and 100 ms. Docker containers sit near the middle, LAN devices in the 1–10 ms band, and Tailscale relay cities and remote peers further out.
- **Direction is real for anything on the internet.** Tailscale's DERP relay cities sit on their compass bearing from your location, so a relayed connection visibly bends through the city it goes through. Directions for local devices are arbitrary.
- **Machines on both networks are drawn once.** A teal halo marks a direct tailnet path and a dashed magenta halo marks a relayed one.
- **Offline machines** stay on the dotted outer ring, so you can see what's missing.

## Run it

```sh
node server.js          # then open http://localhost:29417
```

If the Omarchy plugin is installed, the server is already running at that address (see below); stop it with `systemctl --user stop eric-roundtrip` before running it by hand.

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

## Omarchy plugin

On Omarchy, Roundtrip runs as a background service with a bar widget:

```sh
omarchy/scripts/install.sh
```

The script does two things:

- **Background service.** It installs and starts `eric-roundtrip.service`, a systemd user unit that runs `server.js` from this folder on port 29417. Linger is on, so the service starts at boot, waits for the external drive to mount, and restarts if the server crashes. `systemctl --user restart eric-roundtrip` picks up server changes; `journalctl --user -u eric-roundtrip` shows the log.
- **Bar widget.** It copies the `eric.roundtrip` plugin into `~/.config/omarchy/plugins/` and puts it on the right of the bar. The widget is a radar icon:
  - It turns the urgent colour when a device joins or a risky service opens after you last opened its card.
  - Left click opens the card, which shows devices and tailnet peers up, reachable services worth a look, and what the crawler is doing. It has Netrun, Map and Rescan buttons.
  - Right click opens Netrun directly.
  - Pages open as an Omarchy web app window.
  - If the server is down, the icon changes and the card offers Start server.

Rerun the install script after editing anything in `omarchy/`. The shell plugin is a copy, not a link, because the shell doesn't watch through symlinks. `omarchy-shell eric.roundtrip toggle` opens the card from a key binding, and `omarchy-shell eric.roundtrip netrun` opens Netrun.

## Netrun view

`http://localhost:29417/netrun/` shows the same live data as a game. The map is the same: distance is round-trip time and relay cities sit on their real bearing. It's drawn as an amber phosphor display:

- **Moving light is measured traffic**, sampled every 2 seconds while the page is open. Light moving outward is data sent from this computer, and light moving inward is data received. More bytes per second means more and bigger packets and a wider glow on the link. A quiet link stays dark. Travel time is scaled from the measured round-trip time, and relayed traffic visibly detours through its relay city.
  - Tailnet peers use Tailscale's own byte counters, which cover all protocols.
  - LAN devices and containers use this computer's TCP connections, read with `ss`. UDP and ICMP to a LAN device aren't counted per device, and a connection that opens and closes between two samples is missed.
  - The router link is the Wi-Fi or Ethernet interface's total, minus what was counted for LAN devices and direct tailnet links. That's mostly your internet traffic, but uncounted UDP to LAN devices also ends up there.
  - Only traffic to and from this computer is visible, never traffic between two other devices.
- **A beam marks the device the crawler is probing**, with an arc showing how far the current step has got.
- **Ice blue means exposed.** A device with a risky open port (an open database, a debugger, Telnet, VNC…) gets a frosted ring.
- **Each device has a dossier** with a port-space grid. All 65,535 ports are laid out as a 256 × 256 field that fills in as the crawler explores. Point at a cell to read that port.
- **XP, levels and achievements** are earned from real events: finding devices, identifying them, naming them, mapping open ports, exploring every port on a device, and closing a risky port. Nothing is awarded twice.
- **Objectives** list what's worth doing next. Pick one to lock onto its targets on the map.
- **Sound** is synthesized in the browser, off by default; turn it on at the top right.

**All / Local / Tailnet** at the top left of the map switches between everything, just your LAN, or just your tailnet with its relay cities. Machines on both networks show in either view.

**Hide game** at the top right removes rank, XP, objectives and achievements and keeps the map, devices and ports.

It respects reduced-motion settings: packets, the beam and the boot animation are skipped, and the map is drawn still. Links that carry traffic still glow.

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
| `xp_log` | Every XP award, keyed so the same thing never pays twice |
| `achievements` | Which achievements are unlocked, and when |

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
lib/progress.js    XP, levels, achievements and objectives
lib/traffic.js     Live traffic per device (tailscale counters, ss, /proc/net/dev)
public/map.js      The round-trip map: layout, labels, tweening, pan/zoom
public/panel.js    Inventory and detail panel
public/ports.js    Plain-language guide to common ports
public/netrun/     The Netrun view
  scope.js         Canvas map: static, phosphor and label layers, with bloom
  portspace.js     The 256 × 256 port-space grid
  sound.js         Synthesized UI sounds (Web Audio)
  app.js           Panels, dossier, live reactions
omarchy/           The Omarchy shell plugin
  manifest.json    eric.roundtrip: service + bar widget
  Service.qml      Polls /api/summary, remembers what you've seen
  BarWidget.qml    Radar icon and its card
  scripts/install.sh  User unit, plugin copy, bar placement
```
