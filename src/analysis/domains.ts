/**
 * Domain name helpers. There is no full public-suffix list on the phone; the
 * common two-part suffixes below cover the cases that matter for grouping.
 */

const TWO_PART_SUFFIXES = new Set([
  'ac.uk', 'co.uk', 'gov.uk', 'org.uk', 'me.uk',
  'com.au', 'net.au', 'org.au', 'co.nz',
  'co.jp', 'ne.jp', 'or.jp', 'co.kr', 'co.in', 'co.id', 'co.il', 'co.th',
  'co.za', 'com.ar', 'com.br', 'com.cn', 'net.cn', 'org.cn', 'com.eg',
  'com.hk', 'com.mx', 'com.my', 'com.ng', 'com.ph', 'com.pk', 'com.sa',
  'com.sg', 'com.tr', 'com.tw', 'com.ua', 'com.vn',
]); // prettier-ignore

export function normalize(domain: string): string {
  return domain.trim().toLowerCase().replace(/\.$/, '');
}

/** "a.b.example.co.uk" → "example.co.uk". */
export function registrableDomain(domain: string): string {
  const labels = normalize(domain).split('.').filter(Boolean);
  if (labels.length <= 2) {
    return labels.join('.');
  }
  const lastTwo = labels.slice(-2).join('.');
  const take = TWO_PART_SUFFIXES.has(lastTwo) ? 3 : 2;
  return labels.slice(-take).join('.');
}

/** The registrable domain without its suffix: "example.co.uk" → "example". */
export function siteLabel(domain: string): string {
  return registrableDomain(domain).split('.')[0] ?? '';
}

export function topLevelDomain(domain: string): string {
  const labels = normalize(domain).split('.');
  return labels[labels.length - 1] ?? '';
}

/**
 * The entry of `table` for `domain` or the nearest parent that has one:
 * "x.ads.example.com" finds "ads.example.com" or "example.com".
 */
export function lookupSuffix<T>(
  domain: string,
  table: Readonly<Record<string, T>>,
): { suffix: string; value: T } | null {
  let name = normalize(domain);
  while (name) {
    if (Object.prototype.hasOwnProperty.call(table, name)) {
      return { suffix: name, value: table[name] };
    }
    const dot = name.indexOf('.');
    if (dot < 0) {
      break;
    }
    name = name.slice(dot + 1);
  }
  return null;
}

/** Bits of information per character. */
export function shannonEntropy(text: string): number {
  if (!text) {
    return 0;
  }
  const counts = new Map<string, number>();
  for (const ch of text) {
    counts.set(ch, (counts.get(ch) ?? 0) + 1);
  }
  let entropy = 0;
  for (const count of counts.values()) {
    const p = count / text.length;
    entropy -= p * Math.log2(p);
  }
  return entropy;
}

function longestConsonantRun(text: string): number {
  let longest = 0;
  let run = 0;
  for (const ch of text) {
    if (/[bcdfghjklmnpqrstvwxz]/.test(ch)) {
      run++;
      longest = Math.max(longest, run);
    } else {
      run = 0;
    }
  }
  return longest;
}

/**
 * Whether a site name looks machine-generated, as malware does to find its
 * server (a "domain generation algorithm"). Tuned to rarely flag real names
 * (abbreviations like "msftconnecttest" included) at the cost of missing
 * some generated ones: an app trying many generated names is caught anyway,
 * as most of them don't exist.
 */
export function looksGenerated(label: string): boolean {
  const text = label.toLowerCase().replace(/-/g, '');
  if (text.length < 10) {
    return false;
  }
  const letters = text.replace(/[^a-z]/g, '');
  const digitRatio = (text.length - letters.length) / text.length;
  // "y" counts as a vowel: "spotifycdn" is readable.
  const vowels = letters.replace(/[^aeiouy]/g, '').length;
  const vowelRatio = letters.length > 0 ? vowels / letters.length : 0;
  const entropy = shannonEntropy(text);
  const run = longestConsonantRun(text);

  // Letters with almost no vowels and long unpronounceable runs.
  if (vowelRatio < 0.15 && run >= 6) {
    return true;
  }
  // Letters and digits mixed through each other, with little repetition.
  if (digitRatio >= 0.25 && letters.length >= 4 && entropy >= 3.2) {
    return /[a-z]\d+[a-z]/.test(text);
  }
  // Long, varied and hard to pronounce.
  return text.length >= 12 && entropy >= 3.4 && vowelRatio < 0.22 && run >= 4;
}
