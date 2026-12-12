import * as THREE from "three";
import { SFX } from "./engine";

// Match sounds from the asset (Arts/Sounds/Clips/FootballInGame, copied to soccer-sim-assets/sfx as <Bucket><n>.wav).
// AudioManager/AudioBucket port: a random clip of the bucket, at most one per bucket every playOffset (0.2 s),
// panned by where it happens on screen and a little quieter far from the camera.
const BUCKETS: Record<string, number> = {
  BallHitTheGoalNet: 6, BallHitTheWoodWork: 5, BallOutByTheNet: 3, GoalKeeperHoldTheBall: 3, PlayerChipShoot: 2,
  PlayerControlBall: 1, PlayerCross: 1, PlayerDisbalanced: 3, PlayerPass: 1, PlayerShoot: 2, PlayerSlideTackle: 2,
  PlayerTackled: 1, PlayerThrowIn: 2, RefereeLastWhistle: 1, RefereeLongWhistle: 1, RefereeShortWhistle: 1,
  // our own synthesized stadium crowd (soccer-sim-tools/crowd.js) — the asset has none
  CrowdBed: 1, CrowdExcite: 1, CrowdGoal: 1, CrowdOoh: 1, CrowdChant: 1,
};
const CROWD_ONE: Record<string, number> = { CrowdGoal: 0.95, CrowdOoh: 0.7 }; // one-shots, not panned
const BUCKET_VOL: Record<string, number> = { PlayerControlBall: 0.5 }; // AudioBucket.Volume overrides
const PLAY_OFFSET = 0.2;
const KEY = "soccer.sfx";

type Ev = { id: string; vol: number; x: number; y: number; z: number; t: number };

export class MatchSound {
  ctx: AudioContext | null = null;
  master: GainNode | null = null;
  bufs = new Map<string, AudioBuffer[]>();
  next = new Map<string, number>();
  log: Ev[] = []; // what happened, by match time — the replay plays it again
  on = localStorage.getItem(KEY) !== "off";

  constructor(private base: string) {
    const AC = window.AudioContext || (window as any).webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.master = this.ctx.createGain(); this.master.gain.value = 0.9; this.master.connect(this.ctx.destination);
    // browsers start audio only after a gesture
    const unlock = () => { if (this.ctx?.state === "suspended" && this.on) this.ctx.resume(); };
    for (const e of ["pointerdown", "keydown", "touchstart"]) addEventListener(e, unlock, { capture: true });
    this.load();
  }

  private async load() {
    for (const [id, n] of Object.entries(BUCKETS)) {
      const list: AudioBuffer[] = [];
      this.bufs.set(id, list);
      for (let i = 1; i <= n; i++) {
        fetch(`${this.base}sfx/${id}${i}.wav`).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject()))
          .then((a) => this.ctx!.decodeAudioData(a)).then((b) => list.push(b)).catch(() => {});
      }
    }
  }

  setOn(on: boolean) {
    this.on = on; localStorage.setItem(KEY, on ? "on" : "off");
    if (!this.ctx) return;
    if (on) this.ctx.resume(); else this.ctx.suspend();
  }

  /** pause: nothing rings on while the match is frozen */
  hold(paused: boolean) { if (this.ctx && this.on) { if (paused) this.ctx.suspend(); else this.ctx.resume(); } }

  play(e: Ev, camera: THREE.Camera) {
    const ctx = this.ctx;
    if (!ctx || !this.on || ctx.state !== "running") return;
    const list = this.bufs.get(e.id);
    if (!list?.length) return;
    const now = ctx.currentTime;
    if ((this.next.get(e.id) || 0) > now) return;
    this.next.set(e.id, now + (e.id in CROWD_ONE ? 2.5 : PLAY_OFFSET));
    if (e.id in CROWD_ONE) e = { ...e, vol: e.vol * CROWD_ONE[e.id] };
    let gain = e.vol * (BUCKET_VOL[e.id] ?? 1), pan = 0;
    if (!Number.isNaN(e.x)) {
      const w = new THREE.Vector3(-e.x, e.y, e.z); // engine → world (X mirrored)
      const d = w.distanceTo(camera.position);
      gain *= THREE.MathUtils.clamp(1.25 - d / 110, 0.45, 1);
      const s = w.project(camera);
      pan = THREE.MathUtils.clamp(s.x, -1, 1) * 0.6;
    }
    const src = ctx.createBufferSource();
    src.buffer = list[Math.floor(Math.random() * list.length)];
    const g = ctx.createGain(); g.gain.value = Math.min(1, gain);
    let node: AudioNode = g;
    if (ctx.createStereoPanner) { const p = ctx.createStereoPanner(); p.pan.value = pan; g.connect(p); node = p; }
    src.connect(g); node.connect(this.master!);
    src.start();
  }

  // the crowd: a murmur loop always, an excited loop faded in by how dangerous the play is, a chant now and then
  private bed: GainNode | null = null;
  private hot: GainNode | null = null;
  private heat = 0;
  private chantAt = 25;
  crowd(dt: number, danger: number, live: boolean) {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== "running") return;
    if (!this.bed) {
      const a = this.bufs.get("CrowdBed")?.[0], b = this.bufs.get("CrowdExcite")?.[0];
      if (!a || !b) return;
      const loop = (buf: AudioBuffer, v: number) => {
        const g = ctx.createGain(); g.gain.value = v; g.connect(this.master!);
        const s = ctx.createBufferSource(); s.buffer = buf; s.loop = true; s.connect(g); s.start(0, Math.random() * buf.duration);
        return g;
      };
      this.bed = loop(a, 0.55); this.hot = loop(b, 0);
    }
    this.heat += (danger - this.heat) * Math.min(1, dt * (danger > this.heat ? 1.5 : 0.5));
    this.hot!.gain.setTargetAtTime(0.75 * this.heat, ctx.currentTime, 0.15);
    this.bed.gain.setTargetAtTime(0.55 - 0.15 * this.heat, ctx.currentTime, 0.15);
    if (live) {
      this.chantAt -= dt;
      if (this.chantAt <= 0) { this.chantAt = 45 + Math.random() * 50; if (this.heat < 0.4) this.play({ id: "CrowdChant", vol: 0.45, x: NaN, y: 0, z: 0, t: 0 }, null as any); }
    }
  }

  /** live: play what the engine queued this frame (skipped while fast-forwarding without drawing) */
  drain(matchTime: number, camera: THREE.Camera, audible: boolean) {
    for (const e of SFX) {
      this.log.push(e);
      if (audible && matchTime - e.t < 0.25) this.play(e, camera);
    }
    SFX.length = 0;
    while (this.log.length && this.log[0].t < matchTime - 20) this.log.shift();
  }

  /** replay: the sounds of the recorded stretch (t0, t1] play again in step with the picture */
  replay(t0: number, t1: number, camera: THREE.Camera, audible: boolean) {
    if (!audible || t1 <= t0) return;
    for (const e of this.log) if (e.t > t0 && e.t <= t1) this.play(e, camera);
  }
}
