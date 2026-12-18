/* eslint-disable no-bitwise -- addresses are bytes and bit masks */
/**
 * IP addresses and networks: reading them, matching an address against a
 * network, and telling local addresses from internet ones.
 */

/** The bytes of an IPv4 (4) or IPv6 (16) address; null if `text` isn't one. */
export function parseIp(text: string): number[] | null {
  const t = text.trim().toLowerCase();
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(t);
  if (v4) {
    const parts = v4.slice(1).map(Number);
    return parts.every(p => p <= 255) ? parts : null;
  }
  if (!t.includes(':') || !/^[0-9a-f:.]+$/.test(t)) {
    return null;
  }
  const halves = t.split('::');
  if (halves.length > 2) {
    return null;
  }
  const groups = (part: string): number[] | null => {
    if (part === '') {
      return [];
    }
    const out: number[] = [];
    const pieces = part.split(':');
    for (let i = 0; i < pieces.length; i++) {
      const piece = pieces[i];
      if (i === pieces.length - 1 && piece.includes('.')) {
        const tail = parseIp(piece);
        if (!tail || tail.length !== 4) {
          return null;
        }
        out.push((tail[0] << 8) | tail[1], (tail[2] << 8) | tail[3]);
      } else if (/^[0-9a-f]{1,4}$/.test(piece)) {
        out.push(parseInt(piece, 16));
      } else {
        return null;
      }
    }
    return out;
  };
  const head = groups(halves[0]);
  const tail = halves.length === 2 ? groups(halves[1]) : [];
  if (!head || !tail) {
    return null;
  }
  const missing = 8 - head.length - tail.length;
  if (halves.length === 1 ? missing !== 0 : missing < 1) {
    return null;
  }
  const all = [
    ...head,
    ...Array(halves.length === 2 ? missing : 0).fill(0),
    ...tail,
  ];
  return all.flatMap(g => [g >> 8, g & 0xff]);
}

/** The shortest text of an address: "1.2.3.4", "2001:db8::1". */
export function formatIp(bytes: number[]): string {
  if (bytes.length === 4) {
    return bytes.join('.');
  }
  const groups: number[] = [];
  for (let i = 0; i < 16; i += 2) {
    groups.push((bytes[i] << 8) | bytes[i + 1]);
  }
  // The longest run of two or more zero groups becomes "::".
  let best = -1;
  let bestLength = 1;
  for (let i = 0; i < 8; i++) {
    let j = i;
    while (j < 8 && groups[j] === 0) {
      j++;
    }
    if (j - i > bestLength) {
      best = i;
      bestLength = j - i;
    }
  }
  const hex = groups.map(g => g.toString(16));
  if (best < 0) {
    return hex.join(':');
  }
  return `${hex.slice(0, best).join(':')}::${hex
    .slice(best + bestLength)
    .join(':')}`;
}

export type Network = { bytes: number[]; prefix: number; text: string };

/** "1.2.3.4" or "10.0.0.0/8" (host bits cleared in `text`); null otherwise. */
export function parseNetwork(input: string): Network | null {
  const [host, bits, extra] = input.trim().split('/');
  if (extra !== undefined) {
    return null;
  }
  const bytes = parseIp(host);
  if (!bytes) {
    return null;
  }
  const max = bytes.length * 8;
  const prefix = bits === undefined ? max : Number(bits);
  if (!Number.isInteger(prefix) || prefix < 0 || prefix > max || bits === '') {
    return null;
  }
  const masked = bytes.map((b, i) => {
    const keep = Math.max(0, Math.min(8, prefix - i * 8));
    return b & ((0xff << (8 - keep)) & 0xff);
  });
  const text = formatIp(masked) + (prefix === max ? '' : `/${prefix}`);
  return { bytes: masked, prefix, text };
}

export function networkContains(network: Network, address: number[]): boolean {
  if (address.length !== network.bytes.length) {
    return false;
  }
  for (let i = 0; i < address.length; i++) {
    const keep = Math.max(0, Math.min(8, network.prefix - i * 8));
    const mask = (0xff << (8 - keep)) & 0xff;
    if ((address[i] & mask) !== network.bytes[i]) {
      return false;
    }
  }
  return true;
}

const LOCAL_NETWORKS = [
  '10.0.0.0/8',
  '172.16.0.0/12',
  '192.168.0.0/16',
  '100.64.0.0/10', // carrier-grade NAT
  '127.0.0.0/8',
  '169.254.0.0/16',
  '224.0.0.0/4', // multicast
  '255.255.255.255',
  'fc00::/7',
  'fe80::/10',
  'ff00::/8',
  '::1',
].map(n => parseNetwork(n)!);

/** On the phone or its local network (or multicast): not on the internet. */
export function isLocalAddress(ip: string): boolean {
  const bytes = parseIp(ip);
  return !!bytes && LOCAL_NETWORKS.some(n => networkContains(n, bytes));
}
