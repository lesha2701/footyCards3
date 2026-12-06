/** How a cartoon hero moves: read every frame off the engine's state (`act`,
 * its clock, the pace, the jump), never fed back. Everything is exaggerated:
 * the legs wheel at a sprint, the body stretches as it takes off and squashes
 * as it lands, a slide is feet first and flat, a man knocked down by one is
 * flattened like a pancake and sees stars, a keeper flies.
 *
 * The rig's pivots (see heroes.ts): an arm or a leg turned by +x swings back,
 * the body turned by +x leans forward. */
import { Act, FLY_THROW, clamp, type Player } from "@/lib/arcade/core";
import { STUNNED } from "@/lib/arcade/engine";

import type { Rig } from "./heroes";

/** Metres a stride takes: short legs, quick steps. */
const STRIDE = 1.25;
/** From this pace (m/s) the legs are a wheel. */
const WHEEL_FROM = 7.4;
/** How far (rad) the arms always stand off the body. */
const ARM_OUT = 0.42;
/** The kick's follow-through (engine: `FOLLOW`). */
const FOLLOW = 14;

const TAU = Math.PI * 2;
const ease = (t: number) => t * t * (3 - 2 * t);

/** What the animation keeps between frames for one hero. */
export class Animator {
  private phase = 0;
  private wheel = 0;
  private speed = 0;
  private sq = 0;
  private sqV = 0;
  private air = 0;
  private act: Act = Act.None;
  private idle = Math.random() * 10;
  /** Seconds since he was knocked flat. */
  pancake = 9;
  /** Outward events for the effects: a stride landed, he landed from a jump. */
  step = false;
  landed = false;

  constructor(private readonly rig: Rig) {}

  /** A boost of stretch (+) or squash (−), as from a kick or a landing. */
  kickSquash(k: number) { this.sqV += k; }

  update(p: Player, dt: number, holding: boolean) {
    const r = this.rig;
    const v = Math.sqrt(p.vx * p.vx + p.vz * p.vz);
    const accel = dt > 0 ? (v - this.speed) / dt : 0;
    this.speed += (v - this.speed) * Math.min(1, dt * 12);
    this.idle += dt;
    this.step = false;
    this.landed = false;

    // The springy squash: pushed by events, it rings back to nothing.
    if (this.air > 0.04 && p.air <= 0.01) { this.sqV -= 5.5; this.landed = true; }
    if (accel > 22 && v > 4) this.sqV += 1.6;
    if (p.act !== this.act) {
      if (p.act === Act.Down && p.sub === STUNNED) this.pancake = 0;
      if (p.act === Act.Slide || p.act === Act.Dive || p.act === Act.Header) this.sqV += 3;
      this.act = p.act;
    }
    this.air = p.air;
    this.pancake += dt;
    this.sqV += (-this.sq * 260 - this.sqV * 14) * dt;
    this.sq = clamp(this.sq + this.sqV * dt, -0.45, 0.5);

    // Rest pose.
    let lean = 0, roll = 0, lift = 0, sx = 1, sy = 1, sz = 1;
    let legL = 0, legR = 0, armL = 0, armR = 0, armLz = 0.25, armRz = -0.25, headX = 0, headZ = 0, tail = 0;
    let wheel = false;

    const t = p.actLen > 0 ? clamp(p.actT / p.actLen, 0, 1) : 0;
    switch (p.act) {
      case Act.Slide: {
        // Feet first along the grass, leaning right back, arms up.
        const k = ease(clamp(p.actT / 6, 0, 1));
        lean = -1.15 * k; lift = 0.18 * k;
        legL = -1.5 * k; legR = -1.2 * k;
        armL = -2.4 * k; armR = -2.4 * k; armLz = 0.6; armRz = -0.6;
        headX = 0.5 * k;
        break;
      }
      case Act.Down:
      case Act.Getup: {
        const stunned = p.sub === STUNNED;
        // Down: flat on his back (stunned) or on his front. Getting up: back to his feet.
        const down = p.act === Act.Down ? ease(clamp(p.actT / 8, 0, 1)) : 1 - ease(t);
        const flat = stunned ? -1.5 : 1.45;
        lean = flat * down;
        lift = 0.28 * down;
        legL = (stunned ? -0.4 : 0.5) * down; legR = (stunned ? -0.9 : 0.3) * down;
        armL = (stunned ? -2.6 : -2.9) * down; armR = (stunned ? -2.2 : -2.9) * down;
        armLz = 0.25 + 0.9 * down; armRz = -0.25 - 0.9 * down;
        if (stunned && p.act === Act.Down) {
          // The frying pan: squashed flat, then dizzy wobbling.
          const f = clamp(1 - this.pancake / 0.45, 0, 1);
          sy = 1 - 0.6 * f; sx = 1 + 0.55 * f; sz = 1 + 0.3 * f;
          headZ = Math.sin(this.idle * 9) * 0.35;
          legL += Math.sin(this.idle * 14) * 0.25;
          legR += Math.sin(this.idle * 14 + 2) * 0.25;
        }
        if (p.act === Act.Getup) headZ = Math.sin(this.idle * 10) * 0.25 * (1 - t);
        break;
      }
      case Act.Kick:
      case Act.Volley:
      case Act.GkKick: {
        const contact = p.act === Act.GkKick ? 22 / Math.max(1, p.actLen) : clamp((p.actLen - FOLLOW) / Math.max(1, p.actLen), 0.2, 0.8);
        let swing: number;
        if (t < contact) swing = 1.3 * ease(t / contact);
        else swing = 1.3 - 3.3 * ease(clamp((t - contact) / 0.22, 0, 1)) + 1.1 * clamp((t - contact - 0.3) / 0.5, 0, 1);
        const right = p.side >= 0;
        if (right) legR = swing; else legL = swing;
        lean = -0.25 * clamp(-swing, 0, 1) + 0.15 * clamp(swing, 0, 1);
        armL = right ? -0.9 : 0.6; armR = right ? 0.6 : -0.9;
        armLz = 0.9; armRz = -0.9;
        break;
      }
      case Act.Tackle: {
        const k = Math.sin(clamp(t, 0, 1) * Math.PI);
        lean = 0.45 * k;
        legR = -1.2 * k; legL = 0.5 * k;
        armL = 0.8 * k; armR = 0.8 * k; armLz = 0.8; armRz = -0.8;
        break;
      }
      case Act.Header: {
        const k = Math.sin(clamp(t, 0, 1) * Math.PI);
        lean = 0.6 * k; headX = 0.4 * k;
        legL = 0.6 * k; legR = 0.9 * k;
        armL = 0.9 * k; armR = 0.9 * k; armLz = 0.9; armRz = -0.9;
        break;
      }
      case Act.Feint: {
        const k = Math.sin(t * TAU);
        roll = 0.45 * k * (p.side || 1);
        legL = -0.6 * Math.max(0, k); legR = -0.6 * Math.max(0, -k);
        armLz = 0.9; armRz = -0.9;
        break;
      }
      case Act.Dive: {
        // Flying sideways, at full stretch.
        const k = ease(clamp(p.actT / 10, 0, 1)) * (1 - ease(clamp((p.actT - 40) / 30, 0, 1)) * 0.3);
        roll = -(p.side || 1) * 1.45 * k;
        lift = 0.55 * k;
        armL = -3 * k; armR = -3 * k; armLz = 0.2; armRz = -0.2;
        legL = 0.3 * k; legR = -0.2 * k;
        sy = 1 + 0.25 * k; sx = 1 - 0.12 * k;
        break;
      }
      case Act.Catch:
      case Act.Hold:
      case Act.GkThrow:
      case Act.Throw: {
        const throwing = p.act === Act.GkThrow || p.act === Act.Throw;
        const k = throwing ? Math.sin(t * Math.PI) : 1;
        armL = throwing ? -2.8 * k : -1.25; armR = throwing ? -2.8 * k + (t > 0.5 ? 2 : 0) * (t - 0.5) * 2 : -1.25;
        armLz = 0.05; armRz = -0.05;
        lean = throwing ? -0.3 * k : 0.1;
        break;
      }
      case Act.Fly: {
        // Leaning into the flight, legs dangling back, the ball in both arms;
        // the throw comes over the head and down at the goal.
        lean = 0.35; legL = 0.7 + Math.sin(this.idle * 7) * 0.15; legR = 0.5 + Math.sin(this.idle * 7 + 1.5) * 0.15;
        lift = Math.sin(this.idle * 9) * 0.04;
        const throwT = (p.actT - (FLY_THROW - 10)) / 16;
        if (throwT < 0) { armL = -1.2; armR = -1.2; armLz = 0.05; armRz = -0.05; }
        else if (throwT < 1) {
          const k = throwT < 0.6 ? ease(throwT / 0.6) : 1 - ease((throwT - 0.6) / 0.4);
          armL = -1.2 - 1.8 * k + (throwT > 0.6 ? 1.6 * (throwT - 0.6) / 0.4 : 0); armR = armL; armLz = 0.1; armRz = -0.1;
          lean = 0.35 - 0.4 * k + (throwT > 0.6 ? 0.6 * (throwT - 0.6) / 0.4 : 0);
        } else { armL = 0.4; armR = 0.4; armLz = 0.5; armRz = -0.5; }
        break;
      }
      case Act.Celebrate: {
        // Hopping about with the arms up.
        const k = Math.abs(Math.sin(this.idle * 8));
        lift = 0.45 * k;
        armL = -2.8 + Math.sin(this.idle * 16) * 0.4; armR = -2.8 - Math.sin(this.idle * 16) * 0.4;
        armLz = 0.5; armRz = -0.5;
        legL = 0.5 * k; legR = -0.5 * k;
        if (k < 0.15) this.step = true;
        break;
      }
      case Act.Dejected: {
        lean = 0.35; headX = 0.55;
        armL = 0.1; armR = 0.1; armLz = 0.08; armRz = -0.08;
        sy = 0.92;
        break;
      }
      case Act.Stumble: {
        roll = Math.sin(this.idle * 18) * 0.4;
        armL = -2 + Math.sin(this.idle * 20) * 1.2; armR = -2 - Math.sin(this.idle * 20) * 1.2;
        armLz = 1; armRz = -1;
        break;
      }
      default: {
        // Running: legs and arms swinging, bobbing; a sprint is a wheel.
        const run = clamp(this.speed / 6, 0, 1);
        const before = this.phase;
        this.phase += (this.speed * dt * TAU) / STRIDE;
        if (Math.floor(before / Math.PI) !== Math.floor(this.phase / Math.PI) && this.speed > 2) this.step = true;
        const sw = Math.sin(this.phase);
        if (this.speed > WHEEL_FROM && !holding) {
          wheel = true;
          this.wheel += this.speed * dt * 3.2;
          legL = -this.wheel; legR = -this.wheel - Math.PI;
          armL = 1.6; armR = 1.6; armLz = 0.7; armRz = -0.7;
          lean = 0.42;
          sz = 1.14; sy = 0.94;
          lift = 0.08 + Math.abs(Math.sin(this.phase * 2)) * 0.05;
        } else {
          const amp = 0.25 + 0.75 * run;
          legL = sw * amp; legR = -sw * amp;
          armL = -sw * amp * 1.1; armR = sw * amp * 1.1;
          armLz = 0.25 + 0.25 * run; armRz = -armLz;
          lean = 0.18 * run;
          lift = Math.abs(Math.cos(this.phase)) * 0.11 * run;
          roll = sw * 0.06 * run;
          if (this.speed < 0.4) {
            // Standing: breathing, the tail and the head never quite still.
            const b = Math.sin(this.idle * 3);
            sy = 1 + b * 0.025; sx = 1 - b * 0.012;
            headZ = Math.sin(this.idle * 1.3) * 0.08;
          }
        }
        if (holding) { armL = -0.4; armR = -0.4; }
        tail = Math.sin(this.phase) * 0.4;
      }
    }
    tail += Math.sin(this.idle * 4) * 0.25;

    // The squash spring on top: volume kept.
    const q = this.sq;
    sy *= 1 + q; sx *= 1 - q * 0.5; sz *= 1 - q * 0.5;

    r.body.position.y = lift;
    r.body.rotation.set(lean, 0, roll);
    r.body.scale.set(sx, sy, sz);
    r.legL.rotation.set(legL, 0, 0);
    r.legR.rotation.set(legR, 0, 0);
    // Always held a little off the body, cartoon style.
    r.armL.rotation.set(armL, 0, -(armLz + ARM_OUT));
    r.armR.rotation.set(armR, 0, -(armRz - ARM_OUT));
    r.head.rotation.set(headX - lean * 0.35, 0, headZ);
    r.tail.rotation.set(0.2, tail, 0);
    if (r.wings) {
      // A lazy flutter on the ground, a blur of a buzz in the air.
      const flying = p.act === Act.Fly;
      const f = Math.sin(this.idle * (flying ? 70 : 14)) * (flying ? 0.55 : 0.25);
      r.wings[0].rotation.set(0, -0.35, 0.15 + f);
      r.wings[1].rotation.set(0, 0.35, -0.15 - f);
    }
    r.wheel.visible = wheel;
    if (wheel) r.wheel.rotation.z -= dt * 20;
  }
}
