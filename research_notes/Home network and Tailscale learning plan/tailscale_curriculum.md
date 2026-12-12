# Tailscale curriculum: concepts, teaching order, misconceptions, and safe exercises (as of Dec 2026)

Research date: 2026-12-12. Tailscale moved its docs from `tailscale.com/kb/<n>/...` to `tailscale.com/docs/...`. Old KB links redirect, for example `/kb/1232/derp-servers` now goes to `/docs/reference/derp-servers`. Every docs page shows a "Last validated" date, which is quoted next to each finding below. Exercise labels in this file:
- **[OBSERVE]**: read-only. Uses the app's existing data or a read-only CLI command and changes nothing.
- **[LOCAL-CHANGE]**: changes a local device preference and can be undone with one command.
- **[POLICY-CHANGE]**: edits the tailnet policy file or an admin-console setting.
- **[EXPOSES]**: makes something reachable or publicly visible.

The exercise designs are my own (marked as inferences). The commands and behaviours they depend on are cited.

---

## 1. Core architecture: WireGuard, control plane vs data plane, keys, tailnet IPs, mesh vs hub-and-spoke

### Takeaway
Tailscale is a WireGuard mesh, which is the data plane. A central coordination server, the control plane, distributes public keys, addresses, and policy, and "carries virtually no traffic". Private keys never leave the device. Each device gets a stable 100.x address from the CGNAT range 100.64.0.0/10 and an IPv6 ULA address from fd7a:115c:a1e0::/48. Node keys expire after 180 days by default.

### Cited Findings
- "How Tailscale works" (Avery Pennarun, 20 Mar 2020) builds up the design in this order: WireGuard data plane, then hub-and-spoke VPNs and their latency and scaling problems, then the mesh and its key-management cost (a 10-node full mesh needs 90 tunnel configs), then the coordination server as a "drop box for public keys", key distribution, NAT traversal, DERP, ACLs, and finally audit logs and incremental deployment. — [How Tailscale works](https://tailscale.com/blog/how-tailscale-works)
- The control plane is hub-and-spoke but "carries virtually no traffic". The data plane is a mesh. "Note that the private key never, ever leaves its node." "Tailscale node connections are end-to-end encrypted." — [How Tailscale works](https://tailscale.com/blog/how-tailscale-works)
- Key distribution has four steps. Each node generates a keypair. It registers its public key and current location with the coordination server. It downloads the public keys and addresses of its peers. It configures WireGuard with those keys. Authentication is delegated to an identity provider (OAuth2/OIDC/SAML). — [How Tailscale works](https://tailscale.com/blog/how-tailscale-works)
- The article names one exception to "no hub": subnet routers act as hubs that decrypt packets and forward them to legacy networks. — [How Tailscale works](https://tailscale.com/blog/how-tailscale-works)
- WireGuard cryptokey routing: "Each network interface has a private key and a list of peers". Each peer is identified by its public key and has a list of AllowedIPs. On send, "the list of allowed IPs behaves as a sort of routing table". On receive, it "behaves as a sort of access control list": a decrypted packet whose source IP is outside the sender's AllowedIPs is dropped. Roaming: "the server discovers the endpoint of its peers by examining from where correctly authenticated data originates." — [WireGuard](https://www.wireguard.com/)
- Tailscale uses the userspace Go implementation (wireguard-go). — [How Tailscale works](https://tailscale.com/blog/how-tailscale-works)
- IPv4 addresses come from "the shared address space defined in RFC6598" (100.64.0.0/10, the CGNAT range). This avoids clashes with 10/8 and 192.168/16. "Tailscale IP addresses remain constant regardless of the device's physical location." The page warns of conflicts with "other VPNs that use the same address space". (Last validated 12 Jan 2026) — [Tailscale IP addresses](https://tailscale.com/docs/concepts/tailscale-ip-addresses)
- IPv6 addresses come from the ULA prefix fd7a:115c:a1e0::/48. A node's IP "will not change for as long as the node remains registered unless an Admin changes it". IPv6 works inside the tailnet even if the ISP has no IPv6. — [Reserved IP addresses](https://tailscale.com/docs/reference/reserved-ip-addresses); [IPv6 support](https://tailscale.com/docs/concepts/ipv6); [How Tailscale assigns IP addresses](https://tailscale.com/docs/concepts/ip-and-dns-addresses). An older macOS doc variant gives the prefix as /96, so the sources disagree slightly. Treat /48 as current.
- Key expiry: "By default, new domains are set with an expiry period of 180 days". Admins can set 1–180 days. When a key expires, "connections to/from the given endpoint will stop working". Key expiry can be disabled per device. Tagged devices have key expiry disabled by default. Renewal is `tailscale up --force-reauth`, which can drop the connection, so do not run it remotely over SSH or RDP. Admins can "temporarily extend key" for 30 minutes. (Last validated 5 Jan 2026) — [Key expiry](https://tailscale.com/docs/features/access-control/key-expiry)
- ACL enforcement is distributed: "Each node is responsible for blocking incoming connections that should not be allowed, at decryption time." The coordination server also sends each node only the peers it is allowed to reach. — [How Tailscale works](https://tailscale.com/blog/how-tailscale-works)
- `tailscale status --verbose` adds a `hybrid-pq` label for post-quantum sessions. This is a newer CLI feature. — [Tailscale CLI](https://tailscale.com/docs/reference/tailscale-cli)

### Inferences (exercise designs)
- **[OBSERVE] "Mesh, not hub"**: In the app, count peers and draw every pair as a potential direct line. Ask the learner to compute n(n-1) tunnel configs for their tailnet (the blog's 10 nodes give 90) and compare that with a hub VPN, which needs n tunnels. Then show that the coordination server is not on any data line.
- **[OBSERVE] "Spot the CGNAT range"**: Check that every Tailscale IP in `status --json` falls in 100.64.0.0–100.127.255.255 and that every IPv6 address starts with fd7a:115c:a1e0:. Quiz question: "Why not 192.168.x?" Answer: to avoid clashing with home LANs.
- **[OBSERVE] "Key expiry countdown"**: Use the KeyExpiry field from status JSON. Rank devices by days left. Ask why a tagged server shows no expiry (tags disable it by default). Ask what happens on expiry (connections stop). Do NOT have the learner run `--force-reauth` remotely.
- **[OBSERVE] "Roaming"**: Move a phone from Wi-Fi to cellular and watch its current address (CurAddr) change while its 100.x address stays the same. This shows WireGuard roaming and stable tailnet IPs.

### Gaps
- I did not fetch a current docs page that names the exact `status --json` field set. The CLI doc only says the JSON format is "subject to change". The app's existing parser is the practical reference.

---

## 2. NAT traversal: STUN, disco, hole punching, hard NAT, birthday paradox, port mapping, peer relays

### Takeaway
Direct connections come from both sides sending outbound UDP at the same time, using addresses learned via STUN and exchanged over a side channel (DERP / disco). This works for "easy" NAT (endpoint-independent mapping). It is hard when NAT mapping varies by destination ("hard NAT", which netcheck reports as `MappingVariesByDestIP: true`). UPnP, NAT-PMP, and PCP can rescue some cases. When direct fails, traffic goes first to a **peer relay** (GA Feb 2026) and then to DERP.

### Cited Findings
- "How NAT traversal works" (David Anderson, 21 Aug 2020) teaches in this order: (1) prerequisites (UDP, control of the socket), (2) stateful firewalls ("packets must flow out before packets can flow back in"), (3) simultaneous transmission plus a side channel, with a common 30 s UDP idle timeout, (4) NAT as "stateful firewalls with one more really annoying feature", (5) STUN, (6) NAT taxonomy, where RFC 4787 EIM is "easy" and EDM is "hard", (7) relays/DERP, (8) the birthday paradox for one hard side, (9) port mapping (UPnP IGD, NAT-PMP, PCP), (10) double NAT and CGNAT with hairpinning, (11) IPv6 and NAT64, (12) ICE: "try everything at once, and pick the best thing that works", (13) end-to-end security and path maintenance. — [How NAT traversal works](https://tailscale.com/blog/how-nat-traversal-works)
- STUN plus simultaneous send gets direct connections "over 90% of the time". The STUN socket must be the same socket used for data. — [How NAT traversal works](https://tailscale.com/blog/how-nat-traversal-works)
- Birthday-paradox figures, with one hard side opening about 256 ports: 174 probes give 50%, 256 give 64%, 1024 give 98%, and 2048 give 99.9%. At 100 probes/s, half of attempts succeed in under 2 s. With both sides hard, about 54,000 packets (~9 min) give 50%, and success after 20 s is ~0.01%. — [How NAT traversal works](https://tailscale.com/blog/how-nat-traversal-works)
- "many devices come with a single 'UPnP' checkbox" that toggles UPnP, NAT-PMP, and PCP together. Double NAT breaks port mapping because only the outermost NAT matters. Two peers behind the same CGNAT need hairpinning. — [How NAT traversal works](https://tailscale.com/blog/how-nat-traversal-works)
- Tailscale departs from the ICE RFC by picking paths by measured RTT (since v0.100.0). Connections start on DERP and upgrade in the background. — [How NAT traversal works](https://tailscale.com/blog/how-nat-traversal-works)
- Disco (discovery) protocol: Ping, Pong, and CallMeMaybe messages over UDP, encrypted with NaCl box under a separate per-node **disco key** that is distinct from the WireGuard node key. Pong returns the observed ip:port, much like STUN. CallMeMaybe asks the peer to open a path back. Newer versions add CallMeMaybeVia and BindUDPRelayEndpoint* messages for peer relays. — [disco package, pkg.go.dev](https://pkg.go.dev/tailscale.com@v1.106.4/disco); [DeepWiki magicsock overview (secondary)](https://deepwiki.com/tailscale/tailscale/4.3-endpoint-discovery-and-nat-traversal). The "How NAT traversal works" blog post does not use the word "disco".
- Tailscale relays when both sides have hard NAT, or when one side is hard and the other easy. Easy+easy or no NAT typically gives a direct connection. IPv6 counts as easy. `MappingVariesByDestIP` is "the most important field" for diagnosing missed direct connections. True means hard NAT, and DERP relay is likely. A device that has a port-mapping protocol may still connect directly even when that field is true. (Last validated 7 Jan 2026) — [Device connectivity](https://tailscale.com/docs/reference/device-connectivity)
- Connection types are **direct**, **peer relay** ("used first if available because they usually offer better performance than DERP servers"), and **DERP relay**. `tailscale status` shows `active` with `direct`, `relay`, or `peer-relay`, plus `idle` and `-` (never any traffic). — [Device connectivity](https://tailscale.com/docs/reference/device-connectivity); [Tailscale CLI](https://tailscale.com/docs/reference/tailscale-cli)
- **Peer relays**: public beta in Oct 2025, GA around 18–19 Feb 2026. GA added observability metrics such as `tailscaled_peer_relay_forwarded_packets_total`. — [Peer Relays GA blog](https://tailscale.com/blog/peer-relays-ga); [Peer Relays beta blog, 29 Oct 2025](https://tailscale.com/blog/peer-relays-beta). The GA date comes from the search summary and third-party write-ups, because the official page returned only partial text.
- Enabling a peer relay: run `tailscale set --relay-server-port=40000` on the relay device and add a grant with app capability `tailscale.com/cap/relay` (src = devices that need it, dst = the relay). Disable it with `tailscale set --relay-server-port=""`. Requirements: Tailscale 1.86+, a relay that is not iOS/tvOS/Android, a reachable UDP port, and an Owner/Admin/Network-admin role. Verify with `tailscale status | grep peer-relay`. Warnings: a broad `src` such as `*` causes unintended routing and high latency. "Peer relays are not intended to replace DERP servers." (Last validated 4 Feb 2026) — [Tailscale Peer Relays](https://tailscale.com/docs/features/peer-relay)

### Inferences (exercise designs)
- **[OBSERVE] "Read your NAT"**: Show netcheck's UDP, IPv4/IPv6, MappingVariesByDestIP, and PortMapping. The learner classifies their home router as easy or hard NAT and as port-mapping capable or not, then explains the meaning of each field in their own words.
- **[OBSERVE] "Predict the path"**: For two peers, the learner predicts direct or relayed from what they know of each side's NAT (home, phone on cellular, office). Then they check the connection type in status. Hard+hard or hard+easy predicts relay, per the connectivity doc. Phones on carrier CGNAT are a good surprise case.
- **[OBSERVE / safe command] "Watch the upgrade"**: Run `tailscale ping <peer>` to an idle peer. The first pong usually comes `via DERP(xxx)`, and later ones come via `ip:port` once hole punching succeeds. By default the command stops when a direct path exists (see §6 for the output format). The learner records how many pings the upgrade took. Running `tailscale ping -c 30 --until-direct=false` instead lets them see the steady state.
- **[OBSERVE] "Birthday math"**: Quiz from the blog table: "If one side is hard NAT and opens 256 ports, how many random probes give a 98% chance?" (1024).
- **[OBSERVE] "Double NAT detective"**: Compare the router's WAN IP (from the LAN map side of the app) with netcheck's public IPv4. If the WAN address is 100.64/10 or private, the ISP uses CGNAT or there is double NAT, so port mapping cannot help. This links the LAN half of the app to the tailnet half.
- **[LOCAL-CHANGE + POLICY-CHANGE] Peer relay (advanced, optional)**: This needs a policy grant and an open UDP port. Risk: a mis-scoped `src` reroutes traffic. On a home tailnet where everything is already direct, it is probably not worth doing. Prefer it as a "read about it" quest unless the learner has a hard-NAT peer.
- **[LOCAL-CHANGE, router] Toggle UPnP**: Turning UPnP/NAT-PMP on the router on or off changes netcheck's PortMapping result. It is a router setting outside Tailscale and has its own security tradeoff (any LAN device can open ports), so label it optional and router-level.

### Gaps
- No official 2026 per-field doc for netcheck's "hairpinning" or "CaptivePortal" lines. Field semantics beyond the four documented ones are unverified.
- The exact Tailscale UDP listen port (commonly 41641) and router-config advice (such as static port on pfSense) were not covered by the fetched connectivity doc.

---

## 3. DERP: what it is, region choice, encryption, custom DERP

### Takeaway
DERP (Designated Encrypted Relay for Packets) relays run by Tailscale do two jobs. They are the side channel for NAT traversal and the last-resort relay. Each client picks a latency-based "home DERP". DERP only forwards WireGuard ciphertext and cannot decrypt it. Custom DERP is rarely needed, and peer relays are now preferred.

### Cited Findings
- DERP is the fallback when UDP is blocked or STUN/ICE fails. It is "like TURN" but uses HTTPS streams and WireGuard keys. Traffic is routed through the DERP nearest each recipient. "It just blindly forwards already-encrypted traffic from one node to another." "there is never a way for a DERP server to decrypt your traffic." DERP also provides TCP fallback, which WireGuard lacks. The server code is open source. — [How Tailscale works](https://tailscale.com/blog/how-tailscale-works)
- "Most connections between tailnet devices only use DERP servers to establish a direct connection." Clients get a DERP map from the coordination server, choose a home DERP by latency, and report it. The coordination server shares that choice with peers. If a region becomes unreachable, clients move to the next closest. Fallback order is direct, then peer relay, then DERP. "In most cases, there's no need to run a custom DERP server". A custom DERP means building and maintaining `cmd/derper`, and it lacks device sharing and some control-plane optimisations. (Last validated 21 Jan 2026) — [DERP servers](https://tailscale.com/docs/reference/derp-servers)
- DERP doubles as the path-discovery side channel. — [How NAT traversal works](https://tailscale.com/blog/how-nat-traversal-works)
- netcheck reports the "Nearest DERP" and per-region "DERP latency". The lowest-latency region is used. — [Tailscale CLI](https://tailscale.com/docs/reference/tailscale-cli)

### Inferences (exercise designs)
- **[OBSERVE] "Home DERP on the compass"**: The app already draws DERP cities by bearing. The learner first predicts their home DERP from geography, then checks netcheck's preferred DERP. Is the nearest city by distance also the lowest-latency one? Not always, because of routing and peering.
- **[OBSERVE] "Whose relay?"**: For a relayed peer, the status Relay field shows the peer's home DERP region. Ask why two peers on different continents might relay through the recipient's nearest region (per the blog, traffic goes via the DERP nearest each recipient).
- **[OBSERVE] Latency sorting quiz**: Rank the DERP regions by netcheck latency and compare that ranking with great-circle distance. Discuss outliers.
- **[OBSERVE] Encryption check**: Multiple-choice: "A peer shows `relay "fra"`. Can the Frankfurt DERP read your SSH session?" Answer: no, because private keys never leave nodes.
- Custom DERP: describe only. Do not make it an exercise, because it is an infrastructure commitment.

### Gaps
- Exact current DERP region list and count for 2026 were not fetched. The app's live netcheck data is authoritative for the learner.

---

## 4. MagicDNS, split DNS, 100.100.100.100, tailnet name (.ts.net)

### Takeaway
MagicDNS gives every device a name `<machine>.<tailnet>.ts.net`, plus short names through search domains. A local resolver at 100.100.100.100 ("Quad100", IPv6 fd7a:115c:a1e0::53) answers tailnet names locally and forwards the rest. Quad100 is device-local, so other peers cannot reach your Quad100.

### Cited Findings
- "MagicDNS automatically registers DNS names for devices in your network." Tailnet names end in `.ts.net` (e.g., `tailab12.ts.net`). The FQDN is machine plus tailnet (e.g., `monitoring.yak-bebop.ts.net`). Short names work via search domains. Shared devices need the FQDN. MagicDNS is on by default for tailnets created on or after 20 Oct 2022. The old `beta.tailscale.net` names ended 13 Sep 2024. To stop accepting tailnet DNS on Linux, run `tailscale set --accept-dns=false`. (Last validated 5 Jan 2026) — [MagicDNS](https://tailscale.com/docs/features/magicdns)
- Quad100 "operates as a device-local service". Its DNS resolver on port 53 resolves tailnet names locally, forwards other queries (to the exit node when one is in use), and can use DoH. A web device-management UI is on port 80, enabled by default since v1.64.0. "Other devices cannot access your device using" this address. The IPv6 equivalent is fd7a:115c:a1e0::53. (Last validated 12 Jan 2026) — [Quad100](https://tailscale.com/docs/reference/quad100)
- `tailscale dns status` (v1.74+) shows the local forwarder and MagicDNS config. `tailscale dns query` (v1.76+) runs a query through the local forwarder. — [Tailscale CLI](https://tailscale.com/docs/reference/tailscale-cli)
- 4via6 adds MagicDNS names of the form `10-1-1-16-via-7`. — [4via6 subnets](https://tailscale.com/docs/features/subnet-routers/4via6-subnets)

### Inferences (exercise designs)
- **[OBSERVE] "Name the node"**: Match each peer's MagicDNS FQDN to its 100.x IP. The learner identifies the tailnet name component.
- **[OBSERVE / safe command] "Ask Quad100"**: Run `tailscale dns status`, then `tailscale dns query <peer-shortname>`, then `dig @100.100.100.100 <peer>.<tailnet>.ts.net`. Compare the result with `dig @<router-ip> <peer>.<tailnet>.ts.net`, which should fail because the LAN resolver knows nothing about tailnet names. This connects the LAN map to the tailnet map.
- **[OBSERVE]** Open `http://100.100.100.100` locally to see the device web UI (v1.64+). Warn that it can change settings, so treat it as look-only.
- **[LOCAL-CHANGE]** `tailscale set --accept-dns=false`, then retry the short name and watch it fail, then `--accept-dns=true`. Low risk, reversible. It may briefly break name lookups for tailnet hosts.

### Gaps
- Split DNS (restricting a nameserver to a domain in the admin DNS page) and "Override local DNS" were not covered by the fetched MagicDNS page. I did not verify the current 2026 UI wording. Any split DNS exercise would be [POLICY-CHANGE] in the admin console.

---

## 5. Access control: grants vs ACLs, tags, autogroups, Tailnet Lock, device approval, key expiry

### Takeaway
The policy is deny-by-default and is enforced on each receiving node. **Grants** are the recommended syntax as of 2026. The older ACL form ("legacy ACLs") still works and can coexist with grants, and it is not stated to be deprecated. Tags give devices a non-user identity, and tagged devices do not expire by default. Tailnet Lock (trusted-node signing, which protects against a compromised control plane) and device approval (admin gate) are **mutually exclusive**.

### Cited Findings
- "Grants can do everything ACLs can, plus they facilitate application-level permissions and route filtering." "The recommended best practice is to favor grants for most use cases." ACLs are called "legacy ACLs" and can coexist with grants. A grant has `src`, `dst`, and `ip` and/or `app`, with optional `srcPosture` and `via`. Example: `"ip": ["tcp:443", "udp:53"]`. App capability example: `tailscale.com/cap/tailsql`. Selectors include users, `group:`, `tag:`, `autogroup:admin`, plus `autogroup:internet` and `svc:<name>` (Tailscale Services) as destinations. (Last validated 24 Jul 2026) — [Grants](https://tailscale.com/docs/features/access-control/grants)
- A peer relay is itself authorised by a grant with an `app` capability (`tailscale.com/cap/relay`). This is a concrete example of grants doing more than ACLs. — [Peer Relays](https://tailscale.com/docs/features/peer-relay)
- Tagged devices have key expiry disabled by default. — [Key expiry](https://tailscale.com/docs/features/access-control/key-expiry)
- Tailnet Lock: a new node joins only if a trusted node signs it, so if the coordination server were compromised, "attackers can't send or receive traffic in your tailnet". It is trust-on-first-use and needs at least 2 signing nodes (max 20). Commands are `tailscale lock init | status | sign <nodekey> <tlpub>`. Disablement secrets must be stored, because if they are lost and Tailscale support was not given one, "the tailnet cannot be recovered". Android cannot be a signing node. Requires v1.46.1+. "You cannot enable both Tailnet Lock and device approval—they are mutually exclusive features." (Last validated 2 Dec 2025) — [Tailnet Lock](https://tailscale.com/docs/features/tailnet-lock)
- Device approval: admins approve new devices before they can send or receive. "Pre-approved" auth keys bypass it. Available on all plans. There is a `nodeNeedsApproval` webhook. (Last validated 5 Jan 2026) — [Device approval](https://tailscale.com/docs/features/access-control/device-management/device-approval)
- SSH policy (part of the policy file): actions are `accept` and `check`. `check` re-authenticates every `checkPeriod` (default 12 h, range 1 min–168 h, or `always`). `autogroup:nonroot` means any non-root user. The docs warn that broadening `dst` from `autogroup:self` while keeping `autogroup:nonroot` lets anyone in `src` log in as any non-root user. The default policy lets members SSH to their own devices in check mode. (Last validated 5 Jan 2026) — [Tailscale SSH](https://tailscale.com/docs/features/tailscale-ssh)
- `tailscale whois ip[:port]` shows Machine (Name, ID, Addresses, AllowedIPs, Tags), User, and Capabilities. — [Tailscale CLI](https://tailscale.com/docs/reference/tailscale-cli)

### Inferences (exercise designs)
- **[OBSERVE] "Who is that?"**: Run `tailscale whois <peer-100.x>` for each peer. Tagged devices show tags instead of a user identity. Ask the learner which peers are owned by a person and which by a tag, and how that relates to missing key expiry.
- **[OBSERVE] "Read the policy"**: Open the admin console policy file in read-only mode and translate each grant into English ("src X may reach dst Y on ports Z"). Then ask "Can my phone reach my NAS on port 22?" and check the answer.
- **[OBSERVE] "Is it the firewall or the policy?"**: Use the `tailscale ping` help text to tell the two apart. If `tailscale ping` works but OS ping does not, an OS firewall is blocking. A peer that never appears in your netmap is filtered by policy (see §6).
- **[POLICY-CHANGE] "Write your first grant"** (optional, advanced): Add a narrow grant (e.g., one tag to one host on `tcp:443`). Use the policy editor's preview/tests before saving. Risk: a typo or over-broad rule can cut off access or open too much, so keep a copy of the previous policy. Strictly optional.
- **[POLICY-CHANGE, high risk] Tailnet Lock**: describe only. On a personal tailnet, losing the disablement secrets makes the tailnet unrecoverable. Do not include it as a quest action, only as a knowledge quiz. The same goes for device approval: low risk, but it changes the onboarding flow.

### Gaps
- The full autogroup list (`autogroup:member`, `autogroup:self`, `autogroup:tagged`, `autogroup:nonroot`, `autogroup:internet`, `autogroup:admin`, `autogroup:shared`, …) was not confirmed from the grants page. Only `admin` and `internet` are listed there. `nonroot` and `self` are confirmed from the SSH page. Check against the targets/selectors reference.
- Whether newly created tailnets in 2026 get a default policy written in grants or ACL syntax was not confirmed.
- Tags docs (tagOwners, tags replacing user identity) were not fetched directly.

---

## 6. Features: exit nodes, subnet routers and 4via6, app connectors, Serve vs Funnel, Tailscale SSH, Taildrop, whois, ping, netcheck, debug, MTU

### Takeaway
Exit nodes carry **internet** traffic. Subnet routers carry traffic to **private LANs** (4via6 handles overlapping LANs). App connectors route by **domain name**. Serve shares a service **inside the tailnet only**, while Funnel publishes it to the **public internet** (beta). Tailscale SSH replaces SSH keys with tailnet identity. `tailscale ping` shows the *path* a packet took. The tailscale0 MTU is 1280.

### Cited Findings
**Exit nodes** (last validated 15 Dec 2025)
- "An exit node routes all of a device's public internet traffic." Rule of thumb: "To route internet traffic, use an exit node", while subnet routers serve private networks. Related features: recommended exit nodes, mandatory exit nodes, Mullvad exit nodes, exit node flow logs. Available on all plans. — [Exit nodes](https://tailscale.com/docs/features/exit-nodes)
- CLI: `tailscale set --advertise-exit-node`, `tailscale set --exit-node=<ip|name>`, `--exit-node=auto:any` (follows the suggested node), `--exit-node=` to disable, `--exit-node-allow-lan-access`, `tailscale exit-node list [--filter=<country>]`, `tailscale exit-node suggest`. — [Tailscale CLI](https://tailscale.com/docs/reference/tailscale-cli)
- When an exit node is in use, Quad100 forwards non-tailnet DNS to the exit node. — [Quad100](https://tailscale.com/docs/reference/quad100)

**Subnet routers and 4via6**
- `tailscale set --advertise-routes=10.0.0.0/8,192.168.0.0/24`. An empty value stops advertising. `--accept-routes` defaults to on for Windows, iOS, Android, and macOS, and **off on Linux and other platforms**. — [Tailscale CLI](https://tailscale.com/docs/reference/tailscale-cli)
- 4via6 maps overlapping IPv4 subnets into unique IPv6 prefixes by site ID (0–65535). `tailscale debug via 7 10.1.1.0/24` gives `fd7a:115c:a1e0:b1a:0:7:a01:100/120`. MagicDNS names look like `10-1-1-16-via-7`. Policy rules must use the IPv6 form. Requires v1.24+ to advertise (v1.58+ for site IDs above 255). The docs advise upgrading to v1.102.3+ per security bulletin TS-2026-011. (Last validated 5 Oct 2026) — [4via6 subnets](https://tailscale.com/docs/features/subnet-routers/4via6-subnets)

**App connectors** (last validated 7 Oct 2026)
- An app connector "works like a subnet router" but routes "by domain names instead of IP addresses". The connector resolves the configured domains via DoH, and "Discovered IP addresses are automatically advertised as routes". It needs a Linux device with a public IP and IP forwarding, and a tag. Available on all plans. The page does not label it beta. — [App connectors](https://tailscale.com/docs/features/app-connectors)

**Serve vs Funnel**
- Serve shares a local service with tailnet devices only. It requires HTTPS certificates to be enabled, and ACLs apply. `tailscale serve 3000` proxies `http://127.0.0.1:3000`. Serve injects identity headers `Tailscale-User-Login`, `Tailscale-User-Name`, and `Tailscale-User-Profile-Pic`, and strips spoofed copies of them. There are no identity headers for tagged sources or for Funnel traffic. Recommendation: bind the backend to localhost. `--accept-app-caps` (v1.92+) adds `Tailscale-App-Capabilities`. (Last validated 20 Jan 2026) — [Tailscale Serve](https://tailscale.com/docs/features/tailscale-serve)
- Funnel routes "traffic from the broader internet to a local service", including for people without Tailscale. It listens only on ports **443, 8443, 10000**. Public DNS resolves to a Funnel relay server, which TCP-proxies to your device. "The Funnel relay server cannot decrypt data sent over this proxy". TLS terminates on your device. Requirements: v1.38.3+, MagicDNS, HTTPS certs, and a `funnel` node attribute in the policy, which by default "includes all tailnet members". One port cannot be Serve and Funnel at the same time, and the most recent command wins. "Tailscale Funnel is currently in beta." (Last validated 20 Jan 2026) — [Tailscale Funnel](https://tailscale.com/docs/features/tailscale-funnel)
- Enabling HTTPS certificates publishes names: "the machine names are still published in the public ledger" (Certificate Transparency). "Do not enable the HTTPS feature if any of your machine names contain sensitive information." Setup requires acknowledging that "your machine names and your tailnet DNS name will be published on a public ledger." Certificates are from Let's Encrypt via DNS-01, the private keys stay local, and certificates last 90 days. (Last validated 10 Dec 2025) — [HTTPS certificates](https://tailscale.com/docs/how-to/set-up-https-certificates)

**Tailscale SSH** (last validated 5 Jan 2026)
- `tailscale set --ssh` makes Tailscale claim port 22 on the Tailscale IP only. Existing sshd and authorized_keys are untouched. Warning: "Running `tailscale set --ssh` will cause any existing SSH connections you have to the host's Tailscale IP to hang." Restarting tailscaled ends sessions. Only Linux and open-source macOS tailscaled can be targets. — [Tailscale SSH](https://tailscale.com/docs/features/tailscale-ssh)

**Taildrop**
- `tailscale file cp <files...> <target>:` sends files. `tailscale file get [--wait] [--loop] [--conflict=skip|overwrite|rename] <dir>` receives them. `--targets` lists valid targets. — [Tailscale CLI](https://tailscale.com/docs/reference/tailscale-cli)

**Diagnostics**
- `tailscale ping`: "Ping a host at the Tailscale layer, see how it routed." "The first ping or so will likely go over DERP ... while NAT traversal finds a direct path through." "If 'tailscale ping' works but a normal ping does not, that means one side's operating system firewall is blocking packets." By default it stops after 10 pings or once a direct path is found. Output format is `pong from <name> (<ip>) via <route> in <latency>`, where route is `DERP(<region>)`, `peer-relay(...)`, or the direct `ip:port`. If no direct path is found it reports "direct connection not established". `--tsmp` pings "through WireGuard, but not either host OS stack", `--icmp` pings "through WireGuard, but not the local host OS stack", and `--peerapi` hits the peer's PeerAPI HTTP server. — [ping.go source](https://github.com/tailscale/tailscale/blob/main/cmd/tailscale/cli/ping.go)
- `tailscale netcheck` fields: UDP, IPv4/IPv6, MappingVariesByDestIP, PortMapping (UPnP/NAT-PMP/PCP), Nearest DERP, DERP latency. Flags `--every`, `--format=json|json-line`, `--verbose`. — [Tailscale CLI](https://tailscale.com/docs/reference/tailscale-cli)
- Other CLI: `tailscale ip [-4|-6] [host]`, `tailscale metrics print`, `tailscale lock status`, `tailscale status --active`. — [Tailscale CLI](https://tailscale.com/docs/reference/tailscale-cli)
- MTU: Tailscale uses 1280 on tailscale0, the smallest MTU IPv6 permits, chosen to work across networks. Raising it is not recommended. — [Troubleshoot TCP connection issues](https://tailscale.com/docs/reference/troubleshooting/network-configuration/tcp-connection-two-devices.md); [tailscale/tailscale issue #11002](https://github.com/tailscale/tailscale/issues/11002)

### Inferences (exercise designs)
- **[OBSERVE] "Three pings"**: Run `tailscale ping <peer>`, `tailscale ping --tsmp <peer>`, and plain OS `ping <100.x>`. Explain which layers each one tests (disco path, WireGuard+tailscaled, full OS stack). If plain ping fails while the others succeed, look at the OS firewall.
- **[OBSERVE] "Exit node shopping"**: The app already lists exit node options. Run `tailscale exit-node list` / `suggest` and compare the suggestion with the DERP latency map.
- **[LOCAL-CHANGE] "Ride the exit"**: Use `tailscale set --exit-node=<home-node>` from a laptop away from home, check the public IP, then `tailscale set --exit-node=`. Risks: the exit node operator sees your traffic's destinations and any non-TLS content once it leaves the tailnet. LAN access breaks unless `--exit-node-allow-lan-access` is set. Advertising a node as an exit node requires admin approval, a [POLICY-CHANGE].
- **[OBSERVE] Path change on exit**: While an exit node is active, the app should show tx/rx climbing on that peer. Have the learner predict which peer's byte counters move.
- **[LOCAL-CHANGE, EXPOSES-to-tailnet] "Serve a hello page"**: `tailscale serve 8080` (foreground, Ctrl-C stops it), with the backend bound to 127.0.0.1. Prerequisite: enabling HTTPS certificates publishes machine and tailnet names to CT logs, which is an **irreversible disclosure**, so check the hostnames first. Reachable only within the tailnet, subject to policy.
- **[EXPOSES-public] "Funnel"**: `tailscale funnel 8080` makes the service public on the internet with a shareable URL. It requires the funnel nodeAttr ([POLICY-CHANGE]). Present it as optional with a strong warning. Use a static test page, stop it immediately (`tailscale funnel reset` or Ctrl-C on a foreground run), and never expose an admin UI.
- **[LOCAL-CHANGE] Taildrop**: `tailscale file cp test.txt <phone>:`. Low risk.
- **[OBSERVE] "4via6 calculator"**: `tailscale debug via 7 192.168.1.0/24` only prints the IPv6 mapping and changes nothing. Good for a "decode the hex" puzzle: 192.168.1.0 maps to c0a8:0100.
- **[OBSERVE] MTU**: `ip link show tailscale0` shows mtu 1280. Quiz: why 1280? (the IPv6 minimum, plus WireGuard overhead headroom.)
- **[LOCAL-CHANGE + POLICY-CHANGE] Subnet router**: Advertising the home LAN (`--advertise-routes=192.168.x.0/24`) needs IP forwarding on Linux, admin route approval, and `--accept-routes` on Linux clients. Risk: every tailnet member permitted by policy can now reach every LAN device, including IoT devices that have no authentication. Accepting routes on a device that is itself on that LAN can cause odd routing. Advanced and optional.

### Gaps
- `tailscale debug` subcommands are intentionally undocumented and change between versions. Only `debug via` is documented, in the 4via6 page. Treat other debug subcommands as unstable.
- Exact `tailscale serve/funnel --bg`, `status`, `reset` syntax for 2026 was not shown in the fetched pages. The pages point to `--help`.
- Tailscale Services (`svc:` selectors) appear in the grants doc, but I did not research their status or how they relate to Serve.
- Exit node DNS details and Linux IP-forwarding steps live on sub-pages I did not fetch.

---

## 7. Common misconceptions

### Takeaway
Most misconceptions come from mapping Tailscale onto a classic hub VPN. The coordination server, DERP, and Funnel relays never hold your private keys. Traffic between nodes is end-to-end WireGuard. "Private by default" stops being true when you use Funnel, exit nodes, subnet routers, or HTTPS certificate names.

### Cited Findings
- *"Relayed means the relay can read my traffic."* False. DERP "blindly forwards already-encrypted traffic", and "there is never a way for a DERP server to decrypt your traffic". The same holds for Funnel relays ("cannot decrypt data sent over this proxy"). — [How Tailscale works](https://tailscale.com/blog/how-tailscale-works); [DERP servers](https://tailscale.com/docs/reference/derp-servers); [Funnel](https://tailscale.com/docs/features/tailscale-funnel)
- *"Tailscale is a VPN server / all my traffic goes through Tailscale."* False. The coordination server "carries virtually no traffic". The data plane is peer-to-peer. By default only tailnet traffic is routed, and internet traffic goes through Tailscale only when you pick an exit node. — [How Tailscale works](https://tailscale.com/blog/how-tailscale-works); [Exit nodes](https://tailscale.com/docs/features/exit-nodes)
- *"Relayed = broken."* Partly false. Connections start on DERP and upgrade in the background. Relay is a normal fallback for hard NAT, and peer relays now offer a faster relay tier. — [How NAT traversal works](https://tailscale.com/blog/how-nat-traversal-works); [Device connectivity](https://tailscale.com/docs/reference/device-connectivity)
- *"Funnel is private / just like Serve."* False. Funnel is public internet. Serve is tailnet-only. — [Funnel](https://tailscale.com/docs/features/tailscale-funnel); [Serve](https://tailscale.com/docs/features/tailscale-serve)
- *"My machine names are private."* Not if HTTPS certificates are enabled, because they are published on the public CT ledger. — [HTTPS certificates](https://tailscale.com/docs/how-to/set-up-https-certificates)
- *"100.x addresses are public internet IPs."* False. They are in RFC 6598 shared (CGNAT) space and are not exposed publicly. — [Tailscale IP addresses](https://tailscale.com/docs/concepts/tailscale-ip-addresses)
- *"If tailscale ping works, the service is reachable."* Not necessarily. `tailscale ping` works at the Tailscale layer, and the OS firewall may still block. — [ping.go](https://github.com/tailscale/tailscale/blob/main/cmd/tailscale/cli/ping.go)
- *"Tailscale could secretly add a device to my tailnet and I couldn't stop it."* That is the threat Tailnet Lock exists to prevent. Without Tailnet Lock you do trust the control plane to distribute keys. — [Tailnet Lock](https://tailscale.com/docs/features/tailnet-lock)
- *"The nearest DERP on the map is my home DERP."* Home DERP is chosen by measured latency, not distance. — [DERP servers](https://tailscale.com/docs/reference/derp-servers)
- *"Exit node = privacy like a commercial VPN."* The exit node operator (you, or Mullvad for Mullvad nodes) sees traffic leave toward the internet. Encryption covers only the tailnet hop. (Inference from exit-node routing semantics. Not stated verbatim in the fetched page.)

### Inferences
- Each misconception works well as a true/false "myth-buster" quest answered against live data. For example, "This peer shows relay 'fra'. True or false: Frankfurt can read this traffic?"

### Gaps
- No official Tailscale "myths" page was found. The list is assembled from statements across the docs.

---

## 8. Official learning material and its teaching order; recommended sequence for this app

### Takeaway
I found no official "Tailscale University" or structured learning path. Tailscale's canonical teaching texts are two blog posts, "How Tailscale works" (2020) and "How NAT traversal works" (2020). The docs follow quickstart, then concepts, then features, then reference. The official YouTube channel (50k subscribers by Nov 2025) has a "Tailscale Explained" feature series. tailscale.com/learn is a marketing-style article library, not a curriculum.

### Cited Findings
- "How Tailscale works" order: WireGuard, hub-and-spoke, mesh, coordination server, key exchange, identity provider login, NAT traversal, DERP, ACLs, audit logs, incremental deployment. — [How Tailscale works](https://tailscale.com/blog/how-tailscale-works)
- "How NAT traversal works" order: firewalls, simultaneous transmission, NAT, STUN, EIM/EDM, relays, birthday paradox, port mapping, double NAT/CGNAT, IPv6, ICE, security. — [How NAT traversal works](https://tailscale.com/blog/how-nat-traversal-works)
- tailscale.com/learn lists about 16 articles (zero-trust VPN guide, site-to-site VPN, comparisons, MCP/Claude Code integrations, "What are Nodes?"), with no categories or suggested order. None directly covers how Tailscale works, NAT traversal, or WireGuard. — [Tailscale Learn](https://tailscale.com/learn)
- The quickstart creates a tailnet and links a setup video. — [Tailscale quickstart](https://tailscale.com/docs/how-to/quickstart)
- The Tailscale YouTube channel crossed 50,000 subscribers (Alex Kretzschmar, 20 Nov 2025). The post promises "More ambitious labs, clearer demos, richer behind-the-scenes explainers". — [50k YouTube subscribers](https://tailscale.com/blog/50k-youtube-subscribers)
- "Tailscale Explained" episodes include Subnet Routers, Exit Nodes, ACLs 101, and What is Tailscale SSH. This evidence comes from secondary pages, so the full episode list is unverified. — [Recapio summary (secondary)](https://recapio.com/digest/subnet-routers-tailscale-explained-by-tailscale)
- Third-party structured course: Flavio Copes, 7 modules / 35 lessons (not official). — [flaviocopes.com](https://flaviocopes.com/courses/tailscale/)

### Inferences: recommended teaching order for Roundtrip Netrun
Following Tailscale's own two-post sequence (architecture first, then NAT traversal), mapped to the app's data:
1. **Tailnet basics** (all [OBSERVE]): devices, owners, OS, online/offline, 100.x and fd7a: addresses, MagicDNS names, the tailnet `.ts.net` name. Quest: "Name every node and its two IPs."
2. **Mesh vs hub; control vs data plane** ([OBSERVE]/quiz): the coordination server only distributes keys. Quest: "Compute your tailnet's full-mesh tunnel count."
3. **WireGuard keys and cryptokey routing** (quiz): public/private keys, AllowedIPs as routing table and ACL, last handshake. Quest: "Which peer has the stalest handshake, and why (idle)?"
4. **Key expiry and identity** ([OBSERVE] + `tailscale whois`): user vs tagged devices, expiry countdown.
5. **Connection types** ([OBSERVE]): direct / relay / peer-relay / idle / `-`, using status and rx/tx.
6. **DERP** ([OBSERVE]): home DERP, latency vs bearing on the compass, encryption myth-buster.
7. **NAT traversal** ([OBSERVE] + `tailscale netcheck`, `tailscale ping`): easy vs hard NAT, MappingVariesByDestIP, port mapping, watch DERP upgrade to direct, birthday-paradox quiz, CGNAT/double-NAT detective linking to the LAN map.
8. **DNS** ([OBSERVE] + `tailscale dns status/query`, dig against Quad100 vs the router).
9. **Diagnostics layer cake** ([OBSERVE]): tailscale ping vs `--tsmp` vs OS ping, MTU 1280.
10. **Access control** ([OBSERVE] reading the policy; optional [POLICY-CHANGE] first narrow grant): grants vs legacy ACLs, tags, autogroups, SSH check vs accept.
11. **Routing features** ([LOCAL-CHANGE]/[POLICY-CHANGE], optional): exit node use first (reversible client-side), then advertising an exit node, then subnet router, then 4via6 calculator ([OBSERVE] via `debug via`), then app connectors (read-only).
12. **Sharing services** (escalating exposure): Taildrop, then Serve (tailnet-only, but the HTTPS-cert prerequisite publishes names to CT logs), then Funnel (public, beta) with explicit warnings.
13. **Hardening and advanced** (knowledge only, or with strong warnings): Tailscale SSH (`set --ssh` hangs existing sessions), device approval, Tailnet Lock (risk of an unrecoverable tailnet), peer relays (GA Feb 2026, needs grant plus open UDP port), custom DERP (describe only).

Risk summary for quest design:
| Action | Type | Main risk | Undo |
|---|---|---|---|
| status / netcheck / ping / whois / dns status / ip / exit-node list / debug via | OBSERVE | none | n/a |
| `set --accept-dns=false` | LOCAL | tailnet names stop resolving | `--accept-dns=true` |
| `set --exit-node=X` | LOCAL | LAN loss; exit operator sees egress | `--exit-node=` |
| `file cp` (Taildrop) | LOCAL | none significant | delete file |
| `set --advertise-exit-node` / `--advertise-routes` | LOCAL + admin approval | widens what peers can reach | `=false` / `=""` |
| `set --ssh` | LOCAL + policy | hangs existing SSH on the Tailscale IP | `--ssh=false` |
| Enable HTTPS certs | POLICY / EXPOSES | names published permanently to CT logs | cannot be undone |
| `serve` | EXPOSES (tailnet) | service reachable by permitted peers | Ctrl-C / reset |
| `funnel` | EXPOSES (public) + nodeAttr | public internet exposure | Ctrl-C / reset |
| Grants edit | POLICY | lock-out or over-permit | restore saved policy |
| `--relay-server-port` + relay grant | LOCAL + POLICY | mis-scoped src reroutes traffic; open UDP port | `--relay-server-port=""` |
| `up --force-reauth` | LOCAL | drops connection; never run remotely | re-login |
| Tailnet Lock | POLICY | lost secrets mean an unrecoverable tailnet | disablement secret |

### Gaps
- I could not verify an authoritative episode list or order for the "Tailscale Explained" YouTube series, because most search hits were scraped mirror sites.
- I found no official Tailscale certification, "University", or interactive lab curriculum as of Dec 2026.
