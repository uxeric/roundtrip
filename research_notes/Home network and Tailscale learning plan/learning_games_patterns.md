# Learning games and platforms for networking and security: design patterns for hands-on teaching

Scope: how comparable products structure learning (units, progression, checks, hints, rewards, review), what learners and educators say, and which patterns transfer to "Roundtrip Netrun" (a live map of the user's own LAN and tailnet, with quests completed by real actions and shown understanding instead of automatic achievements). Research done December 2026. Roughly 20 searches and fetches. Several named products (Hacknet, Bitburner, Uplink, NITE Team 4, SANS Cyber Aces, Brilliant/Khan, Cisco Networking Essentials) were not researched in this pass and are listed under Gaps instead of being described from memory.

## Q1. How do the platforms and games structure learning and progression?

### Takeaway
The platforms share a three-level hierarchy: a path or track contains modules or rooms, and those contain small tasks, each with a checkable question. Hands-on tasks are marked as different from reading, and each module ends with a capstone ("skills assessment") that combines the earlier tasks in a realistic scenario. Games such as Zachtronics' teach through mechanics plus an in-world manual, not through tutorials. Julia Evans' tools teach through short, single-concept experiments and mysteries.

### Cited Findings
**TryHackMe (TH M)**
- A room is "a virtual classroom that teaches a security topic", split into numbered tasks. Each task ends with an "Answer the questions below" block. Answers are short text (a port, a username, a password, a flag file such as user.txt) or a flag in a stated format, e.g. `THM{...}` or `tryhackme{****}` — [TryHackMe search summary: Hello room, Adventure Time, Hackfinity Battle](https://tryhackme.com/room/hello); [Room creation help](https://help.tryhackme.com/en/articles/6633511-creating-your-first-room)
- Learning paths are role-based: Pre Security (beginners), Jr Penetration Tester (offensive), SOC Level 1 (defensive). They end in "verifiable" certificates. Points come from solved tasks, and badges, streaks, global leaderboards and team formats sit on top — [TryHackMe blog, "Gamified cyber security learning… 2026"](https://tryhackme.com/resources/blog/gamified-cyber-security-learning-why-it-works-and-what-to-try-in-2026)
- Advent of Cyber is a seasonal, one-task-per-day event: "tasks will vary in difficulty (although they will always be aimed at beginners)" — [Advent of Cyber 2023 room](https://tryhackme.com/r/room/adventofcyber2023)

**Hack The Box Academy**
- Modules are split into sections. "A section is the smallest building block… designed to be completed in one sitting." Sections are either theory or interactive, and a cube icon before a section's name marks it as interactive: "where you take the knowledge you've gathered from the reading material and actually apply it" — [HTB Help: Academy Modules & Paths](https://help.hackthebox.com/en/articles/5297528-academy-modules-paths); [Intro to Academy](https://academy.hackthebox.com/course/preview/intro-to-academy)
- A Skills Assessment usually ends a module. It "represents a real-world scenario of the topic the module covered, and tests your understanding of most/all of the skills shown within it". Completion requires solving all exercises, marking all sections complete, passing the assessment, then clicking Finish. There is "no time limit or grading", and the reward is cubes (the in-platform currency) — [Intro to Academy writeup](https://0xca1x.github.io/docs/sec/writeups/htb-academy/Intro-to-Academy/); [HTB Help](https://help.hackthebox.com/en/articles/12741910-academy-modules-paths-beta)

**OverTheWire Bandit**
- A strictly linear wargame of about 34 levels over SSH. The password for level N+1 is found inside level N, and "it is intended for you to complete the previous level before advancing." Early levels cover basic commands. Later ones cover TCP ports, compression, cron, bash scripts and git — [freeCodeCamp walkthrough](https://www.freecodecamp.org/news/improve-you-cybersecurity-command-line-skills-bandit-overthewire-game-walkthrough/); [Auburn EHC walkthrough](https://ehc.auburn.edu/overthewire-bandit-walkthrough)
- Universities use it as a graded assignment, e.g. Carleton CS338 in 2024 and 2025 — [Carleton CS338 assignment](https://cs.carleton.edu/faculty/jondich/courses/cs338_f25/assignments/03-bandit.html)
- Learners call the difficulty uneven: some levels go by quickly, and others need research across "a handful of different resources" — [dev.to write-up](https://dev.to/didymus/engaging-in-overthewire-s-wargames-1hgp)

**picoCTF**
- Problems get harder as the player progresses and have per-problem learning objectives. Capturing the flag gives "immediate feedback on whether students have mastered a concept." The organisers added more introductory and intermediate problems specifically "to improve learning outcomes and increase student engagement" — [CMU ECE, "How to teach cybersecurity without scaring students away" (2019)](https://www.ece.cmu.edu/news-and-events/story/2019/06/how-to-teach-cybersecurity-without-scaring-students-away.html); [picoCTF CISSE paper](https://www.picoctf.com/pdfs/FINAL_CISSE_paper.pdf)

**Cisco Packet Tracer / NetAcad activities**
- The instructor builds an "answer network" and assessment items in the Activity Wizard. The student sees a live "Completion" percentage while working. "Check Results" shows Correct/Incorrect per assessment item, and the activity is complete when every item has a green check. Separate "Completed" and "Incomplete" feedback messages exist — [Packet Tracer help: Running Activity Files](https://tutorials.ptnetacad.net/help/default/activityWizard_run.htm); [Activity Wizard](https://tutorials.ptnetacad.net/help/default/activityWizard.htm)

**Julia Evans: Mess With DNS and debugging puzzles**
- Mess With DNS groups experiments as "Weird" (deliberately break things, e.g. negative caching, Host-header mismatch: "an interesting experiment with no consequences"), "Useful" (set up a website or email), and "Tutorial" (basic record setup). Each experiment can end with a "behind the scenes" explanation — [jvns.ca, "Mess With DNS" (2021)](https://jvns.ca/blog/2021/12/15/mess-with-dns/)
- The debugging puzzles are short Twine choose-your-own-adventure mysteries, each about 5 minutes and each built around "a bug that I've actually run into in the past." She plans many short mysteries instead of one long one — [jvns.ca, "Notes on building debugging puzzles" (2021)](https://jvns.ca/blog/2021/04/16/notes-on-debugging-puzzles/)
- Her learning approach is "a series of tiny deep dives". She says it took her about 16 years from first setting DNS records to feeling she understood the system — [jvns.ca, "Learning DNS in 10 years" talk (2023)](https://jvns.ca/blog/2023/05/08/new-talk-learning-dns-in-10-years/); [HN thread, 488 points](https://news.ycombinator.com/item?id=35870654)

**Zachtronics (Exapunks, Shenzhen I/O, TIS-100)**
- Exapunks teaches through an in-world zine, *Trash World News*, which is both "instructional manual and lore book", shipped as a printable PDF. Shenzhen I/O and TIS-100 (written in the style of early-80s microcomputer manuals) follow the same pattern. The tutorial "throws you right in it, expecting you to learn by reading a manual" — [Wikipedia: Exapunks](https://en.wikipedia.org/wiki/Exapunks); [PC Gamer review](https://www.pcgamer.com/au/exapunks-review); [TV Tropes](https://tvtropes.org/pmwiki/pmwiki.php/VideoGame/EXAPUNKS)
- Zach Barth: "Use mechanics to tell players how things are — that's like my style of design." Exapunks deliberately skips the "connect to stuff" step (finding an entry point), because he found it uninteresting. Real hackers he pitched to at DEF CON disagreed. He calls the result "hyper-real" and "no one's idea of hacking" — [Game Developer, "How Exapunks dev Zachtronics finds the fun in hacking"](https://gamedeveloper.com/design/how-i-exapunks-i-dev-zachtronics-finds-the-fun-in-hacking)

**Kurose & Ross Wireshark labs**
- Each lab has students run applications on their own machine and capture their own traffic. Each lab also ships prebuilt traces "captured on one of the author's (Jim's) computer" (trace set updated 2021 for v9.0), so students can do the analysis even if their own capture fails or differs — [Kurose/Ross Wireshark Labs](https://gaia.cs.umass.edu/kurose_ross/wireshark.php); [Wireshark Intro v8.0 handout](https://academic.csuohio.edu/zhao-wenbing/wp-content/uploads/sites/67/2023/05/Wireshark_Intro_v8.0.pdf)

**Google Interland / Be Internet Awesome**
- A browser game for grades 3–6 with an accompanying educator curriculum. It needs no login or personal information, and it holds an ISTE Seal of Alignment (2019, 2021, and a June 2026 report). The seal certifies alignment with standards, not learning outcomes — [Be Internet Awesome educators](https://beinternetawesome.withgoogle.com/en_us/educators); [ISTE 2021 report](https://cdn.iste.org/www-root/Libraries/Documents%20%26%20Files/SOA/Google%20BIA_STUDENTS%20SoA%20report%20-%20May%202021final.pdf)

### Inferences
- The most common structure is a three-level hierarchy with one checkable atom per task. Moving from atoms to a scenario capstone (HTB skills assessment, a Packet Tracer graded activity) is how platforms tell recall apart from transfer. Netrun could map onto it as: region/arc → quest chain → single-action steps, with an "incident" capstone per arc on the user's real network.
- HTB's theory/interactive distinction (the cube marker) shows a cheap, useful signal: tell the learner up front whether a step means reading or acting on the network.
- Zachtronics and Julia Evans both treat the reference text as part of the game: a zine, a manual, a DNS dictionary. A retro-terminal game can carry this with an in-world "field manual" or "operator's notebook" without copying anyone's look.

### Gaps
- Not researched in this pass: Hacknet, Bitburner, Uplink, NITE Team 4, Shenzhen I/O level structure, SANS Cyber Aces, Brilliant, Khan Academy's internet unit, Cisco Networking Essentials course layout, Julia Evans' networking zine, and the "How DNS works" comic (howdns.works). Their structure should not be assumed from these notes.
- I could not confirm TryHackMe's current module layer inside paths, or its AttackBox/in-browser VM mechanics, from a primary source in this pass.

## Q2. Which products use the learner's real environment, and how do they keep it safe?

### Takeaway
Real-environment products give the learner a real but sandboxed slice: a disposable subdomain, a remote shell, or their own packet capture. They handle safety with isolation (a separate domain, separate hosts), randomly assigned identities, automatic expiry, and canned fallback data for when the live environment doesn't cooperate.

### Cited Findings
- Mess With DNS gives each visitor a real, randomly generated, never-reused subdomain of messwithdns.com, backed by a real authoritative DNS server. Every DNS query to that subdomain is streamed live to the browser over websockets, which shows "behind the scenes" traffic that is normally invisible — [jvns.ca, Mess With DNS](https://jvns.ca/blog/2021/12/15/mess-with-dns/)
- Its safety measures: the site is hosted on a different domain (messwithdns.net) from the one users edit (messwithdns.com), "so a bad record shouldn't take the site down". Login uses a secure cookie, not a GitHub account, to avoid friction. Names are random to prevent collisions and phishing-style vanity subdomains. "Records get deleted after a week… to discourage anyone from relying on this for anything real" — [jvns.ca](https://jvns.ca/blog/2021/12/15/mess-with-dns/); [messwithdns.net/about](https://messwithdns.net/about.html)
- The site is honest about real-world variance: results differ by resolver, because "people *don't* have a consistent experience of it" — [jvns.ca](https://jvns.ca/blog/2021/12/15/mess-with-dns/)
- Kurose/Ross Wireshark labs have students capture their own traffic, with author-supplied trace files as a fallback — [Kurose/Ross Wireshark Labs](https://gaia.cs.umass.edu/kurose_ross/wireshark.php)
- OverTheWire uses the learner's own SSH client and terminal against hosts the provider runs, so the skills are real but nothing on the learner's machine is at risk. Passwords rotate occasionally, so published write-ups go stale — [Medium Bandit walkthrough](https://medium.com/@lukmandenny/overthewire-wargames-bandit-walkthrough-0-34-3c6a52c5e436)
- TryHackMe uses machine learning to detect "points submitted without meaningful interaction with the target machine" and withholds those points. Badges, streaks and completion are left alone. In other words, it checks the answer against observed interaction with the environment — [TryHackMe Help: Anti-cheating explained](https://help.tryhackme.com/en/articles/15538210-anti-cheating-explained-securing-our-competitive-ranks)
- Julia Evans' puzzles copy real environments: she reproduces each bug in a VM or on her laptop and pastes real command output, because guessing at tcpdump output is harder and less faithful — [jvns.ca, debugging puzzles](https://jvns.ca/blog/2021/04/16/notes-on-debugging-puzzles/)
- She argues DNS is hard because state is hidden (resolver caches, which libc a program uses, upstream queries) and because "DNS can be scary to experiment with." Her remedy is to make the invisible visible, keeping all the information but presenting it clearly ("I want to see all the information! I just want it to be presented clearly") — [jvns.ca, "Why is DNS still hard to learn?" (2023)](https://jvns.ca/blog/2023/07/28/why-is-dns-still-hard-to-learn/)

### Inferences
- Netrun goes further than any of these: it uses the user's actual production network, not a sandbox. The safety patterns that transfer are: (a) quests that only observe by default, (b) any "break it" experiment done on a disposable target (a test ACL tag, a throwaway port on a test device, an ephemeral node), never on infrastructure the user depends on, (c) automatic revert or expiry for experimental changes, in the spirit of the one-week record deletion, (d) a canned fallback scenario (like the Kurose traces) when the user's network can't produce the needed condition, for example when no DERP-relayed path exists naturally.
- Mess With DNS's live query stream is the closest analogue to Netrun's live map. The lesson is that the reward is seeing your own action show up live ("I ran `tailscale ping` and watched the link switch from relayed to direct"), not a badge.
- Like Mess With DNS, Netrun should expect variance (different NAT types, ISPs and routers) and say so, instead of assuming one canonical outcome.

### Gaps
- I didn't verify Mess With DNS rate limits or other anti-abuse details beyond what is quoted. The launch post says nothing about rate limits.
- I found no product that teaches on the learner's own home LAN or VPN. This looks like an open niche, but that is an absence of evidence, not a confirmed fact.

## Q3. How do they check answers, give hints, and handle getting stuck?

### Takeaway
There are three ways to check: (1) a free-text flag or short answer, which is cheap but easy to share and guess; (2) comparing observed state against an answer model (Packet Tracer, TryHackMe's interaction checks), which is robust but brittle when the model is wrong; (3) an ungraded self-explanation followed by the expert reading (Julia Evans), which suits understanding but verifies nothing. Hints range from penalty-free "peek at your own risk" to point-costing. Research recommends offering hints actively and adaptively.

### Cited Findings
- TryHackMe hints can contain the answer directly ("peek at your own risk"). Some competitive events disable hints and ban write-ups until a set date — [TryHackMe Linux Modules room](https://tryhackme.com/room/linuxmodules); [Safezone room](https://tryhackme.com/room/safezone)
- picoCTF: "Each problem offers hints if players get stuck" — [CMU ECE 2019](https://www.ece.cmu.edu/news-and-events/story/2019/06/how-to-teach-cybersecurity-without-scaring-students-away.html)
- A USENIX ASE 2017 paper finds many beginners "do not know how to read questions and hints of security challenges" or how to interact with challenge services, while online CTFs are more accessible to beginners than other competition formats — [Burns et al., USENIX ASE 2017](https://www.usenix.org/system/files/conference/ase17/ase17_paper_burns.pdf)
- Vykopal, Švábenský & Chang (SIGCSE 2020) studied jeopardy CTFs used as homework in an intro course and name four design aspects: "scoring, scaffolding, plagiarism, and learning analytics." Per the slides, some students still didn't solve challenges in reasonable time even after viewing hints. All 7 students who gave feedback found hints useful to some degree. Identical flags submitted close together in time pointed to plagiarism. The authors recommend actively offering hints and supporting adaptive hints. Some games charge points for hints — [arXiv:2004.11556](https://arxiv.org/abs/2004.11556); [SIGCSE slides](https://is.muni.cz/publication/1570036/2020-SIGCSE-benefits-pitfalls-using-capture-the-flag-games-university-courses-presentation.pdf); [CTF-for-education search summary](https://is.muni.cz/publication/1570036/2020-SIGCSE-benefits-pitfalls-using-capture-the-flag-games-university-courses-paper.pdf)
- Packet Tracer checks observed state against an answer network, item by item, with a live completion percentage. Forum threads show the failure mode: students who did everything stuck at 75%, or a PC on DHCP marked wrong for its subnet mask, because the answer model was too narrow — [Cisco Community thread](https://community.cisco.com/t5/switching/2-1-2-packet-tracer-create-a-simple-network-says-incomplete/td-p/4578821); [Packet Tracer help](https://tutorials.ptnetacad.net/help/default/activityWizard_run.htm)
- Julia Evans' puzzles: the player picks a tool, sees real output, types their own interpretation into a free-text box, then sees the "correct" reading with the relevant parts of the output highlighted. "There's no cost except your time!" A sidebar "what you know" inventory collects clues, and testers liked it because it shows how debugging breaks into steps. Red herrings teach ruling causes out, which she calls "even harder than proving what the cause of the bug is." She rejected having the game interpret output for the player: "immediately interpreting the output of a command for someone is extremely unrealistic" — [jvns.ca, debugging puzzles](https://jvns.ca/blog/2021/04/16/notes-on-debugging-puzzles/)
- Weaknesses she reported: the most common complaint was "I wanted to try X but it wasn't an option". Some found it too linear. The free-text box confused people because "no matter what you type, the exact same thing happens" — [jvns.ca](https://jvns.ca/blog/2021/04/16/notes-on-debugging-puzzles/)
- Mess With DNS user testing (five people thinking aloud) found confusion in the sidebar, the terminology and the instructions. Fixes were rewriting a dense CNAME instruction as labelled fields and adding a short DNS dictionary — [jvns.ca, Mess With DNS](https://jvns.ca/blog/2021/12/15/mess-with-dns/)

### Inferences
- Netrun has an unusual advantage: it can check observed state on the user's real network (did a link go direct, did a port close, did a new device appear with the expected tag). That is stronger than a flag. The Packet Tracer forum complaints are a warning to accept any valid end state, not one prescribed configuration, and to show which condition failed.
- For understanding, pair the action check with a short prediction or explanation step: "Before you run it: will this path be direct or relayed?" Then show the observed result and the expert reading. This is Julia Evans' free-text-then-reveal pattern, minus its "nothing you type matters" confusion. Grade predictions softly or use multiple choice with explained distractors.
- Hints should be tiered (nudge → which tool → what to look for in the output → walkthrough), free or cheap, and offered proactively after inactivity or repeated failure, as the SIGCSE recommendations suggest. Since there is no leaderboard, point penalties for hints have little use.
- Flags work poorly for a single user on a personal network. Nobody is sharing answers, so the flag's anti-cheat value is irrelevant, and typing a string teaches less than observing state.

### Gaps
- I didn't get full-text quantitative results from the SIGCSE 2020 paper on hint use or time on task. Only the abstract and slides were available.
- I didn't verify HTB Academy's hint mechanics, or whether its skills assessment uses flags only.

## Q4. What do reviews, educators and communities say works or frustrates, especially about badges, streaks and points?

### Takeaway
Learners and educators value immediate feedback, short units, realism and safe failure. Competitive points and streaks bring recurring problems: platforms keep patching leaderboard fairness, broken streaks cause people to quit, and points can be earned without real interaction. These are the reasons to drop automatic achievements in favour of quests.

### Cited Findings
- TryHackMe has repeatedly changed its point economy for fairness. From September 2023, leaderboards count only users with more than 100 points. Walkthrough rooms older than a month award 25% of points toward the all-time board. The monthly board resets to 0 at month end — [TryHackMe blog: updates to points/leaderboard/ranks](https://tryhackme.com/resources/blog/updates-to-points-leaderboard-ranks); [TryHackMe Help: Points explained](https://help.tryhackme.com/en/articles/6563910-points-explained)
- TryHackMe defines a streak as consecutive days with a correctly answered question and sells or grants "streak freezes", a product feature that exists to soften streak anxiety — [TryHackMe Help: Streak freeze](https://help.tryhackme.com/en/articles/7843540-streak-freeze)
- TryHackMe built ML anti-cheat for points submitted "without meaningful interaction with the target machine", which shows that point-chasing leads to answer submission without learning — [TryHackMe Help: Anti-cheating](https://help.tryhackme.com/en/articles/15538210-anti-cheating-explained-securing-our-competitive-ranks)
- An unverified secondary site describes a TryHackMe "leaderboard crisis" from point exploits. I'm treating it as unreliable — [undercodetesting.com](https://undercodetesting.com/tryhackmes-leaderboard-crisis-when-gamification-undermines-cybersecurity-credibility-video/)
- TryHackMe's own marketing concedes "Not all gamification works equally well" and that good gamification shouldn't trivialise learning — [TryHackMe blog 2026](https://tryhackme.com/resources/blog/gamified-cyber-security-learning-why-it-works-and-what-to-try-in-2026)
- The Decision Lab, on "streak creep": breaking a streak can be demotivating, users who break streaks are more likely to stop using a platform entirely, and Reddit has "pages" of "Duolingo burnout" posts — [The Decision Lab, "Streak Creep"](https://thedecisionlab.com/fr-CA/insights/consumer-insights/streak-creep-the-perils-of-too-much-gamification)
- A qualitative case study of a language-learning app documents "gamification misuse", where learners optimise for game rewards at the expense of learning — [arXiv:2203.16175, "When Gamification Spoils Your Learning"](https://ar5iv.labs.arxiv.org/html/2203.16175)
- A personal essay on losing a 7-day hacking streak shows the emotional pull of streaks on security learners — [hacktoday substack](https://hacktoday.substack.com/p/how-i-lost-my-7-day-hacking-streak)
- On what works: picoCTF's education lead emphasises immediate mastery feedback from capturing a flag. The picoCTF team added easier introductory and intermediate problems after finding gaps in engagement and learning — [CMU ECE](https://www.ece.cmu.edu/news-and-events/story/2019/06/how-to-teach-cybersecurity-without-scaring-students-away.html); [picoCTF CISSE paper](https://www.picoctf.com/pdfs/FINAL_CISSE_paper.pdf)
- CTF content leans toward technical topics (cryptography, network security) and neglects human aspects (social engineering, awareness), based on 15,963 CTF write-ups — [Švábenský et al., Computers & Security (2021), arXiv:2101.01421](https://arxiv.org/abs/2101.01421)
- Julia Evans' testers praised learning to read real tcpdump output, so reading real tool output is itself valued — [jvns.ca](https://jvns.ca/blog/2021/04/16/notes-on-debugging-puzzles/)
- HN commenters on Julia Evans' DNS work praise its signal-to-noise and say a day with her material makes you "better than most colleagues" — [HN 2023](https://news.ycombinator.com/item?id=35870654); [HN 2024](https://news.ycombinator.com/item?id=41292784)
- Zachtronics' manual-first approach divides reviewers: PC Gamer frames "throws you right in… expecting you to learn by reading a manual" as a demand on the player — [PC Gamer](https://www.pcgamer.com/au/exapunks-review)

### Inferences
- Every leaderboard and streak problem above comes from comparison with others and from time pressure. A single-user home-network game has no comparison, so leaderboards and streaks would add only the downsides. Progress should be shown as what you now understand and have done on your network: the map lighting up, a growing field notebook. Calendar consistency should not be the measure.
- "Earned without meaningful interaction" is the failure Netrun can design out completely: a quest step completes only when the network state changes or the user correctly predicts or explains it.
- Patronising tone was not well evidenced in my sources. The nearest signals are Julia Evans' "too linear / I wanted to try X" complaints and PC Gamer's opposite worry that Zachtronics gives too little guidance. The pattern to aim for is optional depth: a lean default with expandable detail.

### Gaps
- I didn't retrieve direct Reddit threads (r/tryhackme, r/netsec, r/homelab, r/networking) with learner sentiment. Search returned platform pages instead. Treat the community-sentiment evidence here as thin.
- I found no independent evaluation of Interland's learning outcomes, only Google/ISTE material.

## Q5. Does Tailscale or any VPN vendor offer interactive learning?

### Takeaway
I found no interactive or hands-on Tailscale learning product. Tailscale's learning library is articles only. Its well-known "How NAT traversal works" is a long-form explainer blog post. Structured Tailscale courses exist from third parties.

### Cited Findings
- Tailscale's /learn library is "articles only", with no videos, interactive exercises, labs or structured paths on the page. Topics as of Dec 2026 include business and site-to-site VPNs, zero trust, AI/MCP connection guides and vendor comparisons. NAT and WireGuard did not appear in the listed articles — [tailscale.com/learn](https://tailscale.com/learn)
- "How NAT traversal works" (Aug 2020) is a long-form explainer of generic NAT traversal techniques with Tailscale as the running example. It was republished in parts by APNIC — [Tailscale blog](https://tailscale.com/blog/how-nat-traversal-works/); [APNIC repost](https://blog.apnic.net/2022/04/12/how-nat-traversal-works-figuring-out-firewalls/)
- A 2025 Tailscale series, "NAT traversal, and how we're improving it", reports internal direct-connection success rates "well north of 90% in typical conditions" — [Tailscale blog pt 1](https://tailscale.com/blog/nat-traversal-improvements-pt-1); [pt 2](https://tailscale.com/blog/nat-traversal-improvements-pt-2-cloud-environments)
- Official docs explain device connectivity, direct vs DERP-relayed — [Tailscale docs: device connectivity](https://tailscale.com/docs/reference/device-connectivity.md)
- A third-party course (Flavio Copes, "Tailscale foundations") has a lesson "Understand direct connections and DERP". It is the closest structured tutorial found, but it is not from Tailscale — [flaviocopes.com](https://flaviocopes.com/courses/tailscale/understand-direct-connections-and-derp/)

### Inferences
- Tailscale's explanations of direct vs relayed paths, NAT types and DERP are good static reference material, but nothing lets a learner watch their own tailnet do these things while they learn. That is the gap Netrun fills. Its quests could link to these primary docs as "further reading", the way Mess With DNS links its dictionary.
- The ">90% direct" figure helps quest design: most users' tailnets will naturally show direct links. A "find a relayed path" quest may need a deliberately constructed condition, or a canned fallback scenario.

### Gaps
- I didn't confirm whether the NAT traversal blog post has interactive (not static) diagrams. I believe it uses static illustrations, but I did not verify that.
- I didn't survey other VPN vendors (WireGuard project, NordVPN, Cloudflare WARP/Zero Trust, ZeroTier, Netbird) for interactive learning.

## Q6. Transferable design patterns and anti-patterns (synthesis from Q1–Q5)

### Takeaway
The best-supported patterns are: short single-concept steps with an immediate, observable check; a realistic capstone per arc; making hidden state visible live; safe, revertible experiments; tiered penalty-free hints; and reference material as part of the game. The anti-patterns are leaderboards and streaks, answer models that are too narrow, passive "the game reads the output for you" flows, and asking for free text that is then ignored.

### Cited Findings
Patterns (each with its evidence):
1. **Path → module/room → task with one checkable question** — TryHackMe rooms/tasks; HTB sections "completed in one sitting" — [HTB Help](https://help.hackthebox.com/en/articles/5297528-academy-modules-paths); [TryHackMe Hello](https://tryhackme.com/room/hello)
2. **Mark read steps vs do steps** (HTB's cube marks interactive sections) — [HTB Intro to Academy](https://academy.hackthebox.com/course/preview/intro-to-academy)
3. **Scenario capstone that combines the module's skills** (HTB Skills Assessment) — [writeup](https://0xca1x.github.io/docs/sec/writeups/htb-academy/Intro-to-Academy/)
4. **The next key is found inside the current level** (Bandit's password chain): progress comes from doing the skill, not from a separate quiz — [freeCodeCamp](https://www.freecodecamp.org/news/improve-you-cybersecurity-command-line-skills-bandit-overthewire-game-walkthrough/)
5. **Live view of normally invisible traffic caused by your own action** (Mess With DNS websocket query stream) — [jvns.ca](https://jvns.ca/blog/2021/12/15/mess-with-dns/)
6. **Experiment categories: Tutorial / Useful / Weird (break it on purpose with no consequences)** — [jvns.ca](https://jvns.ca/blog/2021/12/15/mess-with-dns/)
7. **Isolation + expiry for real-environment experiments** (separate domain, one-week deletion, random names) — [messwithdns.net/about](https://messwithdns.net/about.html)
8. **Canned fallback data when the live environment can't produce the condition** (Kurose traces) — [Kurose/Ross](https://gaia.cs.umass.edu/kurose_ross/wireshark.php)
9. **Learner interprets real tool output, then sees the expert reading with highlights; wrong guesses cost nothing; clue inventory** — [jvns.ca puzzles](https://jvns.ca/blog/2021/04/16/notes-on-debugging-puzzles/)
10. **Red herrings to teach ruling causes out** — [jvns.ca puzzles](https://jvns.ca/blog/2021/04/16/notes-on-debugging-puzzles/)
11. **Observed-state checking with per-item feedback and a live completion meter** (Packet Tracer) — [PT help](https://tutorials.ptnetacad.net/help/default/activityWizard_run.htm)
12. **Active, adaptive hints** — [Vykopal et al. 2020](https://arxiv.org/abs/2004.11556)
13. **In-world manual or zine as the reference** (Zachtronics), and a **glossary** (Mess With DNS dictionary) — [Wikipedia Exapunks](https://en.wikipedia.org/wiki/Exapunks); [jvns.ca](https://jvns.ca/blog/2021/12/15/mess-with-dns/)
14. **Mechanics carry the meaning** ("Use mechanics to tell players how things are") — [Game Developer](https://gamedeveloper.com/design/how-i-exapunks-i-dev-zachtronics-finds-the-fun-in-hacking)
15. **Present all the information, clearly; never hide raw output** — [jvns.ca, DNS hard to learn](https://jvns.ca/blog/2023/07/28/why-is-dns-still-hard-to-learn/)
16. **Call out gotchas explicitly** (caching, TTLs) — [jvns.ca](https://jvns.ca/blog/2023/07/28/why-is-dns-still-hard-to-learn/)
17. **Playtest with think-aloud users; replace dense instructions with labelled fields** — [jvns.ca](https://jvns.ca/blog/2021/12/15/mess-with-dns/)
18. **More on-ramp content at intro and intermediate levels** (picoCTF's change) — [picoCTF CISSE](https://www.picoctf.com/pdfs/FINAL_CISSE_paper.pdf)

Anti-patterns:
- **Leaderboards and point economies** that need constant fairness patches and anti-cheat — [TryHackMe points updates](https://tryhackme.com/resources/blog/updates-to-points-leaderboard-ranks); [anti-cheat](https://help.tryhackme.com/en/articles/15538210-anti-cheating-explained-securing-our-competitive-ranks)
- **Streaks**, which need "freeze" workarounds and lead to quitting when broken — [TryHackMe streak freeze](https://help.tryhackme.com/en/articles/7843540-streak-freeze); [Decision Lab](https://thedecisionlab.com/fr-CA/insights/consumer-insights/streak-creep-the-perils-of-too-much-gamification)
- **Rewards that can be earned without the target behaviour** ("gamification misuse") — [arXiv:2203.16175](https://ar5iv.labs.arxiv.org/html/2203.16175)
- **Over-narrow answer models** that mark valid solutions wrong (Packet Tracer 75%/DHCP threads) — [Cisco Community](https://community.cisco.com/t5/switching/2-1-2-packet-tracer-create-a-simple-network-says-incomplete/td-p/4578821)
- **The game interpreting output for the learner** — [jvns.ca puzzles](https://jvns.ca/blog/2021/04/16/notes-on-debugging-puzzles/)
- **Free-text input that is silently ignored**, which confuses learners — [jvns.ca puzzles](https://jvns.ca/blog/2021/04/16/notes-on-debugging-puzzles/)
- **Over-linearity / "I wanted to try X"** — [jvns.ca puzzles](https://jvns.ca/blog/2021/04/16/notes-on-debugging-puzzles/)
- **Hints that give the answer outright with no lighter tier** ("peek at your own risk") — [TryHackMe Linux Modules](https://tryhackme.com/room/linuxmodules)
- **Uneven difficulty spikes** in linear chains (Bandit) — [dev.to](https://dev.to/didymus/engaging-in-overthewire-s-wargames-1hgp)
- **Skipping the part practitioners find essential** (Exapunks skipped "connect to stuff", which real hackers disputed). For Netrun the equivalent would be skipping discovery or diagnosis — [Game Developer](https://gamedeveloper.com/design/how-i-exapunks-i-dev-zachtronics-finds-the-fun-in-hacking)

### Inferences
Suggested Netrun mapping (inference, not sourced fact):
- **Quest = observable action + prediction or explanation.** For example: "Predict whether phone → NAS goes direct or via DERP; run `tailscale ping`; the map confirms; answer one 'why' question with explained distractors." Completion requires both the observed state and the understanding check, which closes the "points without interaction" hole.
- **Arcs** (Home LAN, Addressing & DNS, Tailnet basics, NAT traversal & DERP, ACLs & exposure), each with HTB-style **incident capstones** run on the user's real network: "a device went relayed; find out why", using the clue inventory plus red herrings.
- **Safety tiers per quest:** Observe (read-only), Probe (scans and pings against your own devices only), Change (revertible, with an automatic rollback timer, on a designated test device or tag). Show the tier like HTB's cube marker.
- **Fallback scenarios** recorded from a synthetic network for conditions the user's network can't produce (symmetric NAT, a forced DERP relay, IPv6-only), clearly labelled "simulated" so the live map is never faked.
- **Rewards = the map gets more legible.** Newly understood layers unlock overlays (latency rings, NAT-type annotations, DERP region beacons) and fill in a field-notebook entry written in the player's own words. No points, leaderboards or streaks.
- **Review:** revisit a past quest when the network changes it (a device went relayed again, a new port opened) instead of on a calendar. This replaces spaced repetition with event-driven repetition grounded in the user's network. This is a design hypothesis with no direct evidence from my sources.
- **Visual identity:** draw on the general retro-terminal tradition (period-manual tone, monospaced output, phosphor colour) as Zachtronics drew on the 80s-manual and 90s-zine genres, without copying any one game's layout or assets.

### Gaps
- There is no empirical evidence here comparing quest/understanding-gated progression with achievement-gated progression for adult self-learners. The recommendations rest on case studies and practitioner write-ups, not controlled studies.
- The products not covered in Q1 might add patterns, for example Bitburner's scripting-API progression or Hacknet's real-command-syntax UI.
