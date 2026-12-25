import { Text } from 'react-native';
import ReactTestRenderer from 'react-test-renderer';

import App from '../../App';
import type {
  AppInfo,
  Connection,
  LookupEvent,
} from '../../src/native/netscan';

export type Renderer = ReactTestRenderer.ReactTestRenderer;

/** The fake native module from jest.setup.js. */
export const native = require('../../src/native/NativeNetScan').default as {
  __state: {
    running: boolean;
    permission: boolean;
    events: LookupEvent[];
    apps: Record<number, AppInfo>;
    privateDnsStrict: boolean;
    lastError: string | null;
    blockConfig: any;
    listDownloads: Record<string, { count?: number; error?: string }>;
    connections: Connection[];
    options: {
      mode: 'all' | 'dns';
      reverseDns: boolean;
      autoStart: boolean;
      alerts: boolean;
      notificationStats: boolean;
    };
    notificationsAllowed: boolean;
    blockPausedUntil: number;
    blockPausedBy: string | null;
    totals: import('../../src/native/netscan').Totals | null;
    watchList: { suffix: string; what: string; name: string }[] | null;
  };
  __reset: () => void;
  [method: string]: any;
};

export async function renderApp(): Promise<Renderer> {
  let renderer!: Renderer;
  await ReactTestRenderer.act(async () => {
    renderer = ReactTestRenderer.create(<App />);
  });
  return renderer;
}

function textOf(children: unknown): string {
  if (Array.isArray(children)) {
    return children.map(textOf).join('');
  }
  return typeof children === 'string' || typeof children === 'number'
    ? String(children)
    : '';
}

/** All text on screen, one entry per Text element. */
export function texts(renderer: Renderer): string[] {
  return renderer.root
    .findAllByType(Text)
    .map(node => textOf(node.props.children));
}

export function hasText(renderer: Renderer, text: string | RegExp): boolean {
  return texts(renderer).some(t =>
    typeof text === 'string' ? t === text : text.test(t),
  );
}

/** Presses the innermost pressable containing `text`. */
export async function pressText(renderer: Renderer, text: string) {
  const targets = renderer.root.findAll(
    node =>
      typeof node.props.onPress === 'function' &&
      node.findAllByType(Text).some(t => textOf(t.props.children) === text),
  );
  if (targets.length === 0) {
    throw new Error(`Nothing to press with text ${text}`);
  }
  const target = targets[targets.length - 1];
  await ReactTestRenderer.act(async () => target.props.onPress());
}

/** Opens the dashboard tile with this name (its label is "Name: count"). */
export async function openTile(renderer: Renderer, name: string) {
  const tile = renderer.root.findAll(
    node =>
      typeof node.props.onPress === 'function' &&
      typeof node.props.accessibilityLabel === 'string' &&
      node.props.accessibilityLabel.startsWith(`${name}: `),
  )[0];
  if (!tile) {
    throw new Error(`No dashboard tile ${name}`);
  }
  await ReactTestRenderer.act(async () => tile.props.onPress());
}

/** Whether something pressable has this accessibility label. */
export function hasLabel(renderer: Renderer, label: string): boolean {
  return renderer.root
    .findAll(
      node =>
        typeof node.props.onPress === 'function' &&
        node.props.accessibilityLabel === label,
    )
    .some(Boolean);
}

export async function pressLabel(renderer: Renderer, label: string) {
  const targets = renderer.root.findAll(
    node =>
      typeof node.props.onPress === 'function' &&
      node.props.accessibilityLabel === label,
  );
  if (targets.length === 0) {
    throw new Error(`Nothing to press labelled ${label}`);
  }
  await ReactTestRenderer.act(async () =>
    targets[targets.length - 1].props.onPress(),
  );
}

/** Lets the monitor poll (it reads the fake module every POLL_MS). */
export async function poll() {
  await ReactTestRenderer.act(async () => {
    jest.advanceTimersByTime(2000);
  });
  await ReactTestRenderer.act(async () => {});
}

let id = 1;
export function lookup(
  uid: number,
  domain: string,
  more: Partial<LookupEvent> = {},
): LookupEvent {
  return {
    id: id++,
    time: Date.now(),
    uid,
    domain,
    type: 'A',
    rcode: 0,
    addresses: ['93.184.216.34'],
    cnames: [],
    ...more,
  };
}

let seq = 1;
/** A finished connection (pass `end: null` for an open one). */
export function connection(
  uid: number,
  ip: string,
  more: Partial<Connection> = {},
): Connection {
  const n = seq++;
  return {
    id: n,
    seq: n,
    time: Date.now(),
    end: Date.now(),
    uid,
    protocol: 'tcp',
    ip,
    port: 443,
    bytesOut: 1000,
    bytesIn: 20_000,
    sni: null,
    lookup: null,
    ptr: null,
    blocked: null,
    error: null,
    ...more,
  };
}

/** A new version of `c` (as when its bytes change): a higher seq. */
export function changed(c: Connection, more: Partial<Connection>): Connection {
  return { ...c, ...more, seq: seq++ };
}

export function appInfo(
  uid: number,
  label: string,
  more: Partial<AppInfo> = {},
) {
  return {
    uid,
    label,
    packages: [`com.example.${label.toLowerCase().replace(/\W/g, '')}`],
    system: false,
    installer: 'com.android.vending',
    ...more,
  };
}

/** Types into the text field with this label. */
export async function typeInto(
  renderer: Renderer,
  label: string,
  text: string,
) {
  const { TextInput } = require('react-native');
  const field = renderer.root
    .findAllByType(TextInput)
    .find((node: any) => node.props.accessibilityLabel === label);
  if (!field) {
    throw new Error(`No field labelled ${label}`);
  }
  await ReactTestRenderer.act(async () => field.props.onChangeText(text));
}

/** Flips the switch with this accessibility label. */
export async function toggle(
  renderer: Renderer,
  label: string,
  value: boolean,
) {
  const { Switch } = require('react-native');
  const target = renderer.root
    .findAllByType(Switch)
    .find((node: any) => node.props.accessibilityLabel === label);
  if (!target) {
    throw new Error(`No switch labelled ${label}`);
  }
  await ReactTestRenderer.act(async () => target.props.onValueChange(value));
}

export function switchValue(renderer: Renderer, label: string): boolean {
  const { Switch } = require('react-native');
  return renderer.root
    .findAllByType(Switch)
    .find((node: any) => node.props.accessibilityLabel === label)!.props.value;
}
