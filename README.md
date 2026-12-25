# NetScan

An Android app that shows which servers each app on your phone contacts, and flags the ones that look suspicious: trackers, location-data brokers, stalkerware, servers malware favours, and patterns that malware leaves.

Built with React Native 0.88 (the layout follows `../react-native-demo`). It runs on Android only, because iOS does not let one app see another app's network activity.

## How it works

NetScan starts a **local VPN** using Android's `VpnService`, which needs no root. Nothing leaves the phone through it: the "VPN" is NetScan itself, on the phone, and traffic goes on to the internet from there as usual. It is never decrypted or sent anywhere else. It names a made-up address (`10.111.222.2`) as the phone's DNS server, so every app's lookups reach NetScan.

Every packet goes through the VPN. NetScan records each lookup, and each TCP and UDP connection: the app, the address and port, the bytes each way, and the server name. (An earlier "lookups only" mode was removed; a saved choice of it is ignored.)

In the app, lookups and connections are both just **requests** ("DNS request" and "IP request" only where the difference matters).

```
app ──lookup "api.example.com"──▶ NetScan ──▶ the network's real DNS server
                                      │   records: app (uid), name, answer, time
app ──TCP/UDP to 93.184.216.34:443──▶ NetScan ──own socket──▶ 93.184.216.34:443
                                      │   records: app, address, port, bytes,
                                      │   server name (TLS SNI / HTTP Host)
```

**How the capture works** (`Forwarder.kt`). NetScan is a small user-space TCP/IP endpoint written in Kotlin, with no native code. For each new TCP connection from an app it opens its own socket to the same address, outside the VPN. Toward the app it plays the server's side of TCP: it answers the handshake once its own socket connects, acknowledges what the app sends, sends what the server sends back, and resends anything the app hasn't acknowledged. UDP (QUIC, calls, games) is relayed datagram by datagram. One thread runs everything on Java NIO. On the emulator a 50 MB download runs at the same speed with or without the capture.

**Names for addresses**, best first:

1. **Sent by the app:** the TLS ClientHello's server name (SNI) or the HTTP `Host` header, read from the first bytes of the connection. It holds those bytes until the name is known, so a blocked name never reaches the server.
2. **Looked up:** the name the app looked up whose answer gave this address (`HostNames.kt`), known as the connection starts.
3. **Reverse DNS:** a background PTR lookup of the address (optimistic: the connection doesn't wait for it). It often names the host or the cloud provider (`text-lb.ulsfo.wikimedia.org`). You can turn it off; when on, the phone's DNS server sees which addresses are asked about.

- **Which app made the lookup:** Android 10+ answers `ConnectivityManager.getConnectionOwnerUid` for the VPN app. NetScan uses the uid to look up the app's name, package and installer.
- **The logs** (`EventLog.kt`, `ConnectionLog.kt`): the latest 20,000 lookups and 5,000 connections, kept in the app's private storage. They never leave the phone.
- **The analysis** (`src/analysis/`) runs in JavaScript on the phone:

| Rule                                                                     | Severity | What it means                                                                                             |
| ------------------------------------------------------------------------ | -------- | --------------------------------------------------------------------------------------------------------- |
| Stalkerware vendor                                                       | High     | mSpy, FlexiSPY, TheTruthSpy, …                                                                            |
| Location data broker                                                     | High     | Cuebiq, SafeGraph, Huq, …                                                                                 |
| IP logger, Tor gateway, `.onion` lookup                                  | High     |                                                                                                           |
| Tunnel to a private computer                                             | High     | ngrok, Cloudflare quick tunnels, …                                                                        |
| Many lookups of domains that don't exist                                 | High     | Malware trying generated server names until one works                                                     |
| Sideloaded app with medium findings                                      | High     | Not from an app store, and talks to suspicious servers                                                    |
| Dynamic DNS, paste/file drop, Telegram bot API (from a non-Telegram app) | Medium   | Common command-and-control and data-theft channels                                                        |
| Disguised tracker                                                        | Medium   | A first-party name that is an alias (CNAME) for a tracker                                                 |
| Random-looking or very long name                                         | Medium   | Generated domains; data hidden in DNS (tunnelling)                                                        |
| Tracker                                                                  | Low      | Ads, analytics, attribution. Skipped when the tracker belongs to the app's own company (Facebook → Meta). |
| Public-IP check, risky TLD                                               | Low      |                                                                                                           |
| Uploaded 50 MB+ (more than received)                                     | Medium   | Files or recordings sent away, unless it's a backup you started                                           |
| Contacted 10+ devices on your network                                    | Medium   | A scan of your local network                                                                              |
| Connects straight to an address on an unusual port                       | Medium   | No lookup, no server name: the address was built in. How malware reaches servers with no name to block.   |
| Connects straight to an address; unusual port; unencrypted HTTP          | Low      |                                                                                                           |
| Uses its own DNS server                                                  | Low      | Lookups sent to a server of the app's choosing (plain or port 853), around the phone's DNS                |

Connection rules are in [src/analysis/connections.ts](src/analysis/connections.ts). A name an app sent but never looked up (because its lookups were encrypted, say) is judged by the domain rules too.

Lists live in [src/analysis/lists.ts](src/analysis/lists.ts). Keep entries to domains whose purpose is well known: a wrong entry raises a false alarm. Tap a flagged domain and choose **Trust** to stop it counting.

### Alerts

When an app contacts a stalkerware vendor, a location data broker, an IP logger, a Tor gateway (or looks up a `.onion` name) or a tunnel service, NetScan shows a notification at once, even while the app is closed. It says whether the contact was blocked. Each app and server alerts at most once a day. Turn alerts off in Settings › Service. The watch list comes from the same lists as the flags (`src/alerts/watchList.ts`) and is checked natively (`Alerts.kt`) against every lookup and every server name sent.

### The dashboard

Six numbers, each opening what it counts: apps seen, requests (lookups and connections together, in the activity feed), data (the addresses), suspicious apps, flagged (domains and addresses, in the activity feed) and blocked (the Blocked requests list). The screens wait for the first numbers to load, so they don't flash zeros. NetScan keeps the details of the latest 20,000 lookups and 5,000 connections, but the dashboard's totals count everything since the history was last cleared (`AllTime.kt`, saved in `totals.json`).

The activity feed shows lookups and connections together, newest first, and can show only flagged or blocked ones. An app's lookups of a name and its connection to it within 10 seconds share one row.

### The service and its notification

Everything NetScan sees and blocks passes through its service, a VPN on the phone itself. While the service is active it records all the time, whether or not the app is open. **Blocking only happens while the service is active.** When it's off, traffic doesn't pass through NetScan, so nothing is blocked (the Blocking screen says so and offers **Start service**).

While it's active, a notification shows:

- whether blocking is on or paused, and how much was blocked;
- how many requests from how many apps, and the data sent and received, since the service started;
- buttons: **Pause 15 min** (or **Resume blocking**), **Show blocked**, and **Stop service**.

A pause from the notification also shows in the app. The numbers can be turned off in Settings › Service. On the lock screen the notification only says the service is active. If notifications are off for NetScan, the dashboard offers to turn them on.

### Blocking

Open **Blocking** on the dashboard. Blocked lookups get NetScan's own answer: "no such domain", or the address `0.0.0.0` if you choose. So the app never reaches the server. Your other traffic is still untouched.

- **Automatic blocking:** choose a preset (Off, Security, Privacy, Strict) or switch on single categories: stalkerware, location brokers, IP loggers, Tor, tunnels, dynamic DNS, paste sites, Telegram bots used by non-Telegram apps, unusually long names (a label of 50+ characters or a name of 140+, as DNS tunnelling uses; the same test as the flag, sparing busy CDNs), trackers and ads, public-IP checks, risky domain endings. As with flagging, a company's trackers are not blocked in its own apps. Security and up include long names; settings saved with a preset before it joined got it added once.
- **Unmask disguised trackers:** also block names that turn out to be aliases (CNAMEs) of blocked ones.
- **Blocklists:** subscribe to HaGeZi or StevenBlack lists, or add your own over https (hosts files, plain domain lists and `||domain^` lists). They're downloaded and checked on the phone, up to 500,000 domains each.
- **Your rules:** block or always allow a domain (exactly or with its subdomains), an address (`203.0.113.7`) or a network (`203.0.113.0/24`, `2001:db8::/32`), for all apps or for one. From an app's screen: block one domain or address for that app or everywhere, block all its trackers, or **cut off the app** (block every lookup and connection it makes).
- **Blocking connections:** a connection to a blocked address is refused at once (TCP gets a reset; UDP is dropped). A connection whose server name (SNI) is blocked is cut before anything reaches the server. A name only known from a lookup can _allow_ a connection but never block one, because many sites can share one address. The exception is QUIC (HTTP/3), whose server name is hidden: QUIC to an address the app looked up for a blocked name is refused, and the app retries over TCP, where the real name is checked. When your settings change, open connections that are now blocked are cut, so a new rule takes effect at once, even for apps that kept the address cached.
- **Which wins:** your rules for one app, then your rules for all apps, then trusted sites, then categories, then blocklists. Within a level, a more specific domain wins; on a tie, allowing wins.
- **Pause** for 5 minutes, 30 minutes or an hour, or switch blocking off. **Export and import** your settings as text.
- **Blocked requests** (on the dashboard, on the Blocking screen, and in the notification) lists every blocked lookup and connection, newest first, with why it was blocked, plus the servers blocked most. The same request from one app within a minute shows as one row with a count (×10). The activity feed also marks blocked requests and can show only those. Blocked lookups don't count as "domains that don't exist" when judging apps.

The settings live in JavaScript (`src/blocking/`, `src/state/BlockingContext.tsx`). They are compiled into rules and handed to the native blocker (`BlockStore.kt`, `BlockPolicy.kt`), which saves them so blocking keeps working while NetScan is closed. `decide.ts` mirrors `BlockPolicy.kt` so the app can show why something is blocked; both are tested against [shared/block-policy-cases.json](shared/block-policy-cases.json).

### What it can't see

- It sees which servers apps contact and how much they send, never what they send: encrypted traffic stays encrypted.
- **Pings** are carried (through Android's unprivileged ping sockets) and recorded, but Android can't say which app sent them, so they show as "Unknown app". Other ICMP isn't carried.
- QUIC (HTTP/3) encrypts its server name, so QUIC connections are named from lookups and reverse DNS only.
- A new block on a domain applies when an app next looks the name up, usually within a minute. Address and server-name blocks apply to the next connection.
- **Private DNS** (Settings › Network › Private DNS) set to a provider hostname sends lookups around NetScan. Set it to _Off_ or _Automatic_ while the service is active. The dashboard warns you when it detects this. The connections themselves are still seen.
- Android allows one VPN at a time, so turning on another VPN stops NetScan.
- On Android 9 and older, lookups can't be tied to apps (they show as "Unknown app").

## Code

```
App.tsx                         screens and navigation (a stack, like the demo's)
src/native/NativeNetScan.ts     TurboModule spec (codegen)
src/native/netscan.ts           typed wrapper over the native module
src/state/NetScanContext.tsx    polls the native log every 2 s, builds the report
src/analysis/                   domain lists, rules, connection rules, per-app report
src/blocking/                   block categories, presets, rule compiler, decider
src/screens/                    Dashboard, Apps, App detail, Addresses, Address,
                                Activity, Blocking, Rules, Settings, …
android/app/src/main/java/com/netscan/
  NetScanModule.kt              the React Native module: start/stop, logs, app info
  vpn/DnsVpnService.kt          the VPN: lookups, and hands other packets to the forwarder
  vpn/Forwarder.kt              user-space TCP/UDP forwarding (capture mode)
  vpn/PingRelay.kt              pings (ICMP echo) in capture mode
  vpn/IpPacket.kt               IPv4/IPv6, TCP/UDP parsing and building
  vpn/ServerName.kt             TLS SNI and HTTP Host
  vpn/Packets.kt, DnsMessage.kt DNS packets
  vpn/EventLog.kt               the lookup log
  vpn/ConnectionLog.kt          the connection log
  vpn/HostNames.kt              names for addresses: lookups, reverse DNS
  vpn/BlockPolicy.kt, Cidr.kt   block decisions (domain, address and network rules, lists)
  vpn/BlockStore.kt             saved block settings, blocklist downloads
  vpn/MonitorOptions.kt         capture mode, reverse DNS, alerts, auto-start
  vpn/Alerts.kt                 notifications for dangerous servers
  vpn/RestartReceiver.kt        starts the service again after a reboot or update
```

## Run it on your phone

Set up React Native for Android first ([guide](https://reactnative.dev/docs/set-up-your-environment)). On this Mac, Gradle needs:

```sh
export ANDROID_HOME=~/Library/Android/sdk
export JAVA_HOME="/Applications/Android Studio.app/Contents/jbr/Contents/Home"
```

1. On the phone, turn on **Developer options → USB debugging** and connect it by USB.
2. `npm install`
3. `npm start` in one terminal, then `npm run android` in another.
4. In NetScan, tap **Start service** and accept the VPN request. Android shows a key icon while it runs.
5. Use your phone as normal, then come back to **Apps to review**.

If the service was active, NetScan starts it again after the phone restarts or the app is updated (Settings › Service › Start again after a restart). For extra certainty, make NetScan the always-on VPN: Android Settings › Network › VPN › NetScan › Always-on VPN.

Or install a build from GitHub (below) without a computer attached.

## Tests

- `npm test`: JavaScript (rules, report, screens). `npm run test:coverage` fails below 80% coverage (set in `jest.config.js`).
- `cd android && ./gradlew testDebugUnitTest`: Kotlin unit tests of packet, DNS and SNI parsing, block decisions, and the forwarder. The forwarder tests play an app on the far side of the VPN: hand-built packets go in, and the forwarder carries them to real servers on localhost and back.
- CI (GitHub Actions) runs both, plus `tsc` and lint, on every push to main and on pull requests.

The VPN service itself can only be tested on a real device or emulator.

## Android builds

The **Android build** workflow (GitHub Actions) builds a release APK to install on a phone. It builds in three cases:

- **Main builds:** every push to `main` that passes CI publishes a public pre-release, `v1.0.<run>`, with the APK attached. Open it on your phone and tap the APK to install.
- **Version tags:** push a tag to build and publish a release. A tag with a suffix, such as `v1.1.0-beta.1`, makes a pre-release.

  ```sh
  git tag v1.0.0 && git push origin v1.0.0
  ```

- **Test builds:** **Run workflow** on the Actions tab builds without a release; the APK is attached to the run for 30 days.

Builds are signed with the debug key until a release key is set up. To set one up, create it outside this repo, back it up with its password, and add the repository secrets `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS` and `ANDROID_KEY_PASSWORD`. The demo's README walks through this step by step.

```sh
keytool -genkeypair -v -storetype PKCS12 -keystore netscan-release.keystore \
  -alias netscan -keyalg RSA -keysize 2048 -validity 10000
```
