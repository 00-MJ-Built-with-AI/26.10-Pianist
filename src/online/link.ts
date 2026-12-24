import { makeCode, readCode, readSdp, writeSdp, type CodeKind } from './invite';
import { readMsg, SharedClock, type Msg } from './protocol';

/**
 * A direct connection between two browsers. Nothing they send passes through a server; a public
 * "what is my address" server (STUN) is asked once so that the invite code can name a way in.
 */
export type LinkState = 'waiting' | 'open' | 'closed' | 'failed';

const SERVERS: RTCIceServer[] = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }];
const GATHER_MS = 4000;
const CONNECT_MS = 30_000;

export class Link {
  readonly clock = new SharedClock();
  onState: (s: LinkState) => void = () => {};
  onMsg: (m: Msg) => void = () => {};
  private pc = new RTCPeerConnection({ iceServers: SERVERS });
  private ch: RTCDataChannel;
  private state: LinkState = 'waiting';
  private beat = 0;
  private limit = 0;

  constructor() {
    // Agreed in advance on both sides, so no extra negotiation is needed.
    this.ch = this.pc.createDataChannel('pianist', { negotiated: true, id: 1 });
    this.ch.onopen = () => {
      window.clearTimeout(this.limit);
      this.set('open');
      const ping = () => this.send({ k: 'ping', t: performance.now() });
      for (let i = 0; i < 6; i++) window.setTimeout(ping, i * 150);
      this.beat = window.setInterval(ping, 3000);
    };
    window.addEventListener('pagehide', this.leave);
    this.ch.onclose = () => this.set('closed');
    this.ch.onmessage = (e) => {
      const now = performance.now();
      const m = readMsg(e.data);
      if (!m) return;
      if (m.k === 'ping') this.send({ k: 'pong', t: m.t, at: now });
      else if (m.k === 'pong') this.clock.add(m.t, m.at, now);
      else this.onMsg(m);
    };
    this.pc.onconnectionstatechange = () => {
      if (this.pc.connectionState === 'failed' && this.state === 'open') this.set('closed');
    };
  }

  /** Tells the friend at once when this page is closed. */
  private leave = () => this.close();

  private set(s: LinkState): void {
    if (this.state === s || this.state === 'closed' || this.state === 'failed') return;
    this.state = s;
    if (s !== 'open') this.stop();
    this.onState(s);
  }

  private async code(kind: CodeKind): Promise<string> {
    if (this.pc.iceGatheringState !== 'complete') {
      await new Promise<void>((done) => {
        const timer = window.setTimeout(done, GATHER_MS);
        this.pc.addEventListener('icegatheringstatechange', () => {
          if (this.pc.iceGatheringState !== 'complete') return;
          window.clearTimeout(timer);
          done();
        });
      });
    }
    return makeCode(readSdp(this.pc.localDescription!.sdp, kind));
  }

  async invite(): Promise<string> {
    await this.pc.setLocalDescription(await this.pc.createOffer());
    return this.code('invite');
  }

  /** The friend's side: takes the invite and gives the answer to send back. */
  async join(invite: string): Promise<string> {
    await this.pc.setRemoteDescription({ type: 'offer', sdp: writeSdp(readCode(invite, 'invite')) });
    await this.pc.setLocalDescription(await this.pc.createAnswer());
    return this.code('answer');
  }

  async accept(answer: string): Promise<void> {
    await this.pc.setRemoteDescription({ type: 'answer', sdp: writeSdp(readCode(answer, 'answer')) });
    this.limit = window.setTimeout(() => this.set('failed'), CONNECT_MS);
  }

  send(m: Msg): void {
    if (this.ch.readyState === 'open') this.ch.send(JSON.stringify(m));
  }

  private stop(): void {
    window.clearInterval(this.beat);
    window.clearTimeout(this.limit);
    window.removeEventListener('pagehide', this.leave);
    this.pc.close();
  }

  close(): void {
    this.set('closed');
    this.stop();
  }
}
