# Home networking curriculum for a curious Linux home user (concepts, order, misconceptions, hands-on checks)

Scope: what a technically curious home user should learn about their own LAN, sequenced basics to advanced, with a way to observe or verify each concept on their real network using the data Roundtrip Netrun already collects (ip neigh, nmap ping sweep, OUI lookup, avahi-browse, RTT, TCP port scans, gateway, interface/IP/CIDR, Docker/VPN interfaces, per-device bytes/s) or standard Linux tools. All exercises target the user's own network and devices only.

Source-quality note: web fetches of the NSA PDF (media.defense.gov) and BleepingComputer returned HTTP 403, so NSA points below come from NSA's own press page plus search snippets and secondary coverage, flagged as such. RFC and vendor-doc citations marked "(not fetched this session)" are stable primary documents cited from their known content. They were not re-read during this research pass, so the report writer should treat them as lower-confidence than fetched items.

---

## Which concepts matter for a home user, and in what order?

### Takeaway
A dependency-ordered path works best. Start with your own host's address and subnet, then the gateway, then how neighbours are found (ARP/MAC/OUI), how addresses are handed out (DHCP), and how names work (DNS, then mDNS/DNS-SD). After that come ports and services, latency, NAT and port forwarding with UPnP, firewalls, IPv6, Wi-Fi, and finally security hygiene that ties it all together. Every step can be checked against data the app already collects, so each concept can be tied to something the user can see in the app.

### Cited Findings

**Curriculum anchors (what the reputable syllabi cover)**
- CompTIA Network+ N10-009 (launched 20 June 2024) has five domains: Networking Concepts 23%, Network Implementations 20%, Network Operations 19%, Network Security 14%, Network Troubleshooting 24%. Objective 1.4 is "Explain common networking ports, protocols, services, and traffic types"; 1.1 is the OSI model. — [ONLC copy of N10-009 objectives PDF](https://onlc.com/comptia/n10-009-exam-objectives.pdf); [CompTIA blog: N10-008 vs N10-009](https://comptia.org/blog/comptia-network-n10-008-vs.-n10-009-what-s-the-difference); [CompTIA: the new N10-009 exam](https://comptia.org/en-us/blog/the-new-network-n10-009-exam-your-questions-answered/)
- Kurose & Ross's official Wireshark labs (9th-edition set, copyright 2005-2025) cover Getting Started, HTTP, DNS, TCP, UDP, IP, ICMP, NAT, DHCP, Ethernet & ARP, 802.11, TLS and 5G. The 8.1 labs were "significantly modernized and updated in 2021", and the 9.0 labs are substantially the same. This is a good reference for which protocols intro university courses treat as core. — [Kurose & Ross Wireshark Labs (UMass)](https://gaia.cs.umass.edu/kurose_ross/wireshark.php)
- Cisco NetAcad offers a standalone "Networking Basics" course ("discover how networks operate"). A third-party listing describes a Cisco Networking Basics specialization with a course titled "Home Networking Basics", with Packet Tracer used for simulation. I found no official module list. — [NetAcad llms.txt / catalog](https://www.netacad.com/llms.txt); [Class Central listing (third-party)](https://classcentral.com/course/networking-basics-18677)
- Julia Evans' "Networking! ACK!" zine teaches by walking through everything that happens when you download a picture from the internet: how packets are built, notation, and layers. Her other zines and comics cover ping, traceroute, dig, tcpdump and "every Linux networking tool I know". — [jvns.ca zine launch](https://jvns.ca/blog/networking-zine-launch/); [wizardzines networking](https://wizardzines.com/zines/networking/); [every Linux networking tool](https://wizardzines.com/comics/every-linux-networking-tool-i-know)

**Core protocol facts per concept (primary sources)**
- Private IPv4 ranges: 10.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16. — [RFC 1918](https://www.rfc-editor.org/rfc/rfc1918.html) (not fetched this session)
- 100.64.0.0/10 is "shared address space" for carrier-grade NAT. Tailscale also assigns tailnet IPv4 addresses from 100.64.0.0/10, so the same range can mean "ISP CGNAT" on a router's WAN port and "Tailscale peer" on the desktop. — [RFC 6598](https://www.rfc-editor.org/rfc/rfc6598.html); [Tailscale: 100.x addresses](https://tailscale.com/kb/1015/100.x-addresses) (both not fetched this session)
- 169.254.0.0/16 is IPv4 link-local (self-assigned when DHCP fails). — [RFC 3927](https://www.rfc-editor.org/rfc/rfc3927.html) (not fetched this session)
- ARP maps an IPv4 address to a MAC on the local link. — [RFC 826](https://www.rfc-editor.org/rfc/rfc826.html) (not fetched this session). Linux's neighbour table states (REACHABLE, STALE, DELAY, PROBE, INCOMPLETE, FAILED, PERMANENT) follow IPv6 Neighbor Unreachability Detection. — [RFC 4861](https://www.rfc-editor.org/rfc/rfc4861.html); [ip-neighbour(8)](https://man7.org/linux/man-pages/man8/ip-neighbour.8.html) (not fetched this session)
- DHCP hands out addresses as time-limited leases through a DISCOVER/OFFER/REQUEST/ACK exchange. — [RFC 2131](https://www.rfc-editor.org/rfc/rfc2131.html) (not fetched this session). The Kurose & Ross DHCP lab has used the Wireshark "bootp" filter because DHCP and BOOTP share UDP ports 67/68. — [Kurose & Ross labs](https://gaia.cs.umass.edu/kurose_ross/wireshark.php)
- mDNS resolves ".local" names by multicast on the local link (224.0.0.251 / ff02::fb, UDP 5353). DNS-SD advertises service types such as _http._tcp and _ipp._tcp, and `_services._dns-sd._udp.local` enumerates the types present. — [RFC 6762](https://www.rfc-editor.org/rfc/rfc6762.html); [RFC 6763](https://www.rfc-editor.org/rfc/rfc6763.html) (not fetched this session)
- IPv6 hosts self-configure global addresses from router advertisements (SLAAC). — [RFC 4862](https://www.rfc-editor.org/rfc/rfc4862.html). Temporary (privacy) addresses rotate. — [RFC 8981](https://www.rfc-editor.org/rfc/rfc8981.html) (not fetched this session)
- RFC 4864 (Local Network Protection for IPv6) recommends a default stateful firewall where "incoming traffic is limited to return traffic resulting from outgoing packets", with optional inbound "pinholes". It notes that privacy extensions "add a random time-limited factor to the host part of an IPv6 address", and that the /64 subnet size makes ping-sweeping far more costly than in IPv4. — [RFC 4864](https://www.rfc-editor.org/rfc/rfc4864.html)
- Nmap's six port states: open ("An application is actively accepting TCP connections, UDP datagrams or SCTP associations"), closed ("accessible ... but there is no application listening"), filtered ("packet filtering prevents its probes from reaching the port"), unfiltered, open|filtered, closed|filtered. — [Nmap: Port Scanning Basics](https://nmap.org/book/man-port-scanning-basics.html)
- On a local Ethernet LAN, Nmap uses ARP for host discovery by default, even if other ping types are requested, because "Hosts frequently block IP-based ping packets, but they generally cannot block ARP requests or responses." For root users on non-local targets, the default discovery is `-PE -PS443 -PA80 -PP`. — [Nmap: Host Discovery Techniques](https://nmap.org/book/host-discovery-techniques.html)
- Randomized MACs. Android sets the "locally administered bit to 1, and the unicast bit to 0" and randomizes the other 46 bits. This is on by default since Android 10, and is a persistent per-network-profile address that "remains the same until a factory reset". Non-persistent re-randomization (Android 12+, limited cases) triggers after 4 h disconnected with an expired DHCP lease, or once the address is more than 24 h old. — [Android: MAC randomization behavior](https://source.android.com/docs/core/connect/wifi-mac-randomization-behavior)
- Apple uses "a different MAC address for each Wi-Fi network" by default. iOS 18 / macOS 15+ offers Off / Fixed / Rotating: Fixed is the default on WPA2-or-better networks, Rotating (changes every two weeks) on weak or open networks. Apple warns a device "may appear as a new entry" in router device lists. — [Apple Support 102509](https://support.apple.com/en-us/102509)
- Wi-Fi power save: 802.11 PSM lets an idle station doze with its radio off. The AP buffers frames for it, which adds variable delay. Android's low-latency mode "explicitly" disables power save. Android's own validation test is pinging the gateway (uplink) and the phone (downlink) for 3 h at 1 s intervals with the mode on vs off, then comparing histograms (no ms figures given). — [Android: Wi-Fi low latency mode](https://source.android.com/docs/core/connect/wifi-low-latency); [Iowa State PSM paper](https://www.engineering.iastate.edu/~daji/papers/2015tvt.pdf)

**Recommended teaching order (with prerequisites) and the in-app/CLI observation for each**

| # | Concept | Prereqs | Observe / verify on own network |
|---|---|---|---|
| 1 | Your host: interface, IPv4 address, CIDR prefix | none | `ip -br addr`. App's host card shows IP/CIDR. Identify loopback, the LAN NIC (wlan/eth), docker0/br-*, tailscale0. |
| 2 | Private vs public addresses (RFC 1918, CGNAT 100.64/10, link-local 169.254) | 1 | Classify every address in `ip -br addr` and the device list. Compare the LAN IP with the public IP from a "what's my IP" site. If the router's WAN IP (from its admin page) is in 100.64/10, the ISP uses CGNAT. |
| 3 | Subnets / CIDR / netmask: who is "local" | 1-2 | From the host's /24 (or other prefix), compute the network address, broadcast address and usable host count. Check that every discovered device's IP falls in that range. `ip route` shows the connected-route line `192.168.x.0/24 dev ... proto kernel scope link`. |
| 4 | Default gateway / routing table | 3 | `ip route` (`default via ...`), `ip route get 1.1.1.1` vs `ip route get <LAN device>` (one says `via`, the other doesn't). The app marks the gateway. |
| 5 | MAC addresses, ARP, neighbour table, OUI | 3-4 | `ip neigh` states (REACHABLE/STALE/FAILED). Look up the OUI vendor. Check the second-lowest bit of the first octet (U/L bit). If set, the MAC is locally administered/randomized and the OUI lookup is meaningless. |
| 6 | DHCP: leases, renewals, reservations | 1-5 | `nmcli -f DHCP4 device show <ifname>` (lease time, server, DNS, router options). `journalctl -u NetworkManager \| grep -i dhcp`. Watch the IP of a phone that has randomization on vs a device with a router reservation. |
| 7 | DNS: resolvers, records, caching | 4, 6 | `resolvectl status` (which resolver, often the router or 127.0.0.53 stub). `dig example.com A/AAAA`, `dig +trace`, `dig @<gateway> example.com`. Compare a cached vs uncached query time. |
| 8 | mDNS / DNS-SD (.local, service types) | 7 | `avahi-browse -art` (service types, hostnames, ports, TXT records). `avahi-resolve -n <host>.local`. The app's mDNS data shows printers (_ipp), Chromecast (_googlecast), AirPlay (_airplay), SSH (_ssh), etc. |
| 9 | Ports, TCP vs UDP, services, listening/open/closed/filtered | 1, 4 | `ss -tulpn` on the desktop (listening sockets and bind address: 127.0.0.1 vs 0.0.0.0 vs ::). App/nmap scan of own devices, comparing open vs closed vs filtered. Note `-sV` version detection vs a port-number "service guess" (nmap-services table). |
| 10 | Latency / RTT and its drivers | 4-5 | Per-device RTT in the app. `ping -c 50 <gateway>`, then a wired vs Wi-Fi device, an idle phone vs the same phone streaming. `tracepath -n 1.1.1.1` shows the first hop is the router. |
| 11 | Traffic / bandwidth | 9 | App's per-device bytes/s, `ss -tnp state established`, `ip -s link`. Correlate a spike with an action (start a video on the TV). |
| 12 | NAT, port forwarding, UPnP, CGNAT | 2, 4, 9 | Many LAN devices share one public IP. Read the router's port-forward and UPnP mapping table in its admin UI. Discuss why CGNAT breaks inbound port forwarding and how Tailscale sidesteps it. |
| 13 | Firewalls: host vs router; Docker caveat | 9, 12 | `ss -tulpn` (what listens) vs `sudo nft list ruleset` / `ufw status` (what's allowed) vs an nmap scan from another own device (what's actually reachable). |
| 14 | IPv6 in the home | 3, 4, 13 | `ip -6 addr` (scope global, `temporary`, `mngtmpaddr`, fe80:: link-local), `ip -6 route` (default via fe80::... from RA), `ip -6 neigh`. Every device may have a globally routable address, so the router's IPv6 firewall is what stops inbound traffic, not NAT. |
| 15 | Wi-Fi: bands, signal, channel | 10 | `iw dev <wlan> link` (freq 2412-2484 = 2.4 GHz, 5xxx = 5 GHz, 5955+ = 6 GHz; signal dBm; tx bitrate). Correlate band and signal with RTT and jitter. |
| 16 | VPN / overlay (Tailscale) and container networks | 1-4, 12 | `ip -br addr` shows tailscale0 100.x and docker0 172.17.0.1/16. `ip route` / `ip rule` show policy routing. `tailscale status`, `tailscale ping <peer>` (direct vs DERP relay). |
| 17 | Home security hygiene (capstone) | all | Audit: router admin creds and firmware, WPS/UPnP/remote-management off, guest/IoT network, exposed services found in step 9, unknown devices found in step 5. |

### Inferences
- The order follows a dependency chain. CIDR is needed to understand "is this device local?", which is what makes the gateway meaningful. The gateway and subnet explain why ARP only works locally. DHCP explains where the IP, gateway and DNS server came from. NAT only makes sense once private vs public addressing is clear. IPv6 is best taught after NAT and firewalls, so the "NAT isn't the firewall" point lands.
- mDNS should follow unicast DNS. Without that, users don't see that `.local` names never touch the router's DNS resolver, and why they only work on the same link (and don't cross Tailscale by default).
- The app's data fits steps 1-11 well, and steps 12-14 partly (it sees VPN/Docker interfaces and listening ports, but not the router's NAT table). For router-side concepts (port forwarding, UPnP mappings, DHCP reservations, guest networks), quests should have the user read their router's admin UI and report back rather than detect anything automatically.
- Tailscale's use of 100.64/10 is a good "aha" link between CGNAT (step 12) and the tailnet (step 16).

### Gaps
- I could not retrieve an official Cisco NetAcad Networking Basics module list or the full N10-009 objectives text (only domain weights and objectives 1.1/1.4 were seen).
- I did not re-fetch RFC 1918/826/2131/6762/6763/4862/8981 or the Tailscale/ip-neighbour pages this session. Those facts come from stable primary documents but were not re-verified here.
- No authoritative source was found for typical home RTT values (for example "wired LAN < 1 ms, Wi-Fi a few ms"). Treat those as things to measure, not facts to teach.
- I found no authoritative source for Wi-Fi band trade-offs (2.4 GHz range vs 5/6 GHz throughput). This is widely known but not sourced here.

---

## What are the most common misconceptions for beginners on each concept?

### Takeaway
Beginners' wrong models mostly come from treating one observation as proof of something bigger: "no ping reply means the device is off", "an open port means a vulnerability", "NAT means I'm firewalled", "the MAC tells me the manufacturer", "the IP identifies the device". The authoritative sources directly contradict each of these, and each can be shown false on the user's own network.

### Cited Findings
- **"No ping reply means the device is off/absent."** Many hosts and firewalls block ICMP echo. On the local LAN, Nmap prefers ARP precisely because "Hosts frequently block IP-based ping packets, but they generally cannot block ARP requests or responses." — [Nmap host discovery](https://nmap.org/book/host-discovery-techniques.html). Julia Evans' ping comic also warns that some hosts never respond to ICMP. — [wizardzines: ping](https://wizardzines.com/comics/ping)
- **The reverse ("it's in ip neigh, so it's online now") is also wrong.** STALE entries persist after a device leaves, and only REACHABLE means recent confirmation. — [ip-neighbour(8)](https://man7.org/linux/man-pages/man8/ip-neighbour.8.html); [RFC 4861 §7.3](https://www.rfc-editor.org/rfc/rfc4861.html) (not fetched this session)
- **"An open port is a vulnerability."** Open only means "an application is actively accepting" connections. Nmap frames each open port as "an avenue for attack", that is, attack surface rather than proof of a flaw. Closed ports are reachable but have no listener. Filtered means a firewall dropped the probe. — [Nmap port scanning basics](https://nmap.org/book/man-port-scanning-basics.html)
- **"NAT is a firewall."** RFC 4864: "IPv4 NAT was not developed as a security mechanism"; "Despite marketing messages to the contrary, it is not a security mechanism, and hence it will offer some security holes." The same protection comes from a stateful firewall that only admits return traffic. — [RFC 4864](https://www.rfc-editor.org/rfc/rfc4864.html)
- **"With IPv6 every device is exposed because there's no NAT."** RFC 4864 recommends a default stateful firewall for IPv6 CPE. Exposure depends on the router's IPv6 firewall policy, not on whether NAT is present. — [RFC 4864](https://www.rfc-editor.org/rfc/rfc4864.html)
- **"UPnP is just convenience."** CISA: "threat actors can use UPnP to spread malware to devices in your network and control them remotely". CISA advises disabling it after adding devices. The NCSC camera guidance says UPnP and port forwarding are how many devices become remotely reachable, and advises turning them off. — [CISA Project Upskill module 5](https://www.cisa.gov/audiences/high-risk-communities/projectupskill/module5); [NCSC smart cameras PDF](https://www.ncsc.gov.uk/pdfs/guidance/smart-security-cameras-using-them-safely-in-your-home.pdf) (via search snippet); [Infosecurity Magazine on NCSC guidance](https://infosecurity-magazine.com/news/ncsc-guidance-tackle-smart-camera)
- **"The MAC/OUI tells me what the device is" and "a new MAC means a new device."** Phones use per-network randomized MACs with the locally administered bit set (Android 10+ default; Apple default). Apple's Rotating mode changes the address every two weeks, and Apple warns a device "may appear as a new entry" in router device lists. — [Android](https://source.android.com/docs/core/connect/wifi-mac-randomization-behavior); [Apple](https://support.apple.com/en-us/102509)
- **"A guest network fully isolates devices."** CISA: "Some routers allow devices on guest networks to access your default home network". Check the settings. — [CISA via search snippet](https://www.cisa.gov/audiences/high-risk-communities/projectupskill/module5)
- **"Wi-Fi latency is just distance."** On a LAN, propagation distance is negligible. Power-save dozing makes the AP buffer frames until the station wakes, which adds variable delay. Android's low-latency mode exists specifically to disable this. — [Android Wi-Fi low latency](https://source.android.com/docs/core/connect/wifi-low-latency); [Iowa State PSM paper](https://www.engineering.iastate.edu/~daji/papers/2015tvt.pdf)

### Inferences
Further beginner confusions, each with a disproof on the user's own data. These are drawn from the concepts above; they are not from a single sourced list.
- "My IP is my identity / a fixed property of the device." DHCP leases expire and change. Show the same MAC with different IPs over time, or the same IP reused by a different MAC.
- "192.168.1.5 is my public IP." Contrast with the public IP. Many devices share one public address through NAT.
- "The router is the internet / DNS is the internet." Show `resolvectl status` pointing at the router, which forwards upstream. `dig @1.1.1.1` vs `dig @<router>` both work, showing they are separate roles.
- ".local is a normal DNS domain." `.local` goes over multicast (RFC 6762) and never reaches the configured resolver. `dig example.local` against the router fails, while `avahi-resolve` succeeds.
- "Listening on a port means reachable from the internet." `ss -tulpn` binding 127.0.0.1 vs 0.0.0.0, the host firewall and router NAT all sit between listening and reachable. Docker-published ports are a notable trap. Docker's docs state that published container ports bypass ufw-style host firewall rules because Docker manages iptables/nftables directly ([Docker docs: packet filtering and firewalls](https://docs.docker.com/engine/network/packet-filtering-firewalls/), not fetched this session). That matters for the "exposed database" quest.
- "Traceroute shows the 'real' route; a * means packet loss." Hops may simply not send ICMP time-exceeded. This is analogous to the ping case.
- "Higher bandwidth means lower latency." The per-device bytes/s vs RTT graphs can show they are independent, or show latency rising under load (bufferbloat).
- "A 100.x address is on my LAN." Distinguish Tailscale's 100.64/10 overlay from the LAN /24.

### Gaps
- I found no published survey or study ranking beginner networking misconceptions by frequency. The list combines authoritative "X is not Y" statements with reasoned additions.
- The Docker/ufw bypass claim should be re-verified against the current Docker docs page before being taught.

---

## What concrete, safe exercises do reputable curricula use for these concepts?

### Takeaway
The reputable curricula share one pattern: run a standard tool, capture what it shows, explain each field, then change one variable and observe the difference. Kurose & Ross do this with Wireshark captures of DHCP/ARP/DNS/ICMP/NAT/802.11, Julia Evans with ping/traceroute/dig/tcpdump, and Android's own validation tests with ping histograms. All of it maps onto safe, own-network exercises. Government guidance (CISA, NSA, NCSC) supplies the security-audit checklist.

### Cited Findings
- Kurose & Ross labs pair each protocol with a capture-and-question exercise: DHCP (release/renew and inspect DORA), Ethernet & ARP (clear the ARP cache, then observe request/reply), DNS (nslookup/dig plus capture), ICMP (ping and traceroute captures), NAT (compare packets on both sides of a NAT), 802.11 (beacons, association). — [Kurose & Ross Wireshark Labs](https://gaia.cs.umass.edu/kurose_ross/wireshark.php); [CSU Ohio copy of DHCP lab v8.0](https://academic.csuohio.edu/zhao-wenbing/wp-content/uploads/sites/67/2023/05/Wireshark_DHCP_v8.0.pdf)
- Julia Evans' material teaches through tool use: ping (reachability and RTT, with the warning that silence ≠ down), traceroute (path), dig `+short` and `+trace` ("traces how a domain is resolved starting at the root nameservers"), and tcpdump. — [wizardzines ping](https://wizardzines.com/comics/ping); [dig command-line arguments](https://wizardzines.com/comics/dig-command-line-arguments); [tcpdump zine](https://jvns.ca/blog/2017/04/29/new-zine--let-s-learn-tcpdump/)
- Android's Wi-Fi low-latency validation is a ready-made controlled experiment: ping the gateway for 3 h at 1 s intervals with low-latency mode on vs off, graph a histogram, and confirm the average is lower when power save is disabled. — [Android Wi-Fi low latency](https://source.android.com/docs/core/connect/wifi-low-latency)
- CISA's home Wi-Fi checklist: change the router login username and password; keep firmware updated ("Routine updates will protect you against known vulnerabilities"); use "WPA3 Personal or WPA2 AES" (WEP, WPA and WPA2-TKIP are not safe); disable WPS ("increases the likelihood that a threat actor could gain unauthorized access"); disable UPnP after adding devices; disable remote management; enable a guest network with its own password; put smart-home devices that only need internet on the guest network. — [CISA Project Upskill module 5](https://www.cisa.gov/audiences/high-risk-communities/projectupskill/module5)
- NSA, "Best Practices for Securing Your Home Network" (22 Feb 2023, aimed at teleworkers): consider a personally owned router behind the ISP modem/router; segment into primary, guest and IoT Wi-Fi at minimum; keep routers patched ("Your router is the gateway into your home network"); use WPA3 or WPA2 (WPA2/3 mixed mode if some devices lack WPA3). The NSA PDF could not be fetched (403), so these come from NSA's press release page and secondary coverage. — [NSA press release](https://www.nsa.gov/Press-Room/Press-Releases-Statements/Press-Release-View/Article/3304674/nsa-releases-best-practices-for-securing-your-home-network/); [NSA PDF (403 on fetch)](https://media.defense.gov/2023/Feb/22/2003165170/-1/-1/0/CSI_BEST_PRACTICS_FOR_SECURING_YOUR_HOME_NETWORK.PDF); [Security Intelligence summary](https://securityintelligence.com/articles/nsa-releases-new-best-practices-for-securing-home-networks)
- UK NCSC "Smart devices: using them safely in your home" (v2.0, reviewed 23 Feb 2024): check a device's support end date before buying; "If the device comes with a default password, change it"; turn on automatic updates; switch off 'remote access' if unneeded; factory-reset before selling or giving away. UK law now bars manufacturers from shipping default passwords. — [NCSC smart devices](https://www.ncsc.gov.uk/guidance/smart-devices-in-the-home)
- New Zealand NCSC router guidance: change the router's default credentials, and apply the firmware updates manufacturers publish to patch vulnerabilities. — [NCSC NZ: Robust Routers](https://www.ncsc.govt.nz/insights-and-research/insights-reports/quarter-three-cyber-security-insights/spoof-and-spam-2/) (via search snippet)

**Safe own-network exercise bank (Linux commands; all non-destructive or self-reversing)**
- *Addressing/CIDR:* `ip -br addr`; `ipcalc <ip>/<prefix>` (if installed). Count usable hosts and check every discovered device is inside the range.
- *Routing:* `ip route`; `ip route get 8.8.8.8` vs `ip route get <LAN IP>` vs `ip route get <tailscale peer 100.x>` (shows which interface each destination leaves by). `tracepath -n 1.1.1.1` (first hop = gateway; ISP CGNAT hop in 100.64/10 visible if present).
- *ARP:* `ip neigh`; ping a LAN device and watch its entry go to REACHABLE, then STALE after inactivity. Optionally `sudo ip neigh flush dev <if>` and watch the table rebuild (self-healing, harmless). Kurose & Ross's ARP lab does the equivalent of this cache flush.
- *DHCP:* `nmcli -f DHCP4 device show <if>` to read lease time, server ID, router and DNS options. Optionally reconnect the interface (`nmcli con down/up`) and watch `journalctl -fu NetworkManager` for the DORA exchange. Warn that this briefly drops connectivity. Kurose & Ross's DHCP lab uses ipconfig /release /renew for the same thing.
- *DNS:* `resolvectl status`; `resolvectl query example.com`; `dig example.com`, then repeat (query time drops due to cache); `dig +trace example.com`; `dig -x <router IP> @<router>` (does the router give local hostnames?).
- *mDNS/DNS-SD:* `avahi-browse -art`; `avahi-resolve -n <name>.local`; `avahi-browse -t _services._dns-sd._udp` (DNS-SD meta-query).
- *Ports:* `ss -tulpn` on the desktop (what am I listening on, and on which address?). Then `nmap -p- <own desktop LAN IP>` from another own machine, or the app's scan, to compare "listening" with "reachable". `nmap -sV -p <port> <own device>` to compare a port-number guess with actual version detection.
- *Latency:* `ping -c 100 -i 0.2 <gateway>` (wired desktop) vs a Wi-Fi laptop vs an idle phone vs the same phone with its screen on and streaming. Compare min/avg/max/mdev. This mirrors the Android PSM test.
- *Traffic:* app bytes/s, `ss -tnp state established`, `ip -s link`. Predict which device spikes when a known action starts.
- *Security audit (read-only):* log in to the router admin UI and record firmware version and date, WPS, UPnP (and its current mapping table), remote management, port forwards, guest/IoT SSIDs and isolation, and the Wi-Fi security mode. Cross-check with any open ports the app found on IoT devices.

### Inferences
- Wireshark/tcpdump captures are the curricula's main tool, but the app doesn't expose packets. The closest substitute is "change one variable, watch the app's table update" (ARP state, RTT, bytes/s), with an optional advanced tcpdump side-quest (`sudo tcpdump -n -i <if> arp or port 67 or port 68 or port 5353`).
- Disruptive steps (DHCP renew, ARP flush) should be opt-in and labeled. Scans should be restricted to addresses inside the user's own CIDR and tailnet, matching the brief's "own devices only" rule.

### Gaps
- I found no official NetAcad home-network lab list, and no current N10-009 performance-based-question examples.
- I could not read the full NSA 2023 PDF. Whether it explicitly covers UPnP, remote administration, router reboots or IPv6 is unverified here. A third-party article attributes "turn off remote access" to it, but that was not confirmed in NSA text.
- No source gave home-specific numbers for typical PSM-induced ping spikes. Android documents the test method only.

---

## Which observations can be turned into "predict then check" questions using real data?

### Takeaway
The best quests ask the user to commit to a prediction from one kind of evidence (vendor, address, name, role) and then verify it with a different, independent observation the app already has (RTT, ARP state, mDNS records, open ports, traffic). That's where the learning happens. Each item below is checkable against live data, so it can't be completed automatically.

### Cited Findings
(Each quest relies on facts sourced above.)
- *Which device is the router?* Predict from IP pattern (.1 / .254) and vendor. Check against `ip route` default via, its MAC in `ip neigh`, the first hop of `tracepath`, and typical open ports (53/80/443). — gateway/route facts: [Nmap host discovery](https://nmap.org/book/host-discovery-techniques.html) for ARP; [RFC 1918](https://www.rfc-editor.org/rfc/rfc1918.html)
- *Which devices are phones?* Predict from MACs whose first octet has the locally administered bit set (second hex digit is 2, 6, A or E) and from an "unknown" OUI. Check with mDNS names, RTT jitter, and appearing or disappearing as people come home. — [Android](https://source.android.com/docs/core/connect/wifi-mac-randomization-behavior); [Apple](https://support.apple.com/en-us/102509)
- *Rank RTT: wired vs Wi-Fi vs sleeping phone.* Predict the order and the spread (mdev). Check with app RTT or `ping -c 50`. Then wake the phone and re-check. — [Android low-latency/PSM](https://source.android.com/docs/core/connect/wifi-low-latency)
- *Will this device answer ping?* Predict. Then check that ARP/nmap still finds a host that ignores ICMP. — [Nmap host discovery](https://nmap.org/book/host-discovery-techniques.html)
- *Open, closed or filtered?* Predict the state of port 22/80/443/631/8009 on a printer, TV or NAS from its mDNS service types. Check with a scan. — [Nmap port states](https://nmap.org/book/man-port-scanning-basics.html); [RFC 6763](https://www.rfc-editor.org/rfc/rfc6763.html)
- *Is this port reachable from the LAN?* Predict from `ss -tulpn` bind address (127.0.0.1 vs 0.0.0.0) and the firewall rules. Check with a scan from another own device. — [Nmap port states](https://nmap.org/book/man-port-scanning-basics.html)
- *Is my ISP using CGNAT?* Predict, then compare the router's WAN IP with the public IP and check whether it falls in 100.64/10. Follow-up question: why does Tailscale still work? — [RFC 6598](https://www.rfc-editor.org/rfc/rfc6598.html); [RFC 4864 on NAT](https://www.rfc-editor.org/rfc/rfc4864.html)
- *Is every device inside your subnet?* Given the CIDR, predict the first and last usable addresses and whether a given 172.17.x (Docker) or 100.x (Tailscale) address is "on the LAN". Check with `ip route get`. — [RFC 1918](https://www.rfc-editor.org/rfc/rfc1918.html)
- *Is the guest network really isolated?* With a laptop on the guest SSID, predict whether the main-LAN NAS will be visible. Check with avahi-browse and ping. — [CISA](https://www.cisa.gov/audiences/high-risk-communities/projectupskill/module5)
- *How many IPv6 addresses does your desktop have, and which are temporary?* Predict, then check `ip -6 addr` for global, temporary and fe80 addresses. — [RFC 4862](https://www.rfc-editor.org/rfc/rfc4862.html); [RFC 8981](https://www.rfc-editor.org/rfc/rfc8981.html)

### Inferences
More quest ideas built on the app's existing data:
- **Vendor guess vs mDNS truth:** guess a device's type from its OUI vendor (e.g. "Espressif", which is common in ESP32/ESP8266 smart plugs), then confirm with avahi-browse or open ports.
- **ARP state decay:** predict how long until a REACHABLE entry becomes STALE after you stop pinging it, then time it. Linux's base reachable time is about 30 s randomized (per `ip neigh`/sysctl `base_reachable_time_ms`; verify on the host).
- **Lease detective:** predict whether a phone's IP will be the same tomorrow. Check by comparing MAC/IP pairs across days, and explain the difference between a reservation and a randomized MAC.
- **Traffic attribution:** before starting a stream or backup, predict which device's bytes/s will spike and roughly to what order of magnitude. Check with the live graph and `ss`.
- **Service map:** given `_ipp._tcp`, `_googlecast._tcp`, `_airplay._tcp`, `_ssh._tcp` and `_smb._tcp` advertisements, predict which port each device has open. Check with a scan. This links DNS-SD to ports and services.
- **Docker exposure:** predict whether a container started with `-p 5432:5432` is reachable from another LAN device despite ufw. Check with nmap from an own laptop. This makes the "exposed database" lesson concrete; re-verify the Docker docs first.
- **Tailscale direct vs relayed:** predict whether `tailscale ping` to a peer goes direct or via DERP, and compare RTT with LAN RTT to the same peer.
- **Unknown device triage:** for any device the user can't name, use OUI, randomized bit, mDNS name, open ports and appearance times to identify it, and record the conclusion. This is the capstone security quest.

### Gaps
- The exact phone-detection reliability of the locally administered bit is not quantified. Some non-phone devices (VMs, Docker containers, some laptops, and Windows/Linux with randomization enabled) also use locally administered MACs. This should be framed as a probabilistic clue.
- The Linux ARP REACHABLE→STALE timing claim should be confirmed against `/proc/sys/net/ipv4/neigh/<if>/base_reachable_time_ms` on the target host. It was not sourced this session.
