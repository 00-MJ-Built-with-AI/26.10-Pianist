/**
 * Invite codes. Two browsers connect directly by exchanging a short description of how to reach
 * each other. Only the few parts that differ are put in the code; the rest is always the same.
 */
export type CodeKind = 'invite' | 'answer';

interface Parts {
  kind: CodeKind;
  ufrag: string;
  pwd: string;
  /** SHA-256 of the connection's certificate, which keeps the link private to these two browsers. */
  print: string;
  ways: Array<{ prio: number; ip: string; port: number; type: 'host' | 'srflx' }>;
}

const PREFIX = 'PIANO1-';
const toBase = (s: string) => btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromBase = (s: string) => atob(s.replace(/-/g, '+').replace(/_/g, '/'));

export function readSdp(sdp: string, kind: CodeKind): Parts {
  const get = (re: RegExp) => {
    const m = re.exec(sdp);
    if (!m) throw new Error('This browser gave an incomplete connection description.');
    return m[1];
  };
  const seen = new Set<string>();
  const ways = [...sdp.matchAll(/^a=candidate:\S+ 1 udp (\d+) (\S+) (\d+) typ (host|srflx)/gim)]
    .map((m) => ({ prio: Number(m[1]), ip: m[2], port: Number(m[3]), type: m[4].toLowerCase() as 'host' | 'srflx' }))
    .filter((w) => !seen.has(`${w.ip} ${w.port}`) && !!seen.add(`${w.ip} ${w.port}`))
    .sort((a, b) => b.prio - a.prio);
  // Both kinds matter: "host" for the same house, "srflx" across the internet.
  const few = [...ways.filter((w) => w.type === 'host').slice(0, 5), ...ways.filter((w) => w.type === 'srflx').slice(0, 4)];
  return { kind, ufrag: get(/^a=ice-ufrag:(\S+)/m), pwd: get(/^a=ice-pwd:(\S+)/m), print: get(/^a=fingerprint:sha-256 (\S+)/im).replace(/:/g, '').toLowerCase(), ways: few };
}

export function writeSdp(p: Parts): string {
  return [
    'v=0',
    'o=- 1 2 IN IP4 127.0.0.1',
    's=-',
    't=0 0',
    'a=group:BUNDLE 0',
    'm=application 9 UDP/DTLS/SCTP webrtc-datachannel',
    'c=IN IP4 0.0.0.0',
    ...p.ways.map((w, i) => `a=candidate:${i + 1} 1 udp ${w.prio} ${w.ip} ${w.port} typ ${w.type}${w.type === 'srflx' ? ' raddr 0.0.0.0 rport 0' : ''}`),
    `a=ice-ufrag:${p.ufrag}`,
    `a=ice-pwd:${p.pwd}`,
    `a=fingerprint:sha-256 ${p.print.toUpperCase().match(/../g)!.join(':')}`,
    `a=setup:${p.kind === 'invite' ? 'actpass' : 'active'}`,
    'a=mid:0',
    'a=sctp-port:5000',
    'a=max-message-size:262144',
    '',
  ].join('\r\n');
}

export const makeCode = (p: Parts) => PREFIX + toBase([p.kind === 'invite' ? 'i' : 'a', p.ufrag, p.pwd, toBase(p.print.match(/../g)!.map((h) => String.fromCharCode(parseInt(h, 16))).join('')), ...p.ways.map((w) => `${w.type[0]},${w.prio},${w.ip},${w.port}`)].join(' '));

/** Reads a pasted code. Every part is checked, because it goes into a connection description. */
export function readCode(pasted: string, want: CodeKind): Parts {
  const bad = () => new Error('This code isn’t complete. Copy all of it and paste it again.');
  const found = /PIANO1-([\w-]+)/.exec(pasted.replace(/\s+/g, ''));
  if (!found || pasted.length > 5000) throw bad();
  let words: string[];
  let print: string;
  try {
    words = fromBase(found[1]).split(' ');
    print = [...fromBase(words[3] ?? '')].map((c) => c.charCodeAt(0).toString(16).padStart(2, '0')).join('');
  } catch {
    throw bad();
  }
  const [k, ufrag, pwd] = words;
  const ways = words.slice(4, 14).map((w) => {
    const [t, prio, ip, port] = w.split(',');
    if (!/^[hs]$/.test(t) || !/^\d{1,10}$/.test(prio) || !/^[\da-zA-Z.:-]{2,64}$/.test(ip) || !/^\d{1,5}$/.test(port)) throw bad();
    return { type: t === 'h' ? ('host' as const) : ('srflx' as const), prio: Number(prio), ip, port: Number(port) };
  });
  if (!/^[ia]$/.test(k) || !/^[\w+/]{4,256}$/.test(ufrag) || !/^[\w+/]{22,256}$/.test(pwd) || print.length !== 64) throw bad();
  const kind = k === 'i' ? 'invite' : 'answer';
  if (kind !== want) throw new Error(want === 'invite' ? 'This is an answer code. Paste the invite code your friend sent.' : 'This is an invite code. Paste the answer code your friend sent back.');
  return { kind, ufrag, pwd, print, ways };
}
