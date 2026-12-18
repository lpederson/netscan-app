# NetScan

An Android app that shows which servers each app on your phone contacts, and flags the ones that look suspicious: trackers, location-data brokers, stalkerware, servers malware favours, and patterns that malware leaves.

Built with React Native 0.88 (the layout follows `../react-native-demo`). It runs on Android only, because iOS does not let one app see another app's network activity.

## How it works

NetScan starts a **local VPN** using Android's `VpnService`, which needs no root. The VPN carries **only DNS**. It names a made-up address (`10.111.222.2`) as the phone's DNS server and routes only that address into the tunnel. All other traffic goes out as normal: it is not slowed, decrypted or sent anywhere.

```
app ──lookup "api.example.com"──▶ NetScan tunnel ──▶ the network's real DNS server
                                      │
                       records: app (uid), name, answer, time
```

- **Which app made the lookup:** Android 10+ answers `ConnectivityManager.getConnectionOwnerUid` for the VPN app. NetScan uses the uid to look up the app's name, package and installer.
- **The log** (`EventLog.kt`): the latest 20,000 lookups, kept in the app's private storage. It never leaves the phone.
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

Lists live in [src/analysis/lists.ts](src/analysis/lists.ts). Keep entries to domains whose purpose is well known: a wrong entry raises a false alarm. Tap a flagged domain and choose **Trust** to stop it counting.

### What it can't see

- It sees which servers apps contact, not what they send.
- It misses apps that use their own encrypted DNS (some browsers, with "secure DNS") or connect straight to IP addresses.
- **Private DNS** (Settings › Network › Private DNS) set to a provider hostname sends lookups around NetScan. Set it to _Off_ or _Automatic_ while monitoring. The dashboard warns you when it detects this.
- Android allows one VPN at a time, so turning on another VPN stops NetScan.
- On Android 9 and older, lookups can't be tied to apps (they show as "Unknown app").

## Code

```
App.tsx                         screens and navigation (a stack, like the demo's)
src/native/NativeNetScan.ts     TurboModule spec (codegen)
src/native/netscan.ts           typed wrapper over the native module
src/state/NetScanContext.tsx    polls the native log every 2 s, builds the report
src/analysis/                   domain lists, rules, per-app report
src/screens/                    Welcome, Dashboard, Apps, App detail, Activity, Settings
android/app/src/main/java/com/netscan/
  NetScanModule.kt              the React Native module: start/stop, events, app info
  vpn/DnsVpnService.kt          the DNS-only VPN
  vpn/Packets.kt, DnsMessage.kt IPv4/UDP and DNS parsing
  vpn/EventLog.kt               the lookup log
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
4. In NetScan, tap **Start monitoring** and accept the VPN request. Android shows a key icon while it runs.
5. Use your phone as normal, then come back to **Apps to review**.

Or install a build from GitHub (below) without a computer attached.

## Tests

- `npm test`: JavaScript (rules, report, screens). `npm run test:coverage` fails below 80% coverage (set in `jest.config.js`).
- `cd android && ./gradlew testDebugUnitTest`: Kotlin unit tests of the packet and DNS parsing.
- CI (GitHub Actions) runs both, plus `tsc` and lint, on every push to main and on pull requests.

The VPN service itself can only be tested on a real device or emulator.

## Android builds

The **Android build** workflow (GitHub Actions) builds a release APK to install on a phone. It builds in three cases:

- **Staged releases:** every push to `main` that passes CI builds the APK and attaches it to a **draft** release, `v1.0.<run>`. Only people with push access can see drafts. Check it on your phone, then publish it under [Releases](../../releases) (Edit → Publish release). Publishing creates the tag, and the APK you tested stays as it is (no rebuild). Each new staged build replaces the previous draft.
- **Version tags:** push a tag to build and publish a release straight away. A tag with a suffix, such as `v1.1.0-beta.1`, makes a pre-release.

  ```sh
  git tag v1.0.0 && git push origin v1.0.0
  ```

- **Test builds:** **Run workflow** on the Actions tab builds without a release; the APK is attached to the run for 30 days.

Builds are signed with the debug key until a release key is set up. To set one up, create it outside this repo, back it up with its password, and add the repository secrets `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS` and `ANDROID_KEY_PASSWORD`. The demo's README walks through this step by step.

```sh
keytool -genkeypair -v -storetype PKCS12 -keystore netscan-release.keystore \
  -alias netscan -keyalg RSA -keysize 2048 -validity 10000
```

## Ideas for later

- Data usage per app (`NetworkStatsManager`), to spot apps uploading a lot in the background.
- A notification when an app gets its first high-severity flag.
- Blocking flagged domains (answer NXDOMAIN instead of forwarding).
- Seeing TLS server names (SNI) for apps that skip DNS. This needs full packet forwarding, a much bigger job.
