/** «Хрюкбол» с другом: the link between two phones (the server only passes messages on —
 * `pigball_duel_service.py`). Both phones run the same match; each sends its player's input for
 * a tick `DELAY` ticks ahead and steps the match only once it has both inputs for the tick
 * (lockstep): the same inputs, the same pure engine — the same match on both. */
import type { Input, Press } from "@/lib/pigball/sim";

import type { Breed } from "./squad";
import type { Arena } from "./stadium";

/** How far ahead an input is sent (ticks of 1/60 s): covers the trip there and back on a phone. */
export const DELAY = 6;
/** No word from the friend this long (s) while the match waits: the friend is gone. */
export const GONE_AFTER = 12;

/** What the host decides and both play. */
export type DuelSetup = { seed: number; arena: Arena; lineups: [Breed[], Breed[]]; names: [string, string]; boots?: [number, number] };
export type DuelState = "connecting" | "waiting" | "ready" | "playing" | "gone" | "failed";

type Wire =
  | { t: "room"; side: 0 | 1; host_name?: string | null; guest_name?: string | null }
  | { t: "peer"; on: boolean }
  | { t: "hi"; lineup: Breed[]; name: string; boots?: number }
  | { t: "go"; setup: DuelSetup }
  | { t: "ack" }
  | { t: "i"; k: number; m: [number, number]; s: number; c: number; p: Press | null }
  | { t: "h"; k: number; h: string }
  | { t: "bye" };

const NEUTRAL: Input = { mx: 0, mz: 0, sprint: false, press: null, chase: false };

/** The websocket address of the relay, next to the API (`VITE_API_URL`, absolute or not). */
export function relayUrl(ticket: string): string {
  // The local stand points this at a test relay (`?relay=8010`).
  const stand = (window as unknown as { __pigballApi?: string }).__pigballApi;
  const api = stand ?? (import.meta.env.VITE_API_URL as string | undefined) ?? "http://localhost:8000/api/v1";
  const base = new URL(api, window.location.href);
  base.protocol = base.protocol === "https:" ? "wss:" : "ws:";
  base.pathname = base.pathname.replace(/\/$/, "") + "/games/fergie-time/duel/ws";
  base.search = `?ticket=${encodeURIComponent(ticket)}`;
  return base.toString();
}

export class DuelLink {
  side: 0 | 1;
  state: DuelState = "connecting";
  setup: DuelSetup | null = null;
  peerName = "";
  /** Set when the friend's side says the match drifted apart (it never should). */
  desync = false;
  private ws: WebSocket | null = null;
  private peerLineup: Breed[] | null = null;
  private acked = false;
  private readonly remote = new Map<number, Input>();
  private readonly local = new Map<number, Input>();
  private readonly hashes = new Map<number, string>();
  private sentUpTo = DELAY - 1;
  private heardAt = performance.now();
  private timer = 0;

  constructor(private readonly ticket: string, side: 0 | 1, private readonly mine: { lineup: Breed[]; name: string; arena: Arena; boots?: number },
    private readonly onChange: (link: DuelLink) => void) {
    this.side = side;
  }

  open() {
    try {
      this.ws = new WebSocket(relayUrl(this.ticket));
    } catch {
      this.set("failed");
      return;
    }
    this.ws.onopen = () => { this.hello(); this.set("waiting"); };
    this.ws.onmessage = (e) => this.receive(String(e.data));
    this.ws.onclose = () => { if (this.state !== "gone") this.set(this.state === "playing" ? "gone" : "failed"); };
    this.ws.onerror = () => undefined;
    // Until the friend is heard: say hello again now and then (a message before he came is lost).
    this.timer = window.setInterval(() => {
      if (this.state === "waiting") this.hello();
      if (this.state === "ready" && this.side === 0 && !this.acked && this.setup) this.send({ t: "go", setup: this.setup });
    }, 1200);
  }

  close() {
    window.clearInterval(this.timer);
    this.send({ t: "bye" });
    this.ws?.close();
    this.ws = null;
  }

  /** The friend has been silent too long while the match waits for him. */
  silent(): boolean {
    return (performance.now() - this.heardAt) / 1000 > GONE_AFTER;
  }

  /** The input of this phone's player for tick `k` (sent once, `DELAY` ahead); the friend's, if here. */
  inputs(k: number, now: () => Input): [Input, Input] | null {
    while (this.sentUpTo < k + DELAY) {
      this.sentUpTo += 1;
      const inp = this.sentUpTo === k + DELAY ? now() : NEUTRAL;
      // Exactly as the friend will read it back.
      const wire = { t: "i" as const, k: this.sentUpTo, m: [inp.mx, inp.mz] as [number, number], s: inp.sprint ? 1 : 0, c: inp.chase ? 1 : 0, p: inp.press };
      this.local.set(this.sentUpTo, unwire(JSON.parse(JSON.stringify(wire))));
      this.send(wire);
    }
    const mine = k < DELAY ? NEUTRAL : this.local.get(k);
    const theirs = k < DELAY ? NEUTRAL : this.remote.get(k);
    if (!mine || !theirs) return null;
    this.local.delete(k); this.remote.delete(k);
    return this.side === 0 ? [mine, theirs] : [theirs, mine];
  }

  /** Every second: where the ball is, to see the two matches stay one. */
  check(k: number, h: string) {
    if (k % 60 !== 0) return;
    const theirs = this.hashes.get(k);
    if (theirs !== undefined) { if (theirs !== h) this.desync = true; this.hashes.delete(k); } else this.hashes.set(k, h);
    this.send({ t: "h", k, h });
  }

  private hello() { this.send({ t: "hi", lineup: this.mine.lineup, name: this.mine.name, boots: this.mine.boots ?? 0 }); }

  private send(m: Wire) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(m));
  }

  private set(state: DuelState) {
    this.state = state;
    this.onChange(this);
  }

  private receive(raw: string) {
    let m: Wire;
    try { m = JSON.parse(raw) as Wire; } catch { return; }
    this.heardAt = performance.now();
    switch (m.t) {
      case "room":
        this.side = m.side;
        this.peerName = (m.side === 0 ? m.guest_name : m.host_name) ?? "";
        this.onChange(this);
        break;
      case "peer":
        if (m.on) this.hello();
        else if (this.state === "playing") this.set("gone");
        break;
      case "hi":
        this.peerName = m.name || this.peerName;
        if (!this.peerLineup) { this.peerLineup = m.lineup; this.hello(); }
        if (this.side === 0 && !this.setup) {
          // The host decides: his ground, a fresh seed, his men home, the friend's away.
          this.setup = {
            seed: (Date.now() >>> 3) & 0xffffff, arena: this.mine.arena,
            lineups: [this.mine.lineup, m.lineup], names: [this.mine.name, m.name || "Друг"],
            // Each brings his own bought kicks.
            boots: [this.mine.boots ?? 0, Math.max(0, Math.floor(m.boots ?? 0))],
          };
          this.send({ t: "go", setup: this.setup });
          this.set("ready");
        }
        break;
      case "go":
        if (this.side === 1) {
          this.send({ t: "ack" });
          if (!this.setup) { this.setup = m.setup; this.set("ready"); }
        }
        break;
      case "ack": this.acked = true; break;
      case "i": this.acked = true; this.remote.set(m.k, unwire(m)); break;
      case "h": {
        const mine = this.hashes.get(m.k);
        if (mine !== undefined) { if (mine !== m.h) this.desync = true; this.hashes.delete(m.k); } else this.hashes.set(m.k, m.h);
        break;
      }
      case "bye": if (this.state === "playing" || this.state === "ready") this.set("gone"); break;
    }
  }

  /** The match is on (both phones step it from here). */
  started() { if (this.state === "ready") this.set("playing"); }
}

function unwire(m: { m: [number, number]; s: number; c: number; p: Press | null }): Input {
  return { mx: m.m[0], mz: m.m[1], sprint: m.s === 1, chase: m.c === 1, press: m.p ?? null };
}
