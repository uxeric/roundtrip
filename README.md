<div align="center">

<img src="assets/readme/hero.svg" width="100%" alt="Roundtrip's scope: rings at 0.1, 1, 10 and 100 ms draw in, devices light up in the order they answer, packets of light run along the links, the crawler's beam sits on a NAS with Telnet open, and a tailnet peer's traffic bends through the Frankfurt relay.">

# Roundtrip - a radar for your home network and tailnet

**Every device on your network, placed by how long it takes to answer.**<br>
Containers in the middle, your LAN in the 1–10 ms band, relay cities out past the edge.

<a href="#run-it"><img alt="built with Node 22.13+" src="https://img.shields.io/badge/built_with-Node_22.13%2B-FFB000?style=for-the-badge&logo=nodedotjs&logoColor=white&labelColor=1A0E08"></a>
<img alt="0 dependencies" src="https://img.shields.io/badge/dependencies-0-BE9650?style=for-the-badge&labelColor=1A0E08">
<a href="https://tailscale.com"><img alt="tailscale aware" src="https://img.shields.io/badge/tailscale-aware-8FDCFF?style=for-the-badge&logo=tailscale&logoColor=white&labelColor=1A0E08"></a>
<a href="https://omarchy.org"><img alt="made for Omarchy" src="https://img.shields.io/badge/made_for-Omarchy-FFE7B0?style=for-the-badge&labelColor=1A0E08"></a>
<img alt="no root needed" src="https://img.shields.io/badge/root-not_needed-FF5B2E?style=for-the-badge&labelColor=1A0E08">

<kbd>[run it](#run-it)</kbd>&nbsp;
<kbd>[the map](#the-map)</kbd>&nbsp;
<kbd>[learn](#learn)</kbd>&nbsp;
<kbd>[faq](#faq)</kbd>

</div>

```diff
+ [ ok ] places every device by round-trip time
+ [ ok ] tailnet peers, direct or relayed
+ [ ok ] relay cities on their real compass bearing
+ [ ok ] live traffic as moving light
+ [ ok ] background port crawler, all 65,535 ports
+ [ ok ] quests that teach networking with your own network
+ [ ok ] matches your Omarchy theme
+ [ ok ] bar widget that starts at boot
- [ -- ] root
- [ -- ] npm install
```

Roundtrip is a live map of your local network and your Tailscale tailnet, drawn around the computer it runs on. Distance from the centre is round-trip time on a log scale, so you can see at a glance what's close, what's far, and what's taking the long way round. Anything on the internet sits on its real compass bearing, so a relayed connection visibly bends through the city it goes through. Machines that went offline stay on the dotted outer ring, so you can see what's missing.

<img src="assets/readme/divider.svg" width="100%" alt="">

## Run it

```sh
node server.js          # then open http://localhost:29417
```

- It needs Node 22.13 or newer (for the built-in `node:sqlite`) and nothing from npm.
- It listens on `127.0.0.1:29417`. The `PORT` and `HOST` environment variables change that. There is no login, so only set `HOST=0.0.0.0` on a network you trust.
- It uses these tools when they're installed and skips what's missing:

| Tool | What it adds |
| --- | --- |
| `ip` (iproute2) | Interfaces, gateway, neighbour table (required) |
| `nmap` | Ping sweep that finds quiet devices; port scans |
| `avahi-browse` | Device names and the services they advertise (printers, Hue, AirPlay…) |
| `tailscale` | Tailnet peers, direct vs relayed paths, latency, relay weather |
| `docker` | Container networks, shown as "Virtual networks" |
| `/usr/share/hwdata/oui.txt` | Manufacturer from the MAC address |

### On Omarchy

```sh
omarchy/scripts/install.sh
```

- **It runs in the background.** The script installs `eric-roundtrip.service`, a systemd user unit that starts at boot, waits for the drive to mount, and restarts the server if it crashes. `systemctl --user restart eric-roundtrip` picks up server changes, and `journalctl --user -u eric-roundtrip` shows the log. Stop it before running `node server.js` by hand.
- **It puts a radar icon on the bar.** The icon turns the urgent colour when a device joins or a risky service opens. Left click opens a card with what's up, what's worth a look, what the crawler is doing and how many reviews are due. Right click opens the map as a web app window. If the server is down, the card offers Start server.
- Rerun the script after editing anything in `omarchy/`. The plugin is copied, not linked, because the shell doesn't watch through symlinks.
- `omarchy-shell eric.roundtrip toggle` opens the card and `omarchy-shell eric.roundtrip netrun` opens the map, for key bindings.

<img src="assets/readme/divider.svg" width="100%" alt="">

## The map

The map is a phosphor display at `http://localhost:29417/`. The old `/netrun/` address redirects there.

| What you see | What it means |
|---|---|
| Distance from you | Round-trip time; rings at 0.1, 1, 10 and 100 ms |
| Light moving along a link | Measured traffic: outward is sent, inward is received, wider is more |
| A beam with an arc | The device the crawler is probing, and how far the step has got |
| The exposed colour and a frosted ring | A risky open port: Telnet, an open database, VNC, a debugger… |
| Solid halo / dashed halo | A machine on both networks with a direct / relayed tailnet path |
| A diamond | A Tailscale relay (DERP) city |
| Dotted outer ring | Offline, last seen |

| Action | Input | Action | Input |
|---|---|---|---|
| Turn the map | drag empty space | Open a dossier | click a node |
| Pan | middle-drag / right-drag / <kbd>Shift</kbd>+drag | Close it | <kbd>Esc</kbd> |
| Zoom | scroll wheel, or **+** **−** | Fit everything | double-click, or **Fit** |
| Put north back on top | **North up** | Show everything / LAN / tailnet | **All** **Local** **Tailnet** |

Each dossier has a port-space grid: all 65,535 ports as a 256 × 256 field that fills in as the crawler explores. Point at a cell to read that port. **Sound** is synthesized in the browser and off until you turn it on. With reduced motion on, packets, the beam and the boot animation are skipped; links that carry traffic still glow.

**Colours follow your Omarchy theme.** Roundtrip reads `~/.local/state/omarchy/current/theme/colors.toml` every 3 seconds and pushes changes to open pages, so switching themes recolours the map without a reload. The accent becomes the phosphor, and the exposed and relayed colours are the theme's two most distinct saturated colours. Light themes work. Without Omarchy, it's the amber scope above.

<details>
<summary><b>Where the moving light comes from</b></summary>

Traffic is sampled every 2 seconds while the page is open. Travel time is scaled from the measured round-trip time, and relayed traffic detours through its relay city.

- **Tailnet peers** use Tailscale's own byte counters, which cover all protocols.
- **LAN devices and containers** use this computer's TCP connections, read with `ss`. UDP and ICMP to a LAN device aren't counted per device, and a connection that opens and closes between two samples is missed.
- **The router link** is the Wi-Fi or Ethernet interface's total, minus what was counted for LAN devices and direct tailnet links. That's mostly your internet traffic, but uncounted UDP to LAN devices ends up there too.
- Only traffic to and from this computer is visible, never traffic between two other devices.

</details>

<details>
<summary><b>What it does on your network</b></summary>

| How often | What |
|---|---|
| Every 60 s | Pings every address on your subnet (`nmap -sn`), reads the neighbour table, browses mDNS, pings each device that's present, runs `tailscale ping` against each online peer |
| Every 15 s | Reads `tailscale status` |
| Every 10 min | Runs `tailscale netcheck` for relay latencies |
| Always, in the background | The port crawler, one device at a time, at most 100 probes a second |

The crawler works through every online LAN device and tailnet machine:

1. The ~270 common and web-dev ports (Vite, Next, Angular, Storybook, debuggers, local databases, mail catchers…) on every device first.
2. The rest of nmap's top 1,000.
3. The remaining ports, 2,048 at a time.

A device takes about 15 minutes to explore fully. After that, open ports and the common set are rechecked hourly, and everything is swept again weekly. Newly opened and closed ports go in the log. Pause the crawler from the line under **Rescan now**.

A device's dossier also has **Scan common ports now** (under a minute) and **Scan all ports now** (a few minutes, and it can be stopped). nmap asks each open port what software is answering, and the dossier explains each port in plain words, links web interfaces and flags risky ones. Tailnet machines are scanned on their Tailscale address, so your tailnet's access rules decide what's reachable.

</details>

<img src="assets/readme/divider.svg" width="100%" alt="">

## Learn

The left column has quests that teach home networking and Tailscale using your own network. Nothing is handed out for free: a quest moves only when you answer, run a command, or change something and ask Roundtrip to check. The plan behind it, with sources, is in [`reports/Home network and Tailscale learning plan.md`](reports/Home%20network%20and%20Tailscale%20learning%20plan.md).

| Arc | What you learn |
|---|---|
| Home base | Your addresses, your subnet, the router and NAT |
| Neighbours | ARP, private MACs, DHCP leases, latency and traffic on your LAN |
| The tailnet | Tailnet addresses, the mesh, keys and handshakes |
| Paths | NAT types, DERP relays, and how connections go direct |

- **You predict before you see.** Predictions lock before the answer shows, then get checked against what really happens. One of them, whether a device keeps its address until tomorrow, is graded the next day.
- **Checks use live data.** Point at a node, type a value, sort a list, or pick between answers whose wrong options are common misconceptions. The first miss gets a hint and the second shows the answer.
- **You explain it in your own words**, compare with a model answer and a short checklist, and it's kept in the **Notebook**.
- **Run buttons are read-only.** They run a fixed command (`ip route get`, `ip neigh`, `tailscale netcheck`, `tailscale ping`…) against an address already on your map and show the raw output. Roundtrip never changes a setting.
- **Quests that need a change are optional.** Turning UPnP on briefly is marked, with the risk and the undo spelled out. You make the change; Roundtrip only checks.
- **Quests wait for your network.** One that needs a phone on the tailnet says so until there is one. The relayed-peer capstone uses a recording, labelled simulated, if none of your peers is relayed.

A concept counts as understood once you've shown it in two kinds of check or on two different days. It then comes back for **Review** after 1, 3, 7, 16 and 35 days, rebuilt from that day's data, at most 10 a day. Getting one wrong sends it back to tomorrow.

Rewards make the map easier to read. **Masks** marks devices with made-up MAC addresses, **Read your NAT** writes your NAT type above you, and **Stale handshake** adds handshake ages to tailnet machines. Capstones add a line to your field record. **Hide game** at the top right hides all of it and keeps the map.

<details>
<summary><b>Where data lives</b></summary>

Everything is in SQLite at `data/roundtrip.db`, through Node's built-in `node:sqlite`.

| Table | Holds |
| --- | --- |
| `devices` | LAN devices seen, names you gave them, first and last seen |
| `peers` | Tailnet machines: your names, and which LAN device each runs on |
| `ports` | Every port ever seen open per device: service, first seen, last open, when it closed |
| `coverage` | How far the crawler has explored each device |
| `events` | The log (last 5,000 entries) |
| `settings` | Your map location, crawler paused or not |
| `learn_quests` | Each quest you started: where you are, and what it's waiting to grade |
| `learn_concepts` | Concepts you've shown, their evidence and next review |
| `learn_notes` | Your explanations (the Notebook) |
| `learn_recognitions` | Your field record |
| `learn_data` | Small values quests share, such as the WAN address you read off the router |

The old automatic `xp_log` and `achievements` tables are dropped on start. Earlier versions used `data/state.json`; it's imported on first start and renamed to `state.json.imported`.

</details>

<details>
<summary><b>Files</b></summary>

```
server.js          HTTP server, live updates over Server-Sent Events
lib/collect.js     Wrappers around ip, nmap, avahi, tailscale, docker
lib/scanner.js     Scan loops, merging LAN and tailnet, change history
lib/crawler.js     Background port crawler
lib/portsets.js    Common, web-dev and sweep port lists
lib/store.js       SQLite storage
lib/classify.js    Device-type guesses with reasons
lib/theme.js       Omarchy theme to CSS colour roles
lib/traffic.js     Live traffic per device (tailscale counters, ss, /proc/net/dev)
lib/learn/         The quests
  index.js         Quest engine, concept mastery, review schedule
  quests.js        The quests, built from live data
  steps.js         Step types: predict, choose, point, explain, check…
  commands.js      The read-only commands a quest may run
  net.js           Address ranges, subnet maths, output parsers
public/index.html  The page
public/app.js      Panels, dossier, live reactions
public/learn.js    Quest list, quest, review and notebook panes
public/layout.js   Where each node sits: round-trip radius, bearings
public/scope.js    Canvas map: layers, bloom, turning
public/theme.js    Live theme colours for the canvases
public/portspace.js  The 256 × 256 port-space grid
public/sound.js    Synthesized UI sounds (Web Audio)
public/ports.js    Plain-language guide to common ports
omarchy/           The Omarchy shell plugin
  manifest.json    eric.roundtrip: service + bar widget
  Service.qml      Polls /api/summary, remembers what you've seen
  BarWidget.qml    Radar icon and its card
  scripts/install.sh  User unit, plugin copy, bar placement
assets/readme/     The pictures in this file
tools/readme-art.mjs  Draws them
```

</details>

<img src="assets/readme/divider.svg" width="100%" alt="">

## FAQ

> [!NOTE]
> **Does it need root?**<br>
> No. Without root nmap can't fingerprint operating systems, so device types are guessed from mDNS services, open ports, the manufacturer and Tailscale's reported OS. The dossier says which clue it used.

> [!CAUTION]
> **Can I run it on someone else's network?**<br>
> Only one you own or have permission to scan. The crawler eventually knocks on all 65,535 ports of every device it finds, and that's exactly the kind of thing an IT department notices.

> [!TIP]
> **Why do my LAN devices point in random directions?**<br>
> Only things on the internet have a real bearing. Your printer is a few metres away in a direction Roundtrip can't know, so drag empty space and turn the map until it feels right.

> [!NOTE]
> **Where did the XP go?**<br>
> It was handed out for things the scanner did on its own. Now the only progress is what you work out yourself.

<div align="center">
<br>

<img src="assets/readme/divider.svg" width="60%" alt="">

<sub><code>1 packets transmitted, 1 received, 0% packet loss</code></sub>

</div>
