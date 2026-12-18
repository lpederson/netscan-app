/**
 * Curated domain lists. A domain matches an entry when it is the entry or
 * one of its subdomains. Keep entries to ones with a well-known purpose:
 * a wrong entry raises a false alarm about someone's app.
 */

export type ListEntry = {
  /** Who runs it, shown to the user. */
  name: string;
  /**
   * Package-name prefixes of the company's own apps, for which talking to
   * this domain is expected (Facebook talking to Facebook).
   */
  owners?: string[];
};

const GOOGLE = ['com.google.', 'com.android.'];
const META = ['com.facebook.', 'com.instagram.', 'com.whatsapp'];

/** Advertising, analytics and install-attribution services. */
export const TRACKERS: Record<string, ListEntry> = {
  'doubleclick.net': { name: 'Google Ads (DoubleClick)', owners: GOOGLE },
  'googleadservices.com': { name: 'Google Ads', owners: GOOGLE },
  'googlesyndication.com': { name: 'Google AdSense', owners: GOOGLE },
  'adservice.google.com': { name: 'Google Ads', owners: GOOGLE },
  'google-analytics.com': { name: 'Google Analytics', owners: GOOGLE },
  'app-measurement.com': { name: 'Google Analytics for Firebase', owners: GOOGLE },
  'graph.facebook.com': { name: 'Meta (Facebook SDK)', owners: META },
  'an.facebook.com': { name: 'Meta Audience Network', owners: META },
  'connect.facebook.net': { name: 'Meta Pixel', owners: META },
  'analytics.tiktok.com': { name: 'TikTok analytics', owners: ['com.zhiliaoapp.', 'com.ss.android.'] },
  'business-api.tiktok.com': { name: 'TikTok for Business', owners: ['com.zhiliaoapp.', 'com.ss.android.'] },
  'pangle.io': { name: 'Pangle (ByteDance ads)' },
  'pangleglobal.com': { name: 'Pangle (ByteDance ads)' },
  'appsflyer.com': { name: 'AppsFlyer (install attribution)' },
  'appsflyersdk.com': { name: 'AppsFlyer (install attribution)' },
  'adjust.com': { name: 'Adjust (install attribution)' },
  'adjust.io': { name: 'Adjust (install attribution)' },
  'branch.io': { name: 'Branch (install attribution)' },
  'singular.net': { name: 'Singular (install attribution)' },
  'kochava.com': { name: 'Kochava (attribution; sued by the FTC over selling location data)' },
  'mixpanel.com': { name: 'Mixpanel analytics' },
  'amplitude.com': { name: 'Amplitude analytics' },
  'segment.io': { name: 'Segment analytics' },
  'segment.com': { name: 'Segment analytics' },
  'mparticle.com': { name: 'mParticle analytics' },
  'braze.com': { name: 'Braze marketing' },
  'appboy.com': { name: 'Braze marketing' },
  'clevertap-prod.com': { name: 'CleverTap marketing' },
  'wzrkt.com': { name: 'CleverTap marketing' },
  'leanplum.com': { name: 'Leanplum marketing' },
  'flurry.com': { name: 'Flurry analytics (Yahoo)' },
  'appmetrica.yandex.net': { name: 'Yandex AppMetrica', owners: ['ru.yandex.', 'com.yandex.'] },
  'appmetrica.yandex.com': { name: 'Yandex AppMetrica', owners: ['ru.yandex.', 'com.yandex.'] },
  'umeng.com': { name: 'Umeng analytics (Alibaba)' },
  'umengcloud.com': { name: 'Umeng analytics (Alibaba)' },
  'sensorsdata.cn': { name: 'Sensors Data analytics' },
  'tracking.miui.com': { name: 'Xiaomi tracking', owners: ['com.miui.', 'com.xiaomi.'] },
  'tracking.intl.miui.com': { name: 'Xiaomi tracking', owners: ['com.miui.', 'com.xiaomi.'] },
  'data.mistat.xiaomi.com': { name: 'Xiaomi analytics', owners: ['com.miui.', 'com.xiaomi.'] },
  'samsungads.com': { name: 'Samsung Ads', owners: ['com.samsung.', 'com.sec.'] },
  'applovin.com': { name: 'AppLovin ads' },
  'applvn.com': { name: 'AppLovin ads' },
  'unityads.unity3d.com': { name: 'Unity Ads' },
  'ironsrc.com': { name: 'ironSource ads' },
  'ironsrc.mobi': { name: 'ironSource ads' },
  'supersonicads.com': { name: 'ironSource ads' },
  'mintegral.com': { name: 'Mintegral ads' },
  'rayjump.com': { name: 'Mintegral ads' },
  'liftoff.io': { name: 'Liftoff ads' },
  'adcolony.com': { name: 'AdColony ads' },
  'chartboost.com': { name: 'Chartboost ads' },
  'vungle.com': { name: 'Vungle ads' },
  'inmobi.com': { name: 'InMobi ads' },
  'startappservice.com': { name: 'Start.io ads' },
  'tapjoy.com': { name: 'Tapjoy ads' },
  'mopub.com': { name: 'MoPub ads' },
  'smaato.net': { name: 'Smaato ads' },
  'pubmatic.com': { name: 'PubMatic ads' },
  'rubiconproject.com': { name: 'Magnite ads' },
  'adnxs.com': { name: 'Xandr ads (Microsoft)' },
  'adsrvr.org': { name: 'The Trade Desk ads' },
  'amazon-adsystem.com': { name: 'Amazon ads', owners: ['com.amazon.'] },
  'criteo.com': { name: 'Criteo ads' },
  'criteo.net': { name: 'Criteo ads' },
  'taboola.com': { name: 'Taboola ads' },
  'outbrain.com': { name: 'Outbrain ads' },
  'moatads.com': { name: 'Moat ad measurement (Oracle)' },
  'adsafeprotected.com': { name: 'Integral Ad Science' },
  'doubleverify.com': { name: 'DoubleVerify ad measurement' },
  'scorecardresearch.com': { name: 'Comscore' },
  'quantserve.com': { name: 'Quantcast' },
  'demdex.net': { name: 'Adobe Audience Manager' },
  'omtrdc.net': { name: 'Adobe Analytics' },
  'everesttech.net': { name: 'Adobe Advertising' },
  'bluekai.com': { name: 'Oracle BlueKai (data broker)' },
  'krxd.net': { name: 'Salesforce Krux (data broker)' },
  'rlcdn.com': { name: 'LiveRamp (data broker)' },
  'hotjar.com': { name: 'Hotjar session recording' },
  'clarity.ms': { name: 'Microsoft Clarity session recording' },
}; // prettier-ignore

/** Companies that collect and sell location data gathered by app SDKs. */
export const LOCATION_BROKERS: Record<string, ListEntry> = {
  'cuebiq.com': { name: 'Cuebiq' },
  'safegraph.com': { name: 'SafeGraph' },
  'huq.io': { name: 'Huq Industries' },
  'tutela.com': { name: 'Tutela' },
  'predic.io': { name: 'Predicio' },
  'outlogic.io': { name: 'Outlogic (formerly X-Mode)' },
  'gravyanalytics.com': { name: 'Gravy Analytics' },
  'unacast.com': { name: 'Unacast' },
  'mobilewalla.com': { name: 'Mobilewalla' },
  'revealmobile.com': { name: 'Reveal Mobile' },
  'inmarket.com': { name: 'InMarket' },
  'xad.com': { name: 'GroundTruth (xAd)' },
};

/** Sellers of apps that secretly monitor a phone for someone else. */
export const STALKERWARE: Record<string, ListEntry> = {
  'mspy.com': { name: 'mSpy' },
  'mspyonline.com': { name: 'mSpy' },
  'flexispy.com': { name: 'FlexiSPY' },
  'thetruthspy.com': { name: 'TheTruthSpy' },
  'cocospy.com': { name: 'Cocospy' },
  'spyic.com': { name: 'Spyic' },
  'spyzie.com': { name: 'Spyzie' },
  'minspy.com': { name: 'Minspy' },
  'hoverwatch.com': { name: 'Hoverwatch' },
  'xnspy.com': { name: 'XNSPY' },
  'mobile-tracker-free.com': { name: 'Mobile Tracker Free' },
  'copy9.com': { name: 'Copy9' },
};

/** Expose a server on someone's own computer to the internet. */
export const TUNNEL_SERVICES: Record<string, ListEntry> = {
  'ngrok.io': { name: 'ngrok' },
  'ngrok.app': { name: 'ngrok' },
  'ngrok-free.app': { name: 'ngrok' },
  'ngrok.dev': { name: 'ngrok' },
  'trycloudflare.com': { name: 'Cloudflare quick tunnel' },
  'loca.lt': { name: 'localtunnel' },
  'serveo.net': { name: 'Serveo' },
  'lhr.life': { name: 'localhost.run' },
  'pagekite.me': { name: 'PageKite' },
  'portmap.io': { name: 'Portmap.io' },
  'pinggy.link': { name: 'Pinggy' },
  'bore.pub': { name: 'bore' },
};

/** Free hostnames that point at a changing (often home) address. */
export const DYNAMIC_DNS: Record<string, ListEntry> = {
  'duckdns.org': { name: 'Duck DNS' },
  'ddns.net': { name: 'No-IP' },
  'hopto.org': { name: 'No-IP' },
  'zapto.org': { name: 'No-IP' },
  'sytes.net': { name: 'No-IP' },
  'servebeer.com': { name: 'No-IP' },
  'serveftp.com': { name: 'No-IP' },
  'servehttp.com': { name: 'No-IP' },
  'myftp.biz': { name: 'No-IP' },
  'myftp.org': { name: 'No-IP' },
  'redirectme.net': { name: 'No-IP' },
  'dyndns.org': { name: 'DynDNS' },
  'dynu.net': { name: 'Dynu' },
  'dynv6.net': { name: 'dynv6' },
  'freeddns.org': { name: 'Dynu' },
  'afraid.org': { name: 'FreeDNS' },
  'mooo.com': { name: 'FreeDNS' },
  'chickenkiller.com': { name: 'FreeDNS' },
  'linkpc.net': { name: 'Dynu' },
  'kozow.com': { name: 'Dynu' },
};

/** Anonymous paste and file-drop sites, used to stage or steal data. */
export const PASTE_AND_FILE_DROPS: Record<string, ListEntry> = {
  'pastebin.com': { name: 'Pastebin' },
  'paste.ee': { name: 'Paste.ee' },
  'hastebin.com': { name: 'Hastebin' },
  'rentry.co': { name: 'Rentry' },
  'termbin.com': { name: 'termbin' },
  'transfer.sh': { name: 'transfer.sh' },
  'file.io': { name: 'file.io' },
  'gofile.io': { name: 'Gofile' },
  'temp.sh': { name: 'temp.sh' },
  'catbox.moe': { name: 'Catbox' },
  '0x0.st': { name: '0x0.st' },
  'anonfiles.com': { name: 'AnonFiles' },
  'bashupload.com': { name: 'bashupload' },
};

/** Report the phone's public IP address and rough location. */
export const IP_LOOKUP: Record<string, ListEntry> = {
  'ipify.org': { name: 'ipify' },
  'ipinfo.io': { name: 'ipinfo.io' },
  'ip-api.com': { name: 'ip-api' },
  'ipapi.co': { name: 'ipapi' },
  'ipwho.is': { name: 'ipwho.is' },
  'icanhazip.com': { name: 'icanhazip' },
  'ifconfig.me': { name: 'ifconfig.me' },
  'ifconfig.co': { name: 'ifconfig.co' },
  'ipecho.net': { name: 'ipecho' },
  'checkip.amazonaws.com': { name: 'AWS checkip' },
  'checkip.dyndns.org': { name: 'DynDNS checkip' },
  'myexternalip.com': { name: 'myexternalip' },
  'wtfismyip.com': { name: 'wtfismyip' },
  'geoplugin.net': { name: 'geoPlugin' },
};

/** Links that record the address of whoever opens them. */
export const IP_LOGGERS: Record<string, ListEntry> = {
  'iplogger.org': { name: 'IPLogger' },
  'iplogger.com': { name: 'IPLogger' },
  'iplogger.ru': { name: 'IPLogger' },
  '2no.co': { name: 'IPLogger' },
  'yip.su': { name: 'IPLogger' },
  'grabify.link': { name: 'Grabify' },
};

/**
 * Package-name prefixes of Telegram and well-known Telegram clients, which
 * talk to Telegram's servers (including the bot API) by design.
 */
export const TELEGRAM_CLIENTS = [
  'org.telegram.',
  'org.thunderdog.challegram',
  'tw.nekomimi.nekogram',
  'nekox.messenger',
  'xyz.nextalone.nagram',
  'com.exteragram.',
  'org.forkgram.',
];

/** Websites that relay to Tor hidden services. */
export const TOR_GATEWAYS: Record<string, ListEntry> = {
  'tor2web.org': { name: 'Tor2web' },
  'tor2web.io': { name: 'Tor2web' },
  'onion.ws': { name: 'Tor2web gateway' },
  'onion.ly': { name: 'Tor2web gateway' },
  'onion.pet': { name: 'Tor2web gateway' },
  'onion.to': { name: 'Tor2web gateway' },
  'onion.city': { name: 'Tor2web gateway' },
  'onion.cab': { name: 'Tor2web gateway' },
};

/**
 * Top-level domains that are cheap or free to register and are
 * disproportionately used for abuse (and the confusable .zip and .mov).
 */
export const RISKY_TLDS = new Set([
  'zip', 'mov', 'tk', 'ml', 'ga', 'cf', 'gq', 'top', 'click', 'country',
  'kim', 'work', 'rest', 'su', 'icu', 'cyou', 'buzz', 'monster', 'cam',
  'quest', 'sbs', 'cfd', 'bond',
]); // prettier-ignore

/**
 * Infrastructure whose hostnames are long and random by design: not a sign
 * of hidden data or generated names.
 */
export const NOISY_INFRASTRUCTURE: Record<string, ListEntry> = {
  'amazonaws.com': { name: 'Amazon Web Services' },
  'cloudfront.net': { name: 'Amazon CloudFront' },
  'googlevideo.com': { name: 'Google video' },
  'googleusercontent.com': { name: 'Google' },
  'gvt1.com': { name: 'Google' },
  '1e100.net': { name: 'Google' },
  'akamaiedge.net': { name: 'Akamai' },
  'akamaihd.net': { name: 'Akamai' },
  'akamai.net': { name: 'Akamai' },
  'edgekey.net': { name: 'Akamai' },
  'fastly.net': { name: 'Fastly' },
  'azureedge.net': { name: 'Microsoft Azure' },
  'trafficmanager.net': { name: 'Microsoft Azure' },
  'cloudflare.net': { name: 'Cloudflare' },
  'fbcdn.net': { name: 'Meta CDN' },
  'cdninstagram.com': { name: 'Meta CDN' },
  'whatsapp.net': { name: 'WhatsApp' },
  arpa: { name: 'Reverse DNS' },
};
