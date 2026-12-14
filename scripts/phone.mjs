// Drives _garage on a phone over adb by what is on screen, not by coordinates (npm run phone -- <command>).
// It reads Android's accessibility tree (uiautomator), so it works on the release app as installed: no debug build,
// no WebView debugging. Every command that touches the screen first checks that _garage is in front, and stops if the
// owner is using another app.
//
//   screen                     list what is on screen (text, controls, ticked state, tap point)
//   tap <text|#id> [--nth N]   tap an element by its text or accessibility name (accents and case ignored), or HTML id
//   toggle <row text>          tap the unnamed switch or checkbox on the row that shows this text
//   fill <label|#id> <text>    replace the text of the field under this label (ASCII text only: adb cannot type accents)
//   type <text>                type into the focused field (ASCII only)
//   key <back|enter|tab|esc|del>
//   wait <text> [--gone] [--timeout S]   wait until the text appears (or disappears); default 10 s
//   scroll <down|up>
//   open                       bring _garage to the front (only from the home screen or _garage itself)
//   shot <file.png>            save a screenshot
//   airplane <on|off>          switch airplane mode (to test offline)
//
// Limits:
// - The WebView does not expose pressed or ticked state (aria-pressed), so `screen` cannot say whether a chip or a
//   checkbox is on. Tap once, then read what the screen says (a hint, a count) or take a `shot`.
// - After a tap that changes screen, `wait` for a text only the new screen has, not one the
//   old screen also shows, before you `fill` or `type`.
//
// Exit codes: 0 ok, 1 not found or timeout, 2 bad usage, 3 phone in use by another app or no phone.
import { spawnSync } from 'node:child_process';
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const PACKAGE = 'com.tmycode.tmy_garage';
const win = process.platform === 'win32';

function adbPath() {
  const sdk = process.env.ANDROID_HOME || (win ? join(process.env.LOCALAPPDATA ?? '', 'Android', 'Sdk') : join(process.env.HOME ?? '', 'Android', 'Sdk'));
  const exe = join(sdk, 'platform-tools', win ? 'adb.exe' : 'adb');
  return existsSync(exe) ? exe : 'adb';
}
const ADB = adbPath();

function adb(args, { binary = false } = {}) {
  const r = spawnSync(ADB, args, { encoding: binary ? 'buffer' : 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (r.error) fail(3, `adb not found (${r.error.message}). Set ANDROID_HOME.`);
  return r;
}
const shell = (...args) => adb(['shell', ...args]).stdout ?? '';
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function fail(code, message) {
  console.error(message);
  process.exit(code);
}

// --- Screen reading -------------------------------------------------------------------------------------------------

/** Lower case, no accents, straight apostrophes, single spaces: what the user types matches what the screen shows. */
const norm = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim().toLowerCase();

const decode = (s) => s.replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#10;/g, ' ').replace(/&amp;/g, '&');

function parse(xml) {
  const nodes = [];
  for (const m of xml.matchAll(/<node ([^>]*?)\/?>/g)) {
    const a = {};
    for (const [, k, v] of m[1].matchAll(/([\w-]+)="([^"]*)"/g)) a[k] = decode(v);
    const b = /\[(\d+),(\d+)\]\[(\d+),(\d+)\]/.exec(a.bounds ?? '');
    if (!b) continue;
    const [x1, y1, x2, y2] = b.slice(1).map(Number);
    if (x2 <= x1 || y2 <= y1) continue;
    nodes.push({
      text: a.text ?? '', desc: a['content-desc'] ?? '', id: a['resource-id'] ?? '', cls: (a.class ?? '').replace(/.*\./, ''),
      pkg: a.package ?? '', checked: a.checked === 'true', clickable: a.clickable === 'true', focused: a.focused === 'true',
      x1, y1, x2, y2, cx: Math.round((x1 + x2) / 2), cy: Math.round((y1 + y2) / 2),
    });
  }
  return nodes;
}

/** The accessibility tree of the screen. Retries: the dump fails while an animation runs, and the WebView fills in late. */
async function dump() {
  for (let attempt = 0; attempt < 6; attempt++) {
    const out = adb(['exec-out', 'uiautomator', 'dump', '/dev/tty']).stdout ?? '';
    const xml = out.slice(out.indexOf('<?xml'), out.lastIndexOf('</hierarchy>') + '</hierarchy>'.length);
    const nodes = xml.length > 20 ? parse(xml) : [];
    if (nodes.some((n) => n.text || n.desc)) return nodes;
    await sleep(500);
  }
  fail(1, 'Could not read the screen (accessibility dump empty). Is the phone unlocked?');
}

function label(n) {
  return n.text || n.desc;
}
const isControl = (n) => /ToggleButton|EditText|CheckBox|Switch|Spinner/.test(n.cls);

/** Find elements by text, accessibility name or #id; exact match first, then "contains". */
function find(nodes, query) {
  if (query.startsWith('#')) return nodes.filter((n) => n.id === query.slice(1) || n.id.endsWith(`:id/${query.slice(1)}`));
  const q = norm(query);
  const named = nodes.filter((n) => label(n));
  const exact = named.filter((n) => norm(n.text) === q || norm(n.desc) === q);
  if (exact.length) return exact;
  return named.filter((n) => norm(n.text).includes(q) || norm(n.desc).includes(q));
}

/** An unnamed control's meaning, from what sits next to it: the row's text for a checkbox, the label above for a field. */
function context(nodes, c) {
  if (c.cls === 'EditText') {
    const above = nodes.filter((n) => n.text && n.y2 <= c.y1 + 4 && c.y1 - n.y2 < 120 && n.x1 < c.x2 && n.x2 > c.x1);
    return above.sort((a, b) => b.y2 - a.y2)[0]?.text ?? '';
  }
  const row = nodes.filter((n) => n !== c && label(n) && !isControl(n) && n.y1 < c.y2 && n.y2 > c.y1 && n.x1 >= c.x2 - 4);
  const first = row.sort((a, b) => a.x1 - b.x1 || a.y1 - b.y1)[0];
  return first ? label(first) : '';
}

function printScreen(nodes) {
  const seen = new Set();
  for (const n of nodes) {
    let line;
    if (isControl(n)) {
      const kind = n.cls === 'EditText' ? 'field' : n.cls === 'ToggleButton' ? 'toggle' : n.cls.toLowerCase();
      const value = n.cls === 'EditText' && n.text ? ` = "${n.text}"` : '';
      line = `[${kind}${n.checked ? ' ✓' : ''}${n.focused ? ' focused' : ''}] ${label(n) && n.cls !== 'EditText' ? label(n) : `(${context(nodes, n) || 'no label'})`}${value}`;
    } else if (label(n)) {
      if (n.desc && n.text === '' && nodes.some((m) => m !== n && m.text && m.text === n.desc)) continue; // container repeating its child
      line = `${n.text || n.desc}${n.id && !n.id.includes(':id/') ? `  #${n.id}` : ''}`;
    } else continue;
    const key = `${line}@${n.cy}`;
    if (seen.has(key)) continue;
    seen.add(key);
    console.log(`${line}  @${n.cx},${n.cy}`);
  }
}

// --- Safety: never act while the owner uses the phone ---------------------------------------------------------------

function foreground() {
  const out = shell('dumpsys', 'window');
  const m = /mCurrentFocus=Window\{[^ ]+ [^ ]+ ([^/}\s]+)/.exec(out) ?? /mFocusedApp=.*? ([\w.]+)\//.exec(out);
  return m?.[1] ?? '';
}

function requireDevice() {
  const devices = (adb(['devices']).stdout ?? '').split('\n').slice(1).filter((l) => /\tdevice$/.test(l.trim()) || /\sdevice$/.test(l));
  if (devices.length === 0) fail(3, 'No phone over adb (plug it in and allow USB debugging).');
}

function requireApp() {
  const app = foreground();
  if (app !== PACKAGE) fail(3, `Stopped: the phone shows ${app || 'something else'}, not _garage. The owner may be using it.`);
}

// --- Actions --------------------------------------------------------------------------------------------------------

const tapAt = (x, y) => shell('input', 'tap', String(x), String(y));

function typeText(text) {
  if (/[^\x20-\x7e]/.test(text)) fail(2, 'adb can only type plain ASCII: write the text without accents.');
  // `input text` takes %s for a space and needs shell metacharacters escaped.
  const escaped = text.replace(/[\\'"`$&|;<>()*?!#~{}\[\]]/g, (c) => `\\${c}`).replace(/ /g, '%s');
  shell('input', 'text', escaped);
}

const KEYS = { back: 4, enter: 66, tab: 61, esc: 111, del: 67 };

function opt(args, name, fallback) {
  const i = args.indexOf(`--${name}`);
  if (i === -1) return fallback;
  const value = args[i + 1];
  args.splice(i, 2);
  return value;
}
function flag(args, name) {
  const i = args.indexOf(`--${name}`);
  if (i === -1) return false;
  args.splice(i, 1);
  return true;
}

async function main() {
  const [command, ...args] = process.argv.slice(2);
  if (!command) fail(2, 'Usage: npm run phone -- <screen|tap|toggle|fill|type|key|wait|scroll|open|shot|airplane> ...');
  requireDevice();

  switch (command) {
    case 'screen': {
      requireApp();
      printScreen(await dump());
      break;
    }
    case 'tap': {
      requireApp();
      const nth = Number(opt(args, 'nth', '0'));
      const query = args.join(' ');
      const hits = find(await dump(), query);
      if (hits.length <= nth) fail(1, `Not on screen: "${query}". Run "screen" to see what is.`);
      const n = hits[nth];
      tapAt(n.cx, n.cy);
      console.log(`tapped "${label(n) || n.id}"`);
      break;
    }
    case 'toggle': {
      requireApp();
      const query = args.join(' ');
      const nodes = await dump();
      const rows = find(nodes, query).filter((n) => !isControl(n));
      const toggle = rows
        .map((r) => nodes.find((c) => c.cls === 'ToggleButton' && c.y1 < r.y2 && c.y2 > r.y1 && c.x2 <= r.x1 + 4))
        .find(Boolean);
      if (!toggle) fail(1, `No checkbox on a row showing "${query}".`);
      tapAt(toggle.cx, toggle.cy);
      console.log(`toggled "${query}"`);
      break;
    }
    case 'fill': {
      requireApp();
      const [target, ...rest] = args;
      const text = rest.join(' ');
      const nodes = await dump();
      let field;
      if (target.startsWith('#')) field = find(nodes, target)[0];
      else {
        const lab = find(nodes, target).filter((n) => !isControl(n))[0];
        field = lab && nodes.filter((c) => c.cls === 'EditText' && c.y1 >= lab.y1 && c.y1 - lab.y2 < 160).sort((a, b) => a.y1 - b.y1)[0];
      }
      if (!field) fail(1, `No field under "${target}".`);
      tapAt(field.cx, field.cy);
      await sleep(300);
      shell('input', 'keyevent', 'KEYCODE_MOVE_END');
      for (let i = 0; i < field.text.length; i++) shell('input', 'keyevent', 'KEYCODE_DEL');
      if (text) typeText(text);
      console.log(`filled "${target}"`);
      break;
    }
    case 'type': {
      requireApp();
      typeText(args.join(' '));
      console.log('typed');
      break;
    }
    case 'key': {
      requireApp();
      const code = KEYS[args[0]];
      if (!code) fail(2, `Keys: ${Object.keys(KEYS).join(', ')}`);
      shell('input', 'keyevent', String(code));
      console.log(`key ${args[0]}`);
      break;
    }
    case 'wait': {
      const gone = flag(args, 'gone');
      const timeout = Number(opt(args, 'timeout', '10')) * 1000;
      const query = args.join(' ');
      const until = Date.now() + timeout;
      while (Date.now() < until) {
        requireApp();
        const present = find(await dump(), query).length > 0;
        if (present !== gone) {
          console.log(`${gone ? 'gone' : 'present'}: "${query}"`);
          return;
        }
        await sleep(700);
      }
      fail(1, `Timed out waiting for "${query}" to ${gone ? 'disappear' : 'appear'}.`);
      break;
    }
    case 'scroll': {
      requireApp();
      const down = args[0] !== 'up';
      shell('input', 'swipe', '540', down ? '1700' : '700', '540', down ? '700' : '1700', '300');
      console.log(`scrolled ${down ? 'down' : 'up'}`);
      break;
    }
    case 'open': {
      const app = foreground();
      if (app !== PACKAGE && !/launcher/i.test(app)) fail(3, `Stopped: the phone shows ${app || 'something else'}. Open _garage only from the home screen.`);
      shell('monkey', '-p', PACKAGE, '-c', 'android.intent.category.LAUNCHER', '1');
      console.log('opened _garage');
      break;
    }
    case 'shot': {
      if (!args[0]) fail(2, 'Usage: shot <file.png>');
      const png = adb(['exec-out', 'screencap', '-p'], { binary: true }).stdout;
      writeFileSync(args[0], png);
      console.log(`saved ${args[0]}`);
      break;
    }
    case 'airplane': {
      if (!['on', 'off'].includes(args[0])) fail(2, 'Usage: airplane <on|off>');
      shell('cmd', 'connectivity', 'airplane-mode', args[0] === 'on' ? 'enable' : 'disable');
      console.log(`airplane mode ${args[0]}`);
      break;
    }
    default:
      fail(2, `Unknown command "${command}".`);
  }
}

await main();
