import {
  formatIp,
  isLocalAddress,
  networkContains,
  parseIp,
  parseNetwork,
} from '../../src/analysis/addresses';

it('reads IPv4 and IPv6 addresses', () => {
  expect(parseIp('93.184.216.34')).toEqual([93, 184, 216, 34]);
  expect(parseIp('256.1.1.1')).toBeNull();
  expect(parseIp('example.com')).toBeNull();
  expect(parseIp('::1')).toHaveLength(16);
  expect(formatIp(parseIp('2001:0db8:0000:0000:0000:0000:0000:0001')!)).toBe(
    '2001:db8::1',
  );
  expect(formatIp(parseIp('::ffff:1.2.3.4')!)).toBe('::ffff:102:304');
  expect(formatIp(parseIp('1:2:3:4:5:6:7:8')!)).toBe('1:2:3:4:5:6:7:8');
  expect(formatIp(parseIp('1:0:2:0:3:0:4:0')!)).toBe('1:0:2:0:3:0:4:0');
  for (const bad of [
    '1::2::3',
    '1:2:3',
    '12345::',
    'g::1',
    '1:2:3:4:5:6:7:8:9',
    '::1.2.3',
  ]) {
    expect(parseIp(bad)).toBeNull();
  }
});

it('reads networks and matches addresses in them', () => {
  const net = parseNetwork('10.1.2.3/8')!;
  expect(net.text).toBe('10.0.0.0/8');
  expect(networkContains(net, parseIp('10.200.0.1')!)).toBe(true);
  expect(networkContains(net, parseIp('11.0.0.1')!)).toBe(false);
  expect(networkContains(net, parseIp('::1')!)).toBe(false);
  expect(parseNetwork('1.2.3.4')!.text).toBe('1.2.3.4');
  expect(parseNetwork('2001:db8::5/32')!.text).toBe('2001:db8::/32');
  expect(parseNetwork('10.1.2.200/25')!.text).toBe('10.1.2.128/25');
  for (const bad of [
    '1.2.3.4/33',
    '1.2.3.4/',
    '1.2.3.4/x',
    '1.2.3.4/8/8',
    'a.b',
  ]) {
    expect(parseNetwork(bad)).toBeNull();
  }
});

it('tells local addresses from internet ones', () => {
  for (const ip of [
    '192.168.1.20',
    '10.0.0.1',
    '172.20.1.1',
    '127.0.0.1',
    'fe80::1',
    'fd00::1',
    '224.0.0.251',
  ]) {
    expect(isLocalAddress(ip)).toBe(true);
  }
  for (const ip of ['8.8.8.8', '172.32.0.1', '2606:4700::1111', 'nonsense']) {
    expect(isLocalAddress(ip)).toBe(false);
  }
});
