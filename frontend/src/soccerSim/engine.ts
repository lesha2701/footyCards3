// Football (Soccer) Simulator v1.1a — web port of the match engine (FStudio.MatchEngine).
// Works in the asset's own Unity space: field X 0..85 (length), Z 0..60 (width), Y up,
// gravity -4 (ProjectSettings/DynamicsManager), matchSpeed 0.35 min/s (MatchEngine.prefab).
// Structure mirrors the C#: MatchManager → GameTeam → PlayerBase with a priority list of
// behaviours per position (Positions/*.cs), Ball with ballistic passing (BallPhysics.cs).
// The AI (bottom of the file) is a straight port of Players/Behaviours/*.cs, Players/Positions/*.cs,
// PlayerBase(FindPassTarget, AvoidMarkers, offside, GetFieldPosition), Tactics/TeamTactics.cs and the
// numbers of Resources/Singletons/*.asset + PlayableFormations/*.asset.
import * as THREE from "three";

export const FIELD_X = 85, FIELD_Z = 60;
export const GOAL_Z0 = 26.35, GOAL_Z1 = 33.65, GOAL_H = 2.44, GOAL_MID = 30;
// the goal as it is drawn (Goalnet3 ×0.966): post centres 3.54 m off the middle, radius 6 cm, crossbar centre 2.36 m,
// net 1.4 m deep, 2.3 m high at the back
// (measured on the drawn model: posts at x 0.115 / 84.945, z 30 ± 3.55, crossbar centre 2.385)
// Sound events (port of FStudio MatchAudio): the engine queues {bucket, volume, where}; main.ts plays them.
// Volumes follow MatchAudio.cs (VELOCITY_TO_SOUND_VOLUME 0.0275 · speed, fixed mods for tackles/whistles), lifted
// evenly because the asset mixes them under a crowd bed we do not have.
export const SFX: { id: string; vol: number; x: number; y: number; z: number; t: number }[] = [];
let sfxNow = 0;
export function sfx(id: string, vol: number, at?: THREE.Vector3) {
  if (vol <= 0.005) return;
  SFX.push({ id, vol: Math.min(1, vol), x: at?.x ?? NaN, y: at?.y ?? 0, z: at?.z ?? 0, t: sfxNow });
  if (SFX.length > 40) SFX.shift();
}
const POST_Z = 3.55, POST_R = 0.065, BAR_Y = 2.385, NET_D = 2.2, NET_H = 2.35, GOAL_X0 = 0.115, GOAL_X1 = 84.945;
const GRAVITY = 4;
// the asset's 0.35 match-min/s squeezes 90 minutes into 4.3 real minutes: one or two attacks per "half hour".
// 0.2 → a 7.5-minute match with a believable number of chances per minute on the clock
const MATCH_SPEED = 0.2;
const BALL_R = 0.12;
const BEHAVIOUR_CHANGE = 0.2; // PlayerBase.BEHAVIOUR_CHANGE_OFFSET_AS_SECONDS
const SKIP_RATE = 25; // PlayerBase.difficultySkipRate[AILevel.Professional]
// EngineSettings.asset modifiers
const ACC_MOD = 0.015, TOPSPEED_MOD = 0.044, AGILITY_MOD = 0.34;
const BALL_MIN_HIT = 7.5;

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const rnd = (a: number, b: number) => a + Math.random() * (b - a);
/** UnityEngine.Random.Range(int, int): max exclusive */
const irnd = (a: number, b: number) => Math.floor(a + Math.random() * (b - a));
const clamp = THREE.MathUtils.clamp;
const lerp = (a: number, b: number, t: number) => a + (b - a) * clamp(t, 0, 1); // Mathf.Lerp (clamped)
const flat = (v: THREE.Vector3) => V(v.x, 0, v.z);
const pick = <T,>(a: T[]) => a[(Math.random() * a.length) | 0];
/** Vector3.Angle in degrees (0 when a vector is zero, like Unity) */
const angleDeg = (a: THREE.Vector3, b: THREE.Vector3) => {
  const d = Math.sqrt(a.lengthSq() * b.lengthSq());
  return d < 1e-15 ? 0 : THREE.MathUtils.radToDeg(Math.acos(clamp(a.dot(b) / d, -1, 1)));
};

/** AA Soccer Mega Animations Pack takes loaded by the view: duration and key moments (s) — rf/lf: fastest swing
 *  of that foot (ball contact), hands: fastest hands, handsUp/handsDown: hands highest/lowest, endY: hips height
 *  at the end (lying → needs a get-up). Empty → the simulator's own clips. */
export const CLIP: Record<string, { dur: number; rf: number; lf: number; hands: number; handsUp: number; handsDown: number; endY: number }> = {};
const has = (n: string) => !!CLIP[n];
/** The take's side ("R"/"L"): R when the target is not clearly on the player's left (Unity right = (f.z, 0, -f.x)). */
function footFor(p: { dir: THREE.Vector3; pos: THREE.Vector3 }, target: THREE.Vector3) {
  const to = flat(target).sub(flat(p.pos)).normalize();
  const right = to.x * p.dir.z - to.z * p.dir.x;
  return right < -0.35 && Math.random() < 0.8 ? "L" : Math.random() < 0.12 ? "L" : "R";
}

// AnimationCurve (linear between keys) — enough for the curves we port
function curve(keys: [number, number][]) {
  return (t: number) => {
    if (t <= keys[0][0]) return keys[0][1];
    for (let i = 1; i < keys.length; i++) if (t <= keys[i][0]) {
      const [t0, v0] = keys[i - 1], [t1, v1] = keys[i];
      return v0 + (v1 - v0) * ((t - t0) / (t1 - t0));
    }
    return keys[keys.length - 1][1];
  };
}
/** UnityEngine.AnimationCurve.Evaluate: cubic Hermite between keys (time, value, inSlope, outSlope), clamped outside
 *  (Pre/PostInfinity = Clamp). Code-built `new Keyframe(t, v)` curves have zero tangents. */
function hc(keys: number[][]) {
  return (t: number) => {
    const n = keys.length;
    if (n === 1 || t <= keys[0][0]) return keys[0][1];
    if (t >= keys[n - 1][0]) return keys[n - 1][1];
    let i = 1;
    while (t > keys[i][0]) i++;
    const [t0, v0, , o0] = keys[i - 1], [t1, v1, i1] = keys[i];
    if (!isFinite(o0) || !isFinite(i1)) return v0;
    const dt = t1 - t0, s = (t - t0) / dt, s2 = s * s, s3 = s2 * s;
    return (2 * s3 - 3 * s2 + 1) * v0 + (s3 - 2 * s2 + s) * o0 * dt + (-2 * s3 + 3 * s2) * v1 + (s3 - s2) * i1 * dt;
  };
}
/** new AnimationCurve(new Keyframe(t, v), ...) — flat tangents */
const zc = (pts: [number, number][]) => hc(pts.map(([t, v]) => [t, v, 0, 0]));
const BallControlDifficultyByImpulse = curve([[0.012, 0.43], [0.505, 25.9], [0.759, 65.8], [1.327, 93.2]]);
const BallControlHeightMul = curve([[0, 1.0], [1.04, 0.973], [1.83, 0.912]]);
const PassHeightByDistance = curve([[0, 6.5], [22.2, 7.5], [47.4, 12.2], [70.8, 18.8]]);
const CrossHeightByDistance = curve([[0, 19.8], [8.3, 23.9], [25.3, 26.1], [40.2, 22.6], [58.6, 28.3]]);

export function ballistic(source: THREE.Vector3, target: THREE.Vector3, angleDeg: number) {
  // Ball.calcBallisticVelocityVector
  const dir = target.clone().sub(source);
  const h = dir.y; dir.y = 0;
  let dist = dir.length();
  const a = THREE.MathUtils.degToRad(angleDeg);
  dir.y = dist * Math.tan(a);
  dist += (0.5 * h) / Math.tan(a);
  const vel = Math.sqrt(Math.max(0.01, (dist * GRAVITY) / Math.sin(2 * a)));
  return dir.normalize().multiplyScalar(vel);
}

export type Pos = string;
export interface PlayerData { Name: string; height: number; strength: number; acceleration: number; topSpeed: number; dribbleSpeed: number; tackling: number; passing: number; longBall: number; agility: number; shooting: number; shootPower: number; positioning: number; reaction: number; ballControl: number; SkinColor: number; HairStyles: number; HairColor: number; FacialHairStyles: number; FacialHairColor: number; BootColor: number; SockAccessoryColor: number; [k: string]: any }

export type AnimReq = { clip: string; at: number; speed?: number; fade?: number };

export class Player {
  pos = V(); dir = V(0, 0, 1); vel = V();
  moveDir = V(); targetMoveSpeed = 0; moveSpeed = 0; lookDir: THREE.Vector3 | null = null;
  active: string = ""; // name of PlayerBase.ActiveBehaviour (debug)
  disabledUntil = 0; // !PlayerController.IsPhysicsEnabled until then
  action: AnimReq | null = null; actionUntil = 0; hitAt = 0; onHit: (() => void) | null = null;
  actionMove = V(); // displacement during an action (dives / tackles)
  holding = false; gkHolding = false; holdSince = 0;
  tactical = V();
  isReferee = false;
  jockey = false; // defending the holder face to face: side/back shuffles allowed (view hint)
  sprint = false; // user sprint button: ×1.4 top speed
  burst = false; burstUntil = 0; // AI: open road on the ball, dribble at full pace
  chaseSprint = false; // AI: running down a man on a burst
  receiveAt = 0; // a trap is under way: when its contact frame meets the ball
  // dribbling: the picture reports the frame his playing foot swings through (where it is, and the loop's period)
  footTouch: { x: number; z: number; period: number; reach: number } | null = null;
  scissor = false; // in the air for a scissor kick (the ball must not bounce off him before his boot meets it)
  handBall: THREE.Vector3 | null = null; // world point between the hands, set by the view (ball in hands)
  moveUntil = 0; // actionMove applies until then
  after: (() => void) | null = null; // runs when the current action ends
  gkPlan: "catch" | "parry" | "miss" | null = null;
  gkUntouchable = false; // PlayerBase.IsGKUntouchable (keeper holding with protection)
  // ---- PlayerBase AI state
  behaviours: Behaviour[] = [];
  activeB: Behaviour | null = null; // PlayerBase.ActiveBehaviour
  nextB = 0; // PlayerBase.NextBehaviour
  fieldProgress = 0; // PlayerBase.PlayerFieldProgress
  isInOffside = false; caughtInOffside = false;
  markersList: Player[] = []; // PlayerBase.Markers (opponents marking us + their GK)
  markingTarget: Player | null = null;
  posMistake = V(); // PlayerBase.PositioningMistake
  passingTarget: Player | null = null;
  runFwdFinal = V(); // PlayerBase.runForwardBehaviourFinalPosition
  radius = 0.55; // capsule radius (CodeBasedController.SetPlayer)
  contacts = new Set<Player>(); // bodies touching the holder last frame (OnCollisionEnter)
  constructor(public team: Team | null, public idx: number, public role: Pos, public data: PlayerData, public number: number) {
    this.radius = ((data.weight ?? 75) / 180) * (role === "GK" ? 0.5 : 1) * 1.25;
    // PlayerBase.RandomizePositioningMistake is called with deltaTime as "time", so it rolls once per match
    const m = 101 - irnd(data.positioning ?? 75, 100);
    this.posMistake.set(irnd(-m, m), 0, irnd(-m, m)).multiplyScalar(0.1);
  }
  get isGK() { return this.role === "GK"; }
  get topSpeed() { return this.data.topSpeed * TOPSPEED_MOD * (this.sprint ? 1.4 : 1); }
  get accel() { return this.data.acceleration * ACC_MOD; }
  get agility() { return this.data.agility * AGILITY_MOD; }
  get dribbleMod() { return 0.75 + (this.data.dribbleSpeed / 100) / 4; }
  busy(t: number) { return t < this.actionUntil || t < this.disabledUntil; }
  moveTo(target: THREE.Vector3, speed = 1, face?: THREE.Vector3, stopDist = 0.35) {
    const d = flat(target).sub(flat(this.pos));
    const len = d.length();
    if (len < stopDist) { this.targetMoveSpeed = 0; if (face) this.lookDir = flat(face).sub(flat(this.pos)); return true; }
    this.moveDir.copy(d.normalize());
    // slow down on arrival (CodeBasedController: targetMovement = min(1, distance))
    this.targetMoveSpeed = Math.min(speed, len / 1.5 + 0.15);
    this.lookDir = face ? flat(face).sub(flat(this.pos)) : null;
    return false;
  }
  stop() { this.targetMoveSpeed = 0; }
  play(clip: string, t: number, dur: number, hitFrac = -1, onHit: (() => void) | null = null, speed = 1) {
    this.action = { clip, at: t, speed };
    this.actionUntil = t + dur / speed;
    this.hitAt = hitFrac >= 0 ? t + (dur * hitFrac) / speed : 0;
    this.onHit = onHit;
    this.moveUntil = this.actionUntil;
    this.after = null;
  }
  /** Play an AA take: hit = contact time in the take (s), cut = end the action early (s of the take). */
  act(name: string, t: number, o: { hit?: number; onHit?: () => void; speed?: number; then?: () => void; cut?: number } = {}) {
    const c = CLIP[name];
    const dur = Math.min(o.cut ?? 99, c?.dur ?? 1);
    this.play(name, t, dur, o.hit != null ? o.hit / dur : -1, o.onHit ?? null, o.speed ?? 1);
    this.after = o.then ?? null;
  }
  processMovement(dt: number, t: number) {
    if (t < this.actionUntil) {
      if (this.actionMove.lengthSq() > 0 && t < this.moveUntil) this.pos.addScaledVector(this.actionMove, dt);
      this.moveSpeed *= Math.max(0, 1 - dt * 4);
      this.vel.set(0, 0, 0);
      return;
    }
    this.actionMove.set(0, 0, 0);
    if (this.after) { const f = this.after; this.after = null; f(); if (t < this.actionUntil) return; }
    if (this.action && t >= this.actionUntil + 0.05) this.action = null;
    if (t < this.disabledUntil) this.targetMoveSpeed = 0;
    const finalSpeed = this.targetMoveSpeed * this.topSpeed * (this.holding ? (this.burst ? 1.55 : this.dribbleMod) : this.chaseSprint ? 1.6 : 1);
    const accMod = finalSpeed < this.moveSpeed ? 3 : this.accel * 2.2;
    this.moveSpeed = THREE.MathUtils.lerp(this.moveSpeed, finalSpeed, Math.min(1, dt * accMod));
    if (this.moveSpeed > 0.05) {
      // turn the movement direction with agility (AgileToDirection)
      const sp = Math.min(finalSpeed, this.moveSpeed) || this.moveSpeed;
      this.vel.copy(this.moveDir).multiplyScalar(sp);
      this.pos.addScaledVector(this.vel, dt);
    } else this.vel.set(0, 0, 0);
    // a real player turns and runs once he goes faster than a shuffle (AA: only jockeying defenders and the keeper
    // side-step); facing the ball while running sideways is the "side steps everywhere" look
    const runs = has("Player_RunF_RF") && !this.jockey && !this.gkHolding && this.moveSpeed > (this.isGK ? 3.2 : 0.7);
    const look = !runs && this.lookDir && this.lookDir.lengthSq() > 0.01 ? this.lookDir : (this.moveSpeed > 0.3 ? this.moveDir : null);
    if (look) {
      const want = look.clone().normalize();
      const k = Math.min(1, dt * this.agility * (this.holding ? 1.1 : 1) * 0.35);
      this.dir.lerp(want, k).normalize();
    }
    this.pos.x = clamp(this.pos.x, -4, FIELD_X + 4);
    this.pos.z = clamp(this.pos.z, -4, FIELD_Z + 4);
  }
}

/** Tactics/TeamBehaviour.cs */
export enum TB { Defending, Attacking, BallChasing, WaitingForTeamGK, WaitingForOpponentGK, TeamThrowIn, OpponentThrowIn }

export class Team {
  players: Player[] = [];
  score = 0;
  // GameTeam state, refreshed every frame by Match.teamStates (MatchManager.LateUpdate)
  behaviour: TB = TB.BallChasing;
  ballProgress = 0; // GameTeam.BallProgress
  density = 0; // GameTeam.TeamDensity
  ownLine = 0; // MatchManager.offsideLine of this team (second-last man from our goal)
  nextMarking = 0;
  constructor(public side: 0 | 1, public data: any) {}
  get attackDir() { return this.side === 0 ? 1 : -1; } // team 0 defends x=0
  get ownGoalX() { return this.side === 0 ? 0 : FIELD_X; }
  get targetGoalX() { return this.side === 0 ? FIELD_X : 0; }
  get gk() { return this.players[0]; }
  progress(x: number) { return this.side === 0 ? x / FIELD_X : 1 - x / FIELD_X; }
}

export class Ball {
  pos = V(FIELD_X / 2, BALL_R, FIELD_Z / 2);
  vel = V();
  spin = V();
  holder: Player | null = null;
  /** dribble touch state: the ball's own speed along the holder's line and its gap ahead of his stride foot */
  kv = 0; kg = 0; kHolder: Player | null = null;
  kLast = 0; // when he last played it, dribbling
  kSp = 0; // his pace last frame
  kReq = 0; // the last swing of his playing foot
  kSkip = 0; // footfalls to let go by (in space the ball is knocked a stride further ahead)
  lastTouch: Player | null = null;
  lastHolder: Player | null = null; // Ball.LastHolder
  ignore: Player | null = null; ignoreUntil = 0;
  scissorRoll = -1; // the flight a scissor kick was already rolled for
  crossTarget: THREE.Vector3 | null = null;
  // Ball.IsOnCrossMode / CrossTarget (drag point) / crossHeight — for Ball.CrossModePredicter
  crossMode = false; crossDrag = V(); crossHeight = 0;
  shotBy: Player | null = null;
  rot = new THREE.Quaternion();
  hit(by: Player, vel: THREE.Vector3, t: number) {
    if (this.holder) { this.lastHolder = this.holder; this.holder.holding = false; }
    this.holder = null;
    if (vel.length() < BALL_MIN_HIT && vel.y < 1) vel.setLength(BALL_MIN_HIT);
    this.vel.copy(vel);
    this.lastTouch = by;
    this.crossMode = false;
    this.ignore = by; this.ignoreUntil = t + 0.5; // IGNORE_COLLISION_TIME_FOR_BALL_HITTER (shortened)
  }
  /** Ball.Release: the ball drops where it is */
  release(t: number) {
    const h = this.holder;
    if (!h) return;
    this.lastHolder = h; h.holding = false; h.gkHolding = false;
    this.holder = null; this.vel.set(0, 0, 0); this.pos.y = BALL_R;
    this.ignore = h; this.ignoreUntil = t + 1; // IgnoreCollisionTemporary
  }
  // posts, crossbar and net are solid: the ball rebounds off the frame, dies in the net, and a ball going wide
  // stays outside the side netting
  goalFrame(prev: THREE.Vector3) {
    const p = this.pos, v = this.vel, R = BALL_R;
    for (const gx of [GOAL_X0, GOAL_X1]) {
      const out = gx === GOAL_X0 ? -1 : 1;
      if (Math.abs(p.x - gx) > NET_D + 1 && Math.abs(prev.x - gx) > NET_D + 1) continue;
      // posts (vertical cylinders)
      for (const pz of [GOAL_MID - POST_Z, GOAL_MID + POST_Z]) {
        if (p.y > BAR_Y + POST_R + R) continue;
        const n = V(p.x - gx, 0, p.z - pz), d = n.length();
        if (d < POST_R + R && d > 1e-4) {
          n.divideScalar(d); p.addScaledVector(n, POST_R + R - d);
          const vn = v.dot(n); if (vn < 0) { sfx("BallHitTheWoodWork", 0.0275 * -vn * 0.75 * 2.5, p); v.addScaledVector(n, -1.6 * vn); }
          this.hitFrame = true;
        }
      }
      // crossbar (cylinder along z)
      if (Math.abs(p.z - GOAL_MID) < POST_Z) {
        const n = V(p.x - gx, p.y - BAR_Y, 0), d = n.length();
        if (d < POST_R + R && d > 1e-4) {
          n.divideScalar(d); p.addScaledVector(n, POST_R + R - d);
          const vn = v.dot(n); if (vn < 0) { sfx("BallHitTheWoodWork", 0.0275 * -vn * 0.75 * 2.5, p); v.addScaledVector(n, -1.6 * vn); }
          this.hitFrame = true;
        }
      }
      const depth = (p.x - gx) * out; // > 0 behind the goal line
      if (depth <= 0 && !((prev.x - gx) * out > 0 && Math.abs(prev.z - GOAL_MID) < POST_Z && prev.y < NET_H)) continue;
      const wasIn = (prev.x - gx) * out > 0 && Math.abs(prev.z - GOAL_MID) < POST_Z && prev.y < NET_H + 0.1;
      const crossing = (prev.x - gx) * out <= 0;
      const inMouth = Math.abs(p.z - GOAL_MID) < POST_Z - POST_R && p.y < BAR_Y - POST_R;
      if (wasIn || (crossing && inMouth)) {
        // inside the goal: the net catches it (back, sides, roof)
        const lim = GOAL_MID + Math.sign(p.z - GOAL_MID) * (POST_Z - POST_R - R);
        if (depth > NET_D - R) { if (Math.abs(v.x) > 2) sfx("BallHitTheGoalNet", Math.abs(v.x) / 20 * 0.75, p); p.x = gx + out * (NET_D - R); v.x *= -0.15; v.z *= 0.4; v.y *= 0.4; }
        if (Math.abs(p.z - GOAL_MID) > POST_Z - POST_R - R) { p.z = lim; v.z *= -0.15; v.x *= 0.5; }
        if (p.y > NET_H - R) { p.y = NET_H - R; v.y = Math.min(0, v.y) * 0.2; v.x *= 0.5; }
        // the net swallows it: it never rolls back out over the line
        if ((p.x - gx) * out < R) { p.x = gx + out * R; v.x = Math.abs(v.x) * out * 0.2; }
      } else if (depth < NET_D + R && p.y < NET_H + R) {
        // outside the goal, behind the line: side netting / roof stop it from entering
        const pz = Math.abs(prev.z - GOAL_MID), nz = Math.abs(p.z - GOAL_MID);
        if (pz >= POST_Z && nz < POST_Z + R) { sfx("BallOutByTheNet", 0.0275 * v.length() * 0.75 * 2, p); p.z = GOAL_MID + Math.sign(prev.z - GOAL_MID) * (POST_Z + R); v.z *= -0.15; v.x *= 0.5; }
        else if (prev.y >= NET_H && p.y < NET_H + R && nz < POST_Z) { sfx("BallOutByTheNet", 0.0275 * v.length() * 0.75 * 2, p); p.y = NET_H + R; v.y = Math.abs(v.y) * 0.2; v.x *= 0.6; }
      }
    }
  }
  hitFrame = false;
  // Ball.Predicter (simplified): where the ball will be in `s` seconds
  predict(s: number) {
    if (this.holder) return this.holder.pos.clone().addScaledVector(this.holder.vel, s);
    const p = this.pos.clone();
    const v = this.vel.clone();
    const step = 0.05;
    for (let t = 0; t < s; t += step) {
      v.y -= GRAVITY * step;
      p.addScaledVector(v, step);
      if (p.y < BALL_R) { p.y = BALL_R; v.y = Math.abs(v.y) * 0.5; v.x *= 0.9; v.z *= 0.9; }
      if (p.y <= BALL_R + 0.01) { v.x *= 1 - 0.45 * step; v.z *= 1 - 0.45 * step; }
    }
    return p;
  }
  update(dt: number) {
    if (this.holder) return;
    this.vel.y -= GRAVITY * dt;
    this.vel.multiplyScalar(1 - 0.1 * dt); // rigidbody drag 0.1
    const prev = this.pos.clone();
    this.pos.addScaledVector(this.vel, dt);
    this.goalFrame(prev);
    if (this.pos.y < BALL_R) {
      this.pos.y = BALL_R;
      if (this.vel.y < -0.6) { this.vel.y = -this.vel.y * 0.55; this.vel.x *= 0.92; this.vel.z *= 0.92; this.crossMode = false; } // bounciness avg(1,0.25); Ball.OnCollisionEnter ends the cross mode
      else this.vel.y = 0;
    }
    if (this.pos.y <= BALL_R + 0.01) {
      // rolling resistance (FieldPhysic friction)
      const k = Math.max(0, 1 - 0.45 * dt);
      this.vel.x *= k; this.vel.z *= k;
    }
    const sp = flat(this.vel).length();
    if (sp > 0.01) {
      const axis = V(this.vel.z, 0, -this.vel.x).normalize();
      this.rot.premultiply(new THREE.Quaternion().setFromAxisAngle(axis, (sp * dt) / BALL_R));
    }
  }
}

export type Phase = "intro" | "kickoff" | "playing" | "goal" | "throwin" | "goalkick" | "corner" | "fulltime";
export interface MatchEvent { type: string; text: string; t: number }
export interface MatchInput { x: number; z: number; pass: boolean; shoot: boolean; through: boolean; lob: boolean; sprint: boolean; switch: boolean; tackle: boolean; slide: boolean; press: boolean; power: number; contain: boolean }

export class Match {
  teams: [Team, Team];
  ball = new Ball();
  minutes = 0;
  time = 0;
  dt = 1 / 30;
  phase: Phase = "intro";
  phaseT = 0;
  setPiece: { team: Team; spot: THREE.Vector3; taker: Player | null } | null = null;
  kickoffTeam: 0 | 1 = 0;
  referees: Player[] = [];
  events: MatchEvent[] = [];
  lastScorer: Player | null = null;
  possession: Team | null = null;
  userTeam: Team | null = null;
  userPlayer: Player | null = null;
  input: MatchInput = { x: 0, z: 0, pass: false, shoot: false, through: false, lob: false, sprint: false, switch: false, tackle: false, slide: false, press: false, power: 1, contain: false };
  stats = { shots: [0, 0], passes: [0, 0], poss: [0, 0], tackles: [0, 0], slides: [0, 0], crosses: [0, 0] };
  // user control state (InputTackleBehaviour / second-man press)
  userTackleUntil = 0;
  pressMate: Player | null = null;
  /** measurement hook: called when CrossingBehaviour crosses (crosser, target) */
  onCross: ((p: Player, target: Player) => void) | null = null;

  constructor(public data: any, homeIdx: number, awayIdx: number) {
    const mk = (side: 0 | 1, td: any) => {
      const t = new Team(side, td);
      const form: string[] = data.formations[td.formation];
      td.players.forEach((pd: PlayerData, i: number) => t.players.push(new Player(t, i, form[i] || "CM", pd, i === 0 ? 1 : i + 1)));
      return t;
    };
    this.teams = [mk(0, data.teams[homeIdx]), mk(1, data.teams[awayIdx])];
    for (const t of this.teams) for (const p of t.players) p.behaviours = makeBehaviours(p.role);
    const ref = (n: string) => { const p = new Player(null, -1, "REF", { ...data.teams[0].players[5], Name: n, topSpeed: 75, acceleration: 75, agility: 70 }, 0); p.isReferee = true; return p; };
    this.referees = [ref("Referee"), ref("Linesman 1"), ref("Linesman 2")];
    this.placeKickoff(0, true);
  }
  get allPlayers() { return [...this.teams[0].players, ...this.teams[1].players]; }
  log(type: string, text: string) { this.events.push({ type, text, t: this.time }); if (this.events.length > 20) this.events.shift(); }
  opp(t: Team) { return this.teams[1 - t.side]; }

  // --------------------------------------------------------------- formations
  // formal spot (used by the goal celebration walk-back)
  formal(p: Player) {
    const f = this.data.formal[p.role] || [0.5, 0.5];
    let h = f[0], v = f[1];
    h = clamp(h + 0.25 * (h - 0.5), 0, 1);
    const t = p.team!;
    const x = t.ownGoalX + t.attackDir * v * FIELD_X;
    const w = 6 + h * (FIELD_Z - 12);
    const z = t.side === 0 ? w : FIELD_Z - w;
    return V(x, 0, z);
  }
  /** Set-piece positioning: PlayerBase.GetFieldPosition with the team behaviour of the situation
   *  (MatchManager.Foul reOrderTeam: throw-ins → TeamThrowIn/OpponentThrowIn, goal kicks → WaitingFor(Team|Opponent)GK). */
  fieldPosition(p: Player) {
    const t = p.team!;
    const sp = this.setPiece, ours = sp?.team === t;
    let tb = t.behaviour;
    if (this.phase === "throwin") tb = ours ? TB.TeamThrowIn : TB.OpponentThrowIn;
    else if (this.phase === "goalkick") tb = ours ? TB.WaitingForTeamGK : TB.WaitingForOpponentGK;
    else if (sp && this.phase !== "playing") tb = ours ? TB.Attacking : TB.Defending;
    return AI.getFieldPosition(this, p, ours, tb, this.ball.pos, null);
  }
  offsideLine(def: Team) { return def.ownLine; }

  placeKickoff(side: 0 | 1, instant: boolean) {
    // GameTeam.PrePositionForOffensiveKickOff / PrePositionDefensiveKickOff: players ordered by their formal
    // VerticalPlacement take the KickOffPositioning(_Starter).asset slots ordered the same way
    // (FieldPositionUtility.PositionToVector3: x = V·fieldEndX, z = H·fieldEndY, team 2 reversed)
    this.kickoffTeam = side;
    for (const t of this.teams) {
      const table = (t.side === side ? KICKOFF_STARTER : KICKOFF_DEFENSIVE).slice().sort((a, b) => a[1] - b[1]);
      const ps = t.players.slice().sort((a, b) => (this.data.formal[a.role]?.[1] ?? 0.5) - (this.data.formal[b.role]?.[1] ?? 0.5));
      ps.forEach((p, i) => {
        const [h, v] = table[Math.min(i, table.length - 1)];
        let x = FIELD_X * v, z = FIELD_Z * h;
        if (t.side === 1) { x = FIELD_X - x; z = FIELD_Z - z; }
        const target = V(x, 0, z);
        // the keeper starts on his line (where GKShield puts him with the ball at the centre spot) — from the table's
        // 6 m slot he backpedalled 5 m after every kick-off, which looked like sliding
        if (p.isGK) target.set(t.ownGoalX + t.attackDir * 1.0, 0, GOAL_MID);
        p.tactical.copy(target);
        if (instant) { p.pos.copy(target); p.dir.copy(V(FIELD_X / 2, 0, FIELD_Z / 2).sub(target).setY(0).normalize()); }
        this.resetPlayer(p);
      });
    }
    // KickOffPlayer: the starter's closest outfield man steps up to the ball (offset Vector3.forward)
    const kt = this.teams[side];
    const c = V(FIELD_X / 2, 0, FIELD_Z / 2);
    const taker = kt.players.filter((p) => !p.isGK).sort((a, b) => a.tactical.distanceTo(c) - b.tactical.distanceTo(c))[0];
    taker.tactical.copy(c).add(V(0, 0, kt.side === 0 ? 1 : -1));
    if (instant) { taker.pos.copy(taker.tactical); taker.dir.set(0, 0, kt.side === 0 ? -1 : 1); }
    this.ball.holder = null; this.ball.pos.set(FIELD_X / 2, BALL_R, FIELD_Z / 2); this.ball.vel.set(0, 0, 0);
    this.ball.lastHolder = null; this.ball.crossMode = false; // Ball.ResetBall
    this.setPiece = { team: kt, spot: c, taker };
    this.phase = "kickoff"; this.phaseT = this.time;
  }
  /** a player teleported for a restart: no action, dive slide, pending follow-up or AI state survives it */
  resetPlayer(p: Player) {
    p.holding = false; p.gkHolding = false; p.action = null; p.actionUntil = 0; p.hitAt = 0; p.onHit = null;
    p.actionMove.set(0, 0, 0); p.moveUntil = 0; p.after = null; p.gkPlan = null; p.disabledUntil = 0;
    p.moveSpeed = 0; p.targetMoveSpeed = 0; p.vel.set(0, 0, 0);
    p.activeB = null; p.nextB = 0; p.caughtInOffside = false; p.passingTarget = null;
    for (const b of p.behaviours) b.force = false;
  }

  // ------------------------------------------------------------------- update
  update(dt: number) {
    dt = Math.min(dt, 1 / 20);
    this.dt = dt;
    this.time += dt;
    const t = this.time;
    sfxNow = t;
    const ball = this.ball;
    if (this.phase === "intro") { if (t > 1.5) this.placeKickoff(0, true); this.updateBodies(dt); return; }
    if (this.phase === "fulltime") { for (const p of this.allPlayers) p.stop(); this.updateBodies(dt); ball.update(dt); return; }
    if (this.phase === "playing") {
      if (this.minutes < 90) this.minutes = Math.min(90, this.minutes + dt * MATCH_SPEED);
      else {
        const s = FIELD_X / 2.25;
        if (ball.pos.x > s && ball.pos.x < FIELD_X - s) {
          this.phase = "fulltime"; this.phaseT = t;
          this.log("whistle", "Финальный свисток"); sfx("RefereeLastWhistle", 0.6);
        }
      }
    }
    if (ball.holder) this.possession = ball.holder.team;
    if (this.possession) this.stats.poss[this.possession.side] += dt;
    AI.teamStates(this);

    if (this.phase === "goal") {
      if (t - this.phaseT > (has("Player_Celebration_01") ? 7 : 5)) this.placeKickoff((1 - this.lastScorer!.team!.side) as 0 | 1, true);
      else this.celebrate(dt);
    } else if (this.phase === "kickoff" || this.phase === "throwin" || this.phase === "goalkick" || this.phase === "corner") {
      this.setPieceLogic();
    } else if (this.phase === "playing") {
      // MatchManager.LateUpdate → GameTeam.Behave → PlayerBase.ProcessBehaviours
      for (const team of this.teams) for (const p of team.players) this.behave(p);
    }
    this.referee();
    this.updateBodies(dt);
    // animation hit events (PlayerBase.BallHitEvent)
    for (const p of this.allPlayers) if (p.onHit && p.hitAt && t >= p.hitAt) { const f = p.onHit; p.onHit = null; p.hitAt = 0; f(); }
    // ball
    if (ball.holder) {
      const h = ball.holder;
      const fw = h.dir.clone();
      const sp = h.vel.length();
      if (ball.kHolder !== h) { ball.kHolder = h; ball.kLast = t - 0.3; ball.kSkip = 0; h.footTouch = null; }
      if (!h.gkHolding) this.dribble(h, fw, sp, dt);
      else {
        ball.kg = 0; ball.kv = 0;
        const target = h.pos.clone().addScaledVector(fw, 0.35);
        target.y = 1.05;
        if (h.handBall) target.copy(h.handBall);
        ball.vel.copy(target).sub(ball.pos).divideScalar(Math.max(dt, 1e-3));
        ball.pos.lerp(target, h.handBall ? 1 : Math.min(1, dt * 10));
      }
    } else { ball.update(dt); this.bodyBounce(); }
    if (this.phase === "playing") { this.scissors(); this.receiveAhead(); this.touches(); this.struggle(); this.checkOut(); }
  }

  /** Dribbling (the Хрюкбол model, EA FC / PES): the ball is a free ball rolling on the grass. It is played only when
   *  his foot swings through it in the picture (main.ts reports that frame), knocked to where his foot will be at the
   *  next touch — so it leaves his boot, rolls a little ahead, slows, and he meets it again with the same foot. In
   *  open space at a run it goes a stride further and one footfall goes by without a touch. A change of direction
   *  is played at once (a cut); a ball he has outrun is played on from under him. */
  dribble(h: Player, fw: THREE.Vector3, sp: number, dt: number) {
    const ball = this.ball, t = this.time;
    const K = 1.15; // a rolling ball's slowing on grass (1/s)
    const FOOT_LEAD = 0.42;
    ball.pos.y = BALL_R; ball.vel.y = 0;
    const prev = ball.pos.clone();
    const rel = ball.pos.clone().sub(h.pos).setY(0);
    const ahead = rel.dot(fw), across = Math.abs(rel.x * fw.z - rel.z * fw.x), gap = rel.length();
    const req = h.footTouch; h.footTouch = null;
    const spPrev = ball.kSp; ball.kSp = sp;
    const halt = sp < 0.6 || (!!h.action && t < h.actionUntil);
    if (halt) {
      // he stands over it or shapes to play it: the ball is stopped (a sole on it)
      // (it rolls to a stop — never slides back to him; the take he plays walks him onto it)
      const acting = !!h.action && t < h.actionUntil;
      ball.vel.multiplyScalar(Math.exp(-(acting ? 8 : 5) * dt));
      ball.pos.addScaledVector(ball.vel, dt);
      // shaping to pass or shoot: he steps in to it, so the swinging boot meets the ball on the take's hit frame
      if (acting && h.onHit && h.hitAt > t) {
        const to = ball.pos.clone().sub(h.pos).setY(0), dist = to.length();
        if (dist > 0.5 && dist < 2.2) {
          const want = to.clone().setLength(dist - 0.5);
          h.pos.addScaledVector(want, Math.min(1, dt / Math.max(dt, h.hitAt - t)));
        }
      }
    } else {
      const bs = ball.vel.length();
      const travel = bs > 0.5 ? ball.vel.clone().divideScalar(bs) : fw;
      let push = -1; // seconds to his next touch, or -1: no touch now
      let per = req ? req.period : 0.6;
      if (req) {
        // his stride's real period: the time between two swings of that foot (the take's own length is only a guess)
        if (t - ball.kReq > 0.22 && t - ball.kReq < 1.2) per = t - ball.kReq;
        ball.kReq = t;
      }
      if (req) {
        if (ball.kSkip > 0) ball.kSkip--;
        else if (Math.hypot(ball.pos.x - req.x, ball.pos.z - req.z) < 0.8 || (ahead > -0.3 && ahead < 0.95 && across < 0.6)) {
          const open = sp > 4 && this.openRoad(h, 8);
          push = clamp(per, 0.25, 1.1) * (open ? 2 : 1);
          ball.kSkip = open ? 1 : 0;
        }
      }
      // he turns with it: the ball near him going another way is played the new way at once
      if (push < 0 && gap < 1.3 && travel.dot(fw) < 0.8 && t - ball.kLast > 0.25) push = 0.32;
      // he has caught it up: played on from under him
      if (push < 0 && ahead < 0.2 && gap < 1.2 && t - ball.kLast > 0.25) push = 0.45;
      // no picture (headless) or a take without a clear touch: he plays it himself now and then
      if (push < 0 && t - ball.kLast > 1.0 && gap < 1.6) push = 0.6;
      if (push > 0) {
        ball.kLast = t;
        // it arrives at his foot (where the take has it at the contact frame) on his next touch — with the pace he
        // is gathering, so he neither runs over it nor leaves it rolling away from the boot
        const foot = req ? clamp(req.reach, 0.3, 0.75) : FOOT_LEAD;
        const acc = clamp((sp - spPrev) / Math.max(dt, 1e-3), 0, 6);
        const tgt = h.pos.clone().addScaledVector(fw, sp * push + Math.min(0.25, 0.25 * acc * push * push) + foot + 0.06).setY(BALL_R);
        const d = tgt.clone().sub(ball.pos).setY(0), len = d.length();
        const v0 = Math.min(16, (len * K) / (1 - Math.exp(-K * push)));
        ball.vel.copy(len > 1e-4 ? d.divideScalar(len) : fw).multiplyScalar(v0).setY(0);
        sfx("PlayerControlBall", Math.min(0.35, 0.05 + v0 * 0.03), h.pos);
      }
      ball.vel.multiplyScalar(Math.exp(-K * dt));
      ball.pos.addScaledVector(ball.vel, dt);
    }
    // never inside his body, never lost
    const r2 = ball.pos.clone().sub(h.pos).setY(0), a2 = r2.dot(fw), c2 = Math.abs(r2.x * fw.z - r2.z * fw.x);
    if (a2 > -0.2 && a2 < 0.24 && c2 < 0.22) ball.pos.addScaledVector(fw, 0.24 - a2);
    if (r2.length() > 3.2) { ball.pos.copy(h.pos).addScaledVector(fw, FOOT_LEAD); ball.vel.copy(h.vel).setY(0); }
    ball.pos.y = BALL_R;
    // spin from its real roll over the grass
    const d = ball.pos.clone().sub(prev).setY(0), len = d.length();
    if (len > 1e-5 && len < 1) ball.rot.premultiply(new THREE.Quaternion().setFromAxisAngle(V(d.z, 0, -d.x).normalize(), len / BALL_R));
  }

  updateBodies(dt: number) {
    // owner's request: with open grass ahead the man on the ball goes at full speed (knocks it on and runs onto it)
    // instead of the original's careful Normal-pace carry
    const h = this.ball.holder;
    for (const p of this.allPlayers) if (p !== h) { p.burst = false; p.burstUntil = 0; }
    if (h && !h.isGK && !h.gkHolding && this.phase === "playing" && h.team !== this.userTeam && h.targetMoveSpeed > 0.3) {
      const fwd = h.moveDir.x * h.team!.attackDir > 0.3;
      if (!h.burst && fwd && this.openRoad(h, 10)) { h.burst = true; h.burstUntil = this.time + 1.5; }
      // keep going while it is still clear right in front of him (or for the first 1.5 s)
      if (h.burst && (!fwd || (this.time > h.burstUntil && !this.openRoad(h, 3.5)))) h.burst = false;
      if (h.burst) h.targetMoveSpeed = 1;
    } else if (h) h.burst = false;
    // and the defenders can run him down: the two nearest opponents going for the ball, and anyone chasing or
    // tackling him, sprint at the same top pace while he is on a burst
    for (const p of this.allPlayers) p.chaseSprint = false;
    if (h && h.burst) {
      const opps = this.opp(h.team!).players.filter((o) => !o.isGK && o.pos.distanceTo(h.pos) < 25);
      const near = opps.slice().sort((a, b) => a.pos.distanceTo(h.pos) - b.pos.distanceTo(h.pos)).slice(0, 2);
      for (const o of opps) if (near.includes(o) || /Chasing|Tackle|MarkTheLastGuy/.test(o.active)) { o.chaseSprint = true; if (o.targetMoveSpeed > 0.3) o.targetMoveSpeed = 1; }
    }
    for (const p of [...this.allPlayers, ...this.referees]) p.processMovement(dt, this.time);
    // owner's rule: nobody leaves the marked pitch — outfield players stay on or inside the lines (a throw-in or corner
    // taker stands on the line), the keepers a little inside (never behind the goal line)
    for (const p of this.allPlayers) {
      if (p.isGK) { p.pos.x = clamp(p.pos.x, GOAL_X0 + 0.25, GOAL_X1 - 0.25); p.pos.z = clamp(p.pos.z, 0.3, FIELD_Z - 0.3); }
      else {
        // except the taker of a throw-in / corner, who by the laws stands just behind the line
        const e = this.setPiece?.taker === p && this.phase !== "playing" && this.phase !== "kickoff" ? 0.7 : 0;
        p.pos.x = clamp(p.pos.x, -e, FIELD_X + e); p.pos.z = clamp(p.pos.z, -e, FIELD_Z + e);
      }
    }
    // simple avoidance (Players/Avoidance.cs)
    const all = this.allPlayers;
    for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
      const a = all[i], b = all[j];
      const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < 0.49 && d2 > 1e-6) {
        const d = Math.sqrt(d2), push = (0.7 - d) / 2;
        a.pos.x -= (dx / d) * push; a.pos.z -= (dz / d) * push;
        b.pos.x += (dx / d) * push; b.pos.z += (dz / d) * push;
      }
    }
  }

  // ---------------------------------------------------------------- behaviours
  /** PlayerBase.ProcessBehaviours */
  behave(p: Player) {
    const t = this.time;
    if (p.busy(t)) return; // !IsPhysicsEnabled / ballHitAnimationEvent != None
    if (this.userPlayer === p) return this.userBehave(p); // InputBlockRestBehaviour: no AI for the user's man
    p.sprint = false;
    AI.processBehaviours(this, p);
    if (!(p.activeB instanceof TryToTackleBehaviour)) p.jockey = false;
  }

  /** Players/InputBehaviours/*.cs for the user-controlled player */
  userBehave(p: Player) {
    const inp = this.input, t = this.time, ball = this.ball, team = p.team!;
    p.sprint = !!inp.sprint;
    const dir = V(inp.x, 0, inp.z);
    const stick = dir.lengthSq() > 0.04;
    if (stick) { p.moveDir.copy(dir.normalize()); p.targetMoveSpeed = 1; p.lookDir = null; }
    else p.stop();
    // second-man press (held): the nearest AI team-mate goes for the holder (TryToTackleBehaviour)
    const h = ball.holder;
    this.pressMate = inp.press && h && h.team !== team
      ? team.players.filter((m) => m !== p && !m.isGK).sort((a, b) => a.pos.distanceTo(h.pos) - b.pos.distanceTo(h.pos))[0] ?? null
      : null;
    if (h === p) {
      inp.tackle = inp.slide = false; this.userTackleUntil = 0;
      const aim = stick ? dir.clone() : p.dir.clone();
      if (inp.shoot) { // InputShootBehaviour
        inp.shoot = false;
        const [point, free] = AI.shootingPoint(this, p);
        const vel = AI.shootingVector(this, p, point).multiplyScalar(ES.shootPowerModByAngleFree(free) * lerp(0.7, 1.15, (inp.power - 0.25) / 0.75));
        this.shoot(p, 0, inp.power, vel);
      } else if (inp.pass || inp.through || inp.lob) { // AbstractInputPassBehaviour (Short / Throught / Long)
        const type = inp.lob ? PT.Long : inp.through ? PT.Through : PT.Short;
        inp.pass = inp.through = inp.lob = false;
        const tg = AI.inputPassTarget(this, p, aim, type);
        if (tg) AI.doPass(this, p, { ...tg, type: tg.type === PT.Through ? PT.Short : tg.type });
        else { // nobody in that direction: play it into space along the stick
          const to = flat(p.pos).addScaledVector(flat(aim).normalize(), (type === PT.Long ? 25 : 14) * lerp(0.6, 1.35, clamp((inp.power - 0.25) / 0.75, 0, 1)));
          to.x = clamp(to.x, 1, FIELD_X - 1); to.z = clamp(to.z, 1, FIELD_Z - 1);
          this.pass(p, to, type === PT.Long);
        }
      }
      return;
    }
    inp.pass = inp.through = inp.lob = inp.shoot = false;
    // FIFA «Прессинг» (contain, held): he jockeys goal-side of the man on the ball, ~1.6 m off, facing him; the stick
    // steers him sideways at jockeying pace
    if (inp.contain && h && h.team !== team && !h.gkHolding && t >= this.userTackleUntil) {
      p.jockey = true;
      const toGoal = V(team.ownGoalX, 0, GOAL_MID).sub(flat(h.pos)).setY(0).normalize();
      const spot = flat(h.pos).addScaledVector(toGoal, 1.6).addScaledVector(flat(h.vel), 0.25);
      if (stick) { p.targetMoveSpeed = p.sprint ? 1 : 0.6; p.lookDir = flat(h.pos).sub(flat(p.pos)); }
      else p.moveTo(spot, p.pos.distanceTo(spot) > 4 ? 1 : 0.6, h.pos, 0.3);
    } else p.jockey = false;
    // InputTackleBehaviour (standing tackle): go for the holder, tackle when he faces us inside TACKLING_DISTANCE/1.5
    if (inp.tackle) { inp.tackle = false; if (team.behaviour !== TB.Attacking) this.userTackleUntil = t + 1.2; }
    if (inp.slide) {
      inp.slide = false;
      if (h && h.team !== team && !h.gkHolding && h.pos.distanceTo(p.pos) < 4) { this.userTackleUntil = 0; this.tackle(p, h, "slide"); return; }
    }
    if (t < this.userTackleUntil) {
      if (h && h.team === team) { this.userTackleUntil = 0; return; }
      let target: THREE.Vector3;
      if (h) {
        const hd = AI.mdir(h).normalize();
        const dot = hd.dot(flat(h.pos).sub(flat(p.pos)).normalize());
        target = AI.predicter(p, h.pos, h.vel);
        if ((dot < -0.25 && flat(target).distanceTo(flat(p.pos)) < 2 / 1.5) || h.pos.distanceTo(p.pos) < 1.1) {
          this.userTackleUntil = 0; this.tackle(p, h, "stand"); return;
        }
      } else target = AI.ballPosition(this, p, 0);
      if (!stick) { AI.go(this, p, AI.avoidMarkers(this, p, team.players, target, 3), true, MT.Best); }
      return;
    }
    // auto chase when idle
    if (!stick && !ball.holder) p.moveTo(ball.predict(0.3), 1, ball.pos);
  }

  inBox(team: Team, v: THREE.Vector3) { return Math.abs(v.x - team.ownGoalX) < 13 && Math.abs(v.z - GOAL_MID) < 16; }
  /** kept for main.ts: no outfield opponent in a corridor ahead (towards goal) */
  openRoad(p: Player, len = 7) {
    const team = p.team!;
    const dir = V(team.targetGoalX, 0, GOAL_MID).sub(flat(p.pos)).normalize();
    for (const o of this.opp(team).players) {
      if (o.isGK) continue;
      const ap = flat(o.pos).sub(flat(p.pos)), proj = ap.dot(dir);
      if (proj < -0.5 || proj > len) continue;
      if (ap.addScaledVector(dir, -proj).length() < 2.6 + proj * 0.3) return false;
    }
    return true;
  }
  pressure(p: Player, r = 3) {
    let n = 0, min = 99;
    for (const o of this.opp(p.team!).players) { const d = o.pos.distanceTo(p.pos); if (d < r) n++; min = Math.min(min, d); }
    return { n, min };
  }
  laneClear(from: THREE.Vector3, to: THREE.Vector3, team: Team, width = 1.4) {
    const ab = flat(to).sub(flat(from)); const L = ab.length(); ab.normalize();
    for (const o of this.opp(team).players) {
      const ap = flat(o.pos).sub(flat(from));
      const proj = ap.dot(ab);
      if (proj < 0.5 || proj > L) continue;
      const perp = ap.addScaledVector(ab, -proj).length();
      if (perp < width + proj * 0.06) return false;
    }
    return true;
  }
  /** header direction helper (kept for the header contact): the most open team-mate ahead */
  bestPass(p: Player, prefDir?: THREE.Vector3, force = false) {
    const team = p.team!;
    let best: any = null;
    for (const m of team.players) {
      if (m === p) continue;
      const lead = m.pos.clone().addScaledVector(m.vel, 0.6);
      const d = lead.distanceTo(p.pos);
      if (d < 3 || d > 45) continue;
      const fwd = (lead.x - p.pos.x) * team.attackDir;
      if (fwd < -25) continue;
      const long = d > 22;
      const clear = this.laneClear(p.pos, lead, team) || long;
      if (!clear && !force) continue;
      const open = this.pressure(m, 4).min;
      let score = fwd * 0.08 + Math.min(open, 6) * 0.25 - d * 0.03 + (clear ? 0.5 : -1.5) + rnd(0, 0.4);
      if (m.isGK) score -= 5;
      if (long) score -= 0.6;
      if (prefDir) { const a = flat(lead).sub(flat(p.pos)).normalize().dot(flat(prefDir).normalize()); score += a * (force ? 4 : 1); }
      if (!best || score > best.score) best = { m, target: lead, score, long, fwd };
    }
    return best;
  }
  pass(p: Player, target: THREE.Vector3, long: boolean, cross = false) {
    const team = p.team!;
    const t = this.time;
    const clip = long || cross ? "Strike" : "Pass";
    const foot = footFor(p, target);
    p.lookDir = flat(target).sub(flat(p.pos));
    p.dir.copy(p.lookDir.clone().normalize());
    const dist = flat(target).distanceTo(flat(p.pos));
    const aa = `Player_GPass_P${long || cross ? 3 : dist > 17 ? 2 : 1}_${foot}`;
    const go = (f: () => void) => {
      if (!has(aa)) return p.play(clip, t, clip === "Pass" ? 0.55 : 0.58, clip === "Pass" ? 0.42 : 0.38, f);
      const c = CLIP[aa], hit = foot === "R" ? c.rf : c.lf;
      p.act(aa, t, { hit, onHit: f, cut: Math.min(c.dur, hit + 0.45), speed: hit > 0.5 ? hit / 0.5 : 1 });
    };
    go(() => {
      if (this.ball.holder !== p) return;
      const from = this.ball.pos.clone();
      const d = flat(target).distanceTo(flat(from));
      let vel: THREE.Vector3;
      if (long || cross) {
        const ang = cross ? CrossHeightByDistance(d) * 1.1 : PassHeightByDistance(d) * 2.2;
        vel = ballistic(from, V(target.x, 0.3, target.z), clamp(ang, 12, 40));
      } else {
        // ground pass: speed so it arrives with the receiver (PassingPlayerVelocityModifier)
        const sp = clamp(4 + d * 0.42 + (p.data.passing - 70) * 0.03, 7.5, 17);
        vel = flat(target).sub(flat(from)).setLength(sp);
        vel.y = 0.15;
      }
      // direction error by skill (Ball.GetDirectionError)
      const err = THREE.MathUtils.degToRad(rnd(-1, 1) * (100 - (long ? p.data.longBall : p.data.passing)) * 0.12);
      vel.applyAxisAngle(V(0, 1, 0), err);
      this.ball.hit(p, vel, this.time);
      sfx(cross || long ? "PlayerCross" : "PlayerPass", 0.0275 * vel.length() * 1.6, p.pos);
      this.ball.crossTarget = cross ? target.clone() : null;
      if (long || cross) { // Ball.Cross: IsOnCrossMode, CrossTarget = TargetPointForDrag (dragMinusPerDistance 0.25)
        const b = this.ball, dd = flat(target).sub(flat(p.pos));
        b.crossMode = true; b.crossHeight = vel.y;
        b.crossDrag.copy(flat(target)).addScaledVector(dd, -0.25);
      }
      this.stats.passes[team.side]++;
      AI.afterBallHit(this, p, team, !(long || cross));
    });
  }
  /** Shot (kept animation); vel = PlayerBase.Shoot target velocity from the AI / input port, aimZ/power for callers
   *  without one (the ?goals demo). */
  shoot(p: Player, aimZ = 0, power = 1, vel?: THREE.Vector3) {
    const team = p.team!;
    const t = this.time;
    const gx = team.targetGoalX;
    const side = aimZ !== 0 ? Math.sign(aimZ) : (p.pos.z > GOAL_MID ? -1 : 1) * (Math.random() < 0.7 ? 1 : -1);
    const tz = GOAL_MID + side * rnd(1.6, 3.2);
    const target = vel ? flat(p.pos).add(flat(vel).setLength(10)) : V(gx, rnd(0.3, 1.9), tz);
    p.lookDir = flat(target).sub(flat(p.pos));
    p.dir.copy(p.lookDir.clone().normalize());
    this.stats.shots[team.side]++;
    this.log("shot", `Удар: ${p.data.Name}`);
    const foot = footFor(p, target);
    // owner: Player_SShoot is the scissor kick (both feet off the ground) — it was played for 30% of shots off the
    // turf, which looks wrong; a shot from the feet is always the instep drive, the scissor take is for volleys
    const aa = `Player_GShoot_${foot}`;
    const fire = (f: () => void) => {
      if (!has(aa)) return p.play("Strike", t, 0.58, 0.36, f);
      const c = CLIP[aa], hit = aa === "Player_SShoot" ? Math.max(c.rf, c.lf) : foot === "R" ? c.rf : c.lf;
      p.act(aa, t, { hit, onHit: f, cut: Math.min(c.dur, hit + 0.55), speed: hit > 0.55 ? hit / 0.55 : 1 });
    };
    fire(() => {
      if (this.ball.holder !== p) return;
      let v: THREE.Vector3;
      if (vel) v = vel.clone();
      else {
        const from = this.ball.pos.clone();
        const d = flat(target).distanceTo(flat(from));
        const pw = (14 + p.data.shootPower * 0.09 + rnd(-1, 1)) * lerp(0.75, 1, power);
        v = target.clone().sub(from).setY(0).setLength(pw);
        const tFly = d / pw;
        v.y = (target.y - from.y + 0.5 * GRAVITY * tFly * tFly) / tFly;
        const err = THREE.MathUtils.degToRad(rnd(-1, 1) * (100 - p.data.shooting) * 0.16);
        v.applyAxisAngle(V(0, 1, 0), err);
        v.y *= rnd(0.9, 1.15);
      }
      this.ball.hit(p, v, this.time);
      sfx("PlayerShoot", 0.0275 * v.length() * 1.6, p.pos);
      this.ball.shotBy = p;
      AI.assignOffsides(this, team, p);
    });
  }
  tackle(p: Player, h: Player, kind?: "stand" | "slide") {
    const t = this.time;
    p.lookDir = flat(h.pos).sub(flat(p.pos)); p.dir.copy(p.lookDir.clone().normalize());
    const dist = flat(h.pos).distanceTo(flat(p.pos));
    const slide = kind ? kind === "slide" : dist > 1.9 || (p.sprint && dist > 1.2 && Math.random() < 0.4);
    const side = footFor(p, h.pos);
    const aa = slide ? `Player_SlideTackle_${side}` : `Player_Tackle_${side}`;
    this.stats.tackles[p.team!.side]++; if (slide) this.stats.slides[p.team!.side]++;
    const doIt = (f: () => void) => {
      if (!has(aa)) { p.actionMove.copy(p.dir).multiplyScalar(3.2); return p.play("Tackling", t, 1.0, 0.3, f); }
      const c = CLIP[aa], hit = clamp(Math.min(c.rf, c.lf), 0.3, 0.6);
      p.actionMove.copy(p.dir).multiplyScalar(Math.max(0, dist - 0.6) / hit);
      p.act(aa, t, { hit, onHit: f });
      if (slide) sfx("PlayerSlideTackle", 0.5, p.pos);
      p.moveUntil = t + hit;
      if (slide && c.endY < 0.55) p.after = () => { if (has("Player_GetUp_FUp")) p.act("Player_GetUp_FUp", this.time); };
    };
    doIt(() => {
      p.actionMove.set(0, 0, 0);
      // TacklingSystem.DoTackle → calculateTackling (TACKLING_DISTANCE 2, keepers holding with protection are immune)
      if (this.ball.holder !== h || h.gkHolding || h.pos.distanceTo(p.pos) > 2.0) { p.disabledUntil = this.time + 1.2; return; }
      const bk = h.data.ballKeeping ?? 70, tk = p.data.tackling;
      if (rnd(bk * 0.5, bk) < rnd(tk / 2 /* EngineSettings.Tackling_Difficulty */, tk)) {
        const v = flat(h.pos).sub(flat(p.pos)).setLength(rnd(3, 5)); v.applyAxisAngle(V(0, 1, 0), rnd(-1, 1)); v.y = 0.8;
        h.holding = false;
        this.ball.hit(p, v, this.time); this.ball.ignore = h; this.ball.ignoreUntil = this.time + 1.2;
        sfx("PlayerTackled", 0.5, h.pos);
        this.knockDown(h);
        h.disabledUntil = Math.max(h.disabledUntil, this.time + 2.25); // TACKLING_RECOVERY_TIME_FOR_TACKLED
      }
      p.disabledUntil = this.time + 1.2; // TACKLING_RECOVERY_TIME_FOR_TACKLER
    });
  }

  /** AA keeper save: pick the take by side/height/reach, time it so the hands meet the ball, decide the outcome. */
  gkDive(p: Player, dz: number, py: number, tLine: number, skill: number) {
    const team = p.team!, t = this.time, ball = this.ball;
    p.dir.set(team.attackDir, 0, 0);
    const lat = Math.abs(dz), right = dz * -team.attackDir > 0, s = right ? "R" : "L";
    const reach = 2.9 * skill;
    const sp = ball.vel.length();
    const catchP = clamp(1.25 - sp / 26 + (p.data.ballControl - 70) * 0.012, 0.1, 0.9);
    let clip: string, plan: "catch" | "parry" | "miss";
    if (lat < 0.8) { plan = Math.random() < catchP + 0.2 ? "catch" : "parry"; clip = py > 1.6 ? (plan === "catch" ? "Goal_CatchBall_UP_Succ" : "Goal_HitBall_UP_Succ") : plan === "catch" ? "Goal_CatchBall_F_Succ" : "Goal_HitBall_F_Succ"; }
    else if (lat > reach || Math.random() > 0.55 + skill * 0.35) { plan = "miss"; clip = py > 1.7 ? `Goal_HitBall_T${s}_Fail` : py < 0.6 ? `Goal_CatchBall_${s}D_Fail` : `Goal_HitBall_${s}_Fail`; }
    else {
      plan = Math.random() < catchP ? "catch" : "parry";
      if (py > 1.7) { plan = "parry"; clip = `Goal_HitBall_T${s}_Succ`; }
      else if (py < 0.6) clip = plan === "catch" ? `Goal_CatchBall_${s}D_Succ` : `Goal_HitBall_${s}_Succ`;
      else clip = plan === "catch" ? `Goal_CatchBall_${s}_Succ` : `Goal_HitBall_${s}_Succ`;
    }
    if (!has(clip)) clip = `Goal_HitBall_${s}_Succ`;
    const c = CLIP[clip];
    const contact = Math.max(0.15, c.hands);
    const speed = clamp(contact / Math.max(0.2, tLine), 0.8, 1.9);
    p.gkPlan = plan;
    p.act(clip, t, { speed });
    // the body travels to the ball line by the contact moment
    const reachDz = clamp(dz, -reach, reach) * (plan === "miss" ? 0.7 : 0.85);
    p.actionMove.set(0, 0, reachDz / (contact / speed));
    p.moveUntil = t + contact / speed;
    p.after = () => {
      p.gkPlan = null;
      if (c.endY > 0.55) return;
      const getUp = p.gkHolding ? `Goal_HoldBall_GetUp_${s}D` : `Goal_GetUp_${s}D`;
      if (has(getUp)) p.act(getUp, this.time);
    };
  }
  knockDown(h: Player) {
    const t = this.time;
    sfx("PlayerDisbalanced", 0.4, h.pos);
    if (!has("Player_FallDownF")) return h.play("Tackled", t, 1.5);
    if (Math.random() < 0.45) return h.act(pick(["Player_LossBalance_F", "Player_LossBalance_B"]), t);
    const back = Math.random() < 0.5;
    h.act(back ? "Player_FallDownB" : "Player_FallDownF", t, { then: () => h.act(back ? "Player_GetUp_FUp" : "Player_GetUp_FDown", this.time) });
  }
  /** PlayerBase.OnCollisionEnter: the holder runs into an opponent's body — strength + ball keeping decide who
   *  loses balance (Struggle: ball released, 1.5 s without physics). */
  struggle() {
    const h = this.ball.holder, t = this.time;
    if (!h || h.isGK || t < h.disabledUntil) { if (h) h.contacts.clear(); return; }
    const now = new Set<Player>();
    for (const o of this.opp(h.team!).players) {
      if (o.isGK || t < o.disabledUntil || o.caughtInOffside) continue;
      if (flat(o.pos).distanceTo(flat(h.pos)) > h.radius + o.radius) continue;
      now.add(o);
      if (h.contacts.has(o) || this.ball.holder !== h) continue;
      const strDiff = clamp(o.data.strength - (h.data.strength + (h.data.ballKeeping ?? 70) * 0.1), 0, 50);
      const loser: Player = rnd(strDiff, 50) > 30 ? h : o;
      if (loser === h) this.ball.release(t);
      loser.disabledUntil = t + 1.5; // STRUGGLE_TIME
      if (!loser.busy(t - 1e-3) || loser.action == null) {
        const clip = pick(["Player_LossBalance_F", "Player_LossBalance_B"]);
        if (has(clip)) loser.act(clip, t);
      }
    }
    h.contacts = now;
  }
  /** the scissor / bicycle kick (AA Player_SShoot): a ball crossed into the box at 1–2 m, to an attacker 6–14 m out —
   *  he times the take so his boot meets the ball at the take's strike frame, back to goal, and volleys it at goal. One
   *  roll per flight of the ball (35%); a header covers the rest. */
  scissors() {
    const ball = this.ball, t = this.time;
    if (ball.holder || ball.pos.y < 0.4 || !ball.lastTouch || !has("Player_SShoot")) return;
    const flight = ball.lastTouch.idx * 1000 + Math.round(ball.vel.x * 7 + ball.vel.z * 3);
    if (ball.scissorRoll === flight || ball.vel.length() < 7) return;
    const team = ball.lastTouch.team!, c = CLIP["Player_SShoot"], hit = Math.max(c.rf, c.lf);
    const pb = ball.predict(hit);
    if (pb.y < 1.0 || pb.y > 2.0) return;
    for (const p of team.players) {
      if (p.isGK || p === ball.lastTouch || p.busy(t) || t < p.disabledUntil) continue;
      const toGoal = Math.hypot(team.targetGoalX - pb.x, GOAL_MID - pb.z);
      if (toGoal < 6 || toGoal > 14 || flat(pb).distanceTo(flat(p.pos)) > 0.9) continue;
      ball.scissorRoll = flight;
      if (Math.random() > 0.35) return;
      p.stop();
      p.dir.copy(flat(p.pos).sub(V(team.targetGoalX, 0, GOAL_MID)).normalize()); // back to goal
      p.lookDir = p.dir.clone();
      p.scissor = true;
      p.act("Player_SShoot", t, { hit, onHit: () => {
        p.scissor = false;
        if (ball.holder || ball.pos.distanceTo(p.pos.clone().setY(1.2)) > 1.6) return; // mistimed: it's gone by
        const aim = V(team.targetGoalX, rnd(0.4, 2.0), GOAL_MID + rnd(-3, 3));
        const v = aim.sub(ball.pos).setLength(rnd(17, 23));
        v.applyAxisAngle(V(0, 1, 0), THREE.MathUtils.degToRad(rnd(-6, 6) * (100 - p.data.shooting) / 30));
        ball.hit(p, v, this.time);
        sfx("PlayerShoot", 0.0275 * v.length() * 1.6, p.pos);
        ball.shotBy = p;
        this.stats.shots[team.side]++;
        this.log("shot", `Удар через себя: ${p.data.Name}`);
        AI.assignOffsides(this, team, p);
      } });
      return;
    }
  }
  /** owner: the first touch was late (the take started when the ball was already at him) and a knee-high ball was
   *  taken on the chest. The trap now starts ~0.3 s early so its contact frame meets the ball, and the take follows the
   *  ball's height at that moment (contact frames measured from the AA takes): chest ≥1.15 m (contact 0.35 s), high
   *  foot / thigh 0.7–1.15 (0.30 s), mid foot 0.35–0.7 (0.33 s), low inside-foot below (0.28 s). */
  receiveAhead() {
    const ball = this.ball, t = this.time;
    if (ball.holder || ball.vel.length() < 5 || ball.vel.length() > 20 || !ball.lastTouch || ball.shotBy) return;
    // only a team-mate's pass, and only the man it is going to (the nearest of his team to where it will be)
    const mates = ball.lastTouch.team!.players;
    for (const p of mates) {
      if (p.isGK || p === ball.lastTouch || p.receiveAt > t - 0.3 || p.busy(t) || t < p.disabledUntil || p.caughtInOffside) continue;
      if ((ball.ignore === p && t < ball.ignoreUntil) || p.vel.length() > 2.2) continue;
      const now = flat(ball.pos).distanceTo(flat(p.pos));
      if (now < 1.0 || now > 8) continue;
      const toMe = flat(p.pos).sub(flat(ball.pos)).normalize();
      if (flat(ball.vel).normalize().dot(toMe) < 0.85) continue; // not coming to him
      const y0 = ball.predict(0.3).y;
      const [clip, lead] = y0 >= 1.15 ? ["Player_ChestStop", 0.35] as const : y0 >= 0.7 ? ["H", 0.3] as const : y0 >= 0.35 ? ["M", 0.33] as const : ["L", 0.28] as const;
      const pb = ball.predict(lead);
      if (pb.y > 1.5) continue; // over his chest — a header or it flies on
      if (flat(pb).distanceTo(flat(p.pos)) > 0.6) continue;
      if (mates.some((o) => o !== p && !o.isGK && flat(o.pos).distanceTo(flat(pb)) < flat(p.pos).distanceTo(flat(pb)))) continue;
      const f = footFor(p, pb);
      const take = clip.length === 1 ? `Player_FootStop_${clip}${f}` : clip;
      if (!has(take)) continue;
      p.stop(); p.moveSpeed = 0; p.vel.set(0, 0, 0);
      p.dir.copy(toMe.negate()); p.lookDir = p.dir.clone();
      p.act(take, t, { cut: take === "Player_ChestStop" ? 1.1 : 0.7 });
      p.receiveAt = t + lead;
    }
  }
  /** owner: a free ball bounces off bodies (Rigidbody vs the player's capsule collider in the original) — a ball
   *  nobody controls (too hot to trap, a man mid-action, a block) no longer passes through him. Capsule 0.1–1.8 m,
   *  radius 0.3 (keeper 0.36 with the arms); it leaves with ~35% of the speed into him, keeps most of the rest. */
  bodyBounce() {
    const ball = this.ball, t = this.time;
    if (ball.holder || this.phase === "goal") return;
    for (const p of this.allPlayers) {
      if (ball.ignore === p && t < ball.ignoreUntil) continue;
      // only a body standing where his position is: a keeper (dives, saves — his own touch logic decides) and anyone in
      // the middle of an action (a slide, a strike, a fall: the body is off his spot) are skipped — an invisible
      // capsule left on the spot used to knock shots sideways on their way in
      if (p.isGK || t < p.actionUntil || p.scissor) continue;
      const r = 0.3 + BALL_R;
      if (ball.pos.y > 1.85 + BALL_R || ball.pos.y < 0) continue;
      const n = V(ball.pos.x - p.pos.x, 0, ball.pos.z - p.pos.z);
      const d = n.length();
      if (d >= r || d < 1e-4) continue;
      n.divideScalar(d);
      const rel = ball.vel.clone().sub(p.vel);
      const vn = rel.dot(n);
      if (vn >= 0) continue; // already leaving him
      // the head is round: a ball dropping on to it also gets an upward push
      if (ball.pos.y > 1.6) { n.y = 0.6; n.normalize(); }
      const vn2 = rel.dot(n);
      ball.vel.addScaledVector(n, -1.35 * vn2);
      ball.vel.x *= 0.85; ball.vel.z *= 0.85;
      ball.pos.x = p.pos.x + n.x / Math.hypot(n.x, n.z) * r; ball.pos.z = p.pos.z + n.z / Math.hypot(n.x, n.z) * r;
      ball.lastTouch = p; ball.crossMode = false;
      ball.ignore = p; ball.ignoreUntil = t + 0.25;
      break;
    }
  }
  // ball touches: control / headers / GK saves (Ball.OnCollision + PlayerBase.OnBallTouch)
  touches() {
    const ball = this.ball, t = this.time;
    if (ball.holder) return;
    let best: Player | null = null, bd = 99;
    for (const p of this.allPlayers) {
      if (ball.ignore === p && t < ball.ignoreUntil) continue;
      if (p.caughtInOffside) continue; // Ball.CheckPlayerTouch
      const ready = p.receiveAt > 0 && t < p.receiveAt + 0.45; // his trap is already on its way (receiveAhead)
      if (!ready && ((t < p.disabledUntil && !p.isGK) || (t < p.actionUntil && !p.isGK))) continue;
      const d = flat(p.pos).distanceTo(flat(ball.pos));
      const reach = p.isGK ? 1.0 : 0.75;
      if (d < reach && ball.pos.y < (p.isGK ? 2.4 : 2.3) && d < bd) { best = p; bd = d; }
    }
    if (!best) return;
    const p = best;
    if (ball.pos.y > 1.25 && !p.isGK) {
      // header (Soccer Header / GroundHeader)
      const team = p.team!;
      const toGoal = V(team.targetGoalX, 1, GOAL_MID).sub(ball.pos);
      const attack = toGoal.length() < 16;
      const dir = attack ? toGoal.setY(0).normalize() : (this.bestPass(p)?.target.clone().sub(p.pos).setY(0).normalize() ?? V(team.attackDir, 0, 0));
      p.dir.copy(dir);
      if (has("Player_HeadHit")) p.act("Player_HeadHit", t, { cut: 0.9 }); else p.play("Header", t, 0.55);
      const v = dir.multiplyScalar(attack ? 11 : 8); v.y = attack ? rnd(-1, 1) : 3;
      ball.hit(p, v, t);
      sfx("PlayerPass", 0.0275 * v.length() * 1.4, p.pos);
      AI.assignOffsides(this, team, p);
      if (attack) { ball.shotBy = p; this.stats.shots[team.side]++; this.log("shot", `Удар головой: ${p.data.Name}`); }
      return;
    }
    // GK.OnBallHold: the keeper secures it (IsGKUntouchable) unless it came from his own team
    const fromMate = !ball.shotBy && ball.lastHolder?.team === p.team && ball.lastTouch?.team === p.team;
    if (p.isGK && this.inBox(p.team!, ball.pos) && ball.pos.y < 2.4 && !fromMate) {
      // GK collects (GK.cs secure area) — catch if slow enough, else parry; a dive already decided it (gkPlan)
      const sp = ball.vel.length();
      const plan = t < p.actionUntil ? p.gkPlan : null;
      if (plan === "miss") return;
      const catchProb = clamp(1.2 - sp / 30 + (p.data.ballControl - 70) * 0.01, 0.2, 0.98);
      if (plan === "catch" || (plan !== "parry" && Math.random() < catchProb)) {
        sfx("GoalKeeperHoldTheBall", Math.min(1, sp / 15) * 0.8, p.pos);
        this.giveBall(p); p.gkHolding = true; p.holding = true;
        AI.onGKSecure(this, p);
        if (!plan) {
          if (has("Goal_CatchBall_F_Succ")) p.act(ball.pos.y > 1.6 ? "Goal_CatchBall_UP_Succ" : "Goal_CatchBall_F_Succ", t, { cut: 1.0 });
          else p.play(ball.pos.y < 0.6 ? "GKBallSave_Low" : "GKIdleHolding", t, 0.6);
          p.actionMove.set(0, 0, 0);
        }
        if (ball.shotBy && ball.shotBy.team !== p.team) { this.log("save", `Сейв: ${p.data.Name}`); if (sp > 12) sfx("CrowdOoh", 0.7); }
        ball.shotBy = null;
      } else {
        const v = ball.vel.clone(); v.x = -v.x * 0.4; v.z += rnd(-4, 4); v.y = Math.abs(v.y) * 0.5 + 2;
        sfx("PlayerShoot", Math.min(1, sp / 20) * 0.6, p.pos);
        ball.hit(p, v, t);
        if (ball.shotBy && ball.shotBy.team !== p.team) { this.log("save", `Отбил: ${p.data.Name}`); sfx("CrowdOoh", 0.85); }
        ball.shotBy = null;
      }
      return;
    }
    if (ball.pos.y > 1.3) return;
    // OnBallTouch: control check by impulse and height
    const impulse = Math.min(8, ball.vel.clone().sub(p.vel).length() * 0.1); // rigidbody mass 0.1
    const max = BallControlDifficultyByImpulse(impulse) * BallControlHeightMul(ball.pos.y);
    if (p.data.ballControl > rnd(max / 2, max) || ball.lastTouch?.team === p.team) {
      const fast = ball.vel.length() > 6, y = ball.pos.y;
      const pre = p.receiveAt > 0 && t < p.receiveAt + 0.45;
      p.receiveAt = 0;
      sfx("PlayerControlBall", Math.min(1, ball.vel.length() / 12) * 0.8, p.pos);
      this.giveBall(p);
      if (pre) return; // the trap started before the ball arrived — it meets the ball now, no second take
      // first touch (AA FootStop/ChestStop) when he receives standing
      if (fast && p.vel.length() < 2.2 && has("Player_ChestStop")) {
        const f = footFor(p, ball.pos);
        const clip = y >= 1.15 ? "Player_ChestStop" : `Player_FootStop_${y >= 0.7 ? "H" : y >= 0.35 ? "M" : "L"}${f}`;
        // the take is started at its contact frame (measured from the AA takes), so the foot / chest is on the ball the
        // moment it arrives instead of the whole trap playing after the ball has already stopped
        const lead = clip === "Player_ChestStop" ? 0.35 : clip.includes("_H") ? 0.3 : clip.includes("_M") ? 0.33 : 0.28;
        if (has(clip)) { p.dir.copy(flat(ball.pos).sub(flat(p.pos)).normalize()); p.act(clip, t - lead, { cut: clip === "Player_ChestStop" ? 1.1 : 0.7 }); }
      }
    } else {
      const v = ball.vel.clone().multiplyScalar(-0.3); v.applyAxisAngle(V(0, 1, 0), rnd(-1.2, 1.2)); v.y = 0.6;
      ball.hit(p, v, t);
      p.disabledUntil = t + 0.4; // BALL_CONTROL_FAIL_DISABLING_TIME
    }
  }
  /** Ball.Hold */
  giveBall(p: Player) {
    const b = this.ball;
    if (b.holder) { b.lastHolder = b.holder; b.holder.holding = false; }
    b.holder = p; p.holding = true; p.holdSince = this.time; b.lastTouch = p; b.vel.set(0, 0, 0); b.crossTarget = null; b.crossMode = false;
    if (b.shotBy && b.shotBy.team !== p.team) b.shotBy = null;
    this.possession = p.team;
    AI.onBallHold(this, p);
  }

  throwGrace = false; // a throw-in starts behind the touchline: not out until it has come in
  checkOut() {
    const b = this.ball.pos;
    if (this.throwGrace) { if (b.z > 0.2 && b.z < FIELD_Z - 0.2) this.throwGrace = false; else if (this.ball.holder || this.ball.vel.lengthSq() > 1) return; }
    const last = this.ball.lastTouch;
    if (b.x < GOAL_X0 || b.x > GOAL_X1) {
      const defTeam = b.x < 0 ? this.teams[0] : this.teams[1];
      const over = b.x < GOAL_X0 - BALL_R || b.x > GOAL_X1 + BALL_R;
      if (Math.abs(b.z - GOAL_MID) < POST_Z - POST_R && b.y < BAR_Y - POST_R) {
        if (!over) return; // on the line, not yet over it
        (globalThis as any).__lastGoalBall = [b.x, b.y, b.z];
        return this.goal(this.opp(defTeam));
      }
      if (this.ball.shotBy) sfx("CrowdOoh", 0.9);
      if (last && last.team === defTeam) {
        const cz = b.z < GOAL_MID ? 0.4 : FIELD_Z - 0.4;
        this.startSetPiece("corner", this.opp(defTeam), V(b.x < 0 ? 0.4 : FIELD_X - 0.4, 0, cz));
        this.log("corner", `Угловой: ${this.opp(defTeam).data.name}`);
      } else {
        this.startSetPiece("goalkick", defTeam, V(defTeam.ownGoalX + defTeam.attackDir * 5.5, 0, GOAL_MID + (b.z < GOAL_MID ? -4 : 4)));
        this.log("goalkick", `Удар от ворот: ${defTeam.data.name}`);
      }
    } else if (b.z < 0 || b.z > FIELD_Z) {
      const team = last ? this.opp(last.team!) : this.teams[0];
      this.startSetPiece("throwin", team, V(clamp(b.x, 1, FIELD_X - 1), 0, b.z < 0 ? -0.3 : FIELD_Z + 0.3));
      this.log("throwin", `Аут: ${team.data.name}`);
    }
  }
  goal(team: Team) {
    team.score++;
    const scorer = this.ball.lastTouch && this.ball.lastTouch.team === team ? this.ball.lastTouch : team.players[10];
    this.lastScorer = scorer;
    this.log("goal", `ГОЛ! ${scorer.data.Name} (${team.data.name})`);
    sfx("CrowdGoal", 1);
    this.phase = "goal"; this.phaseT = this.time;
    this.celebrated.clear();
    this.ball.holder = null;
    for (const p of this.allPlayers) { p.holding = false; p.gkHolding = false; }
  }
  celebrated = new Set<Player>();
  celebrate(_dt: number) {
    // GoalCelebrationScene: scorer runs to the corner flag, teammates follow, others walk back
    const s = this.lastScorer!;
    const t = this.time;
    const flag = V(s.team!.targetGoalX - s.team!.attackDir * 6, 0, s.pos.z > GOAL_MID ? FIELD_Z - 3 : 3);
    const aa = has("Player_Celebration_01");
    const once = (p: Player, clips: string[]) => {
      if (this.celebrated.has(p) || p.busy(t)) return;
      const ok = clips.filter(has);
      if (!ok.length) return;
      // an emotion is played on the spot: drop whatever push the last action (a dive, a tackle) left behind — the beaten
      // keeper used to glide across the box at 5 m/s while playing Goal_Emo_Angry
      this.celebrated.add(p); p.stop(); p.moveSpeed = 0; p.vel.set(0, 0, 0); p.actionMove.set(0, 0, 0); p.moveUntil = 0; p.act(pick(ok), t);
    };
    for (const p of this.allPlayers) {
      if (p === s) {
        const there = this.celebrated.has(p) || p.moveTo(flag, 1);
        if ((there || (aa && t - this.phaseT > 2.5)) && !p.action) {
          if (aa) once(p, Array.from({ length: 16 }, (_, i) => `Player_Celebration_${String(i + 1).padStart(2, "0")}`));
          else p.play("Spin", t, 1.03);
        }
      } else if (p.team === s.team && !p.isGK) {
        if (p.moveTo(s.pos.clone().add(V(-s.team!.attackDir * 2, 0, (p.idx % 3 - 1) * 1.5)), 0.9, s.pos, 2.5) && aa) once(p, ["Player_Emo_Cheer01", "Player_Emo_Cheer02"]);
      } else if (p.team === s.team) {
        // the scorers' keeper celebrates where he stands
        if (!p.busy(t)) { p.stop(); p.moveSpeed = 0; p.vel.set(0, 0, 0); }
        if (aa && t - this.phaseT > 0.6) once(p, ["Goal_Emo_Happy_Normal", "Goal_Emo_Happy_High"]);
      } else {
        if (aa && t - this.phaseT > 0.8 + (p.idx % 4) * 0.3) once(p, p.isGK ? ["Goal_Emo_Sad", "Goal_Emo_Angry"] : ["Player_Emo_Sad01", "Player_Emo_Sad02"]);
        // owner: the beaten keeper stays where he is (gets up from the dive, hangs his head) — no walking about
        if (p.isGK) { if (!p.busy(t)) { p.stop(); p.moveSpeed = 0; p.vel.set(0, 0, 0); } continue; }
        if (!p.busy(t)) p.moveTo(this.formal(p).lerp(V(FIELD_X / 2, 0, FIELD_Z / 2), 0.3), 0.25, this.ball.pos);
      }
    }
  }
  startSetPiece(kind: Phase, team: Team, spot: THREE.Vector3) {
    sfx("RefereeShortWhistle", 0.45);
    this.ball.holder && (this.ball.holder.holding = false);
    this.ball.holder = null; this.ball.vel.set(0, 0, 0); this.ball.lastHolder = null; this.ball.crossMode = false;
    for (const p of this.allPlayers) { p.caughtInOffside = false; p.activeB = null; p.nextB = 0; for (const b of p.behaviours) b.force = false; }
    // the spot sits on the lines (players are kept inside them, so a taker could never reach a spot beyond)
    spot = spot.clone(); spot.x = clamp(spot.x, 0, FIELD_X); spot.z = clamp(spot.z, 0, FIELD_Z);
    let taker: Player;
    if (kind === "goalkick") taker = team.gk;
    else taker = team.players.filter((p) => !p.isGK).sort((a, b) => a.pos.distanceTo(spot) - b.pos.distanceTo(spot))[0];
    this.setPiece = { team, spot, taker };
    this.phase = kind; this.phaseT = this.time;
    this.possession = team;
  }
  setPieceLogic() {
    const sp = this.setPiece!;
    const t = this.time, el = t - this.phaseT;
    const ball = this.ball;
    // everyone else takes tactical positions (corner: into the box)
    for (const team of this.teams) for (const p of team.players) {
      if (p === sp.taker) continue;
      let target = this.phase === "kickoff" ? p.tactical : this.fieldPosition(p);
      if (this.phase === "corner" && !p.isGK) {
        const box = V(sp.team.targetGoalX - sp.team.attackDir * rnd(4, 11), 0, GOAL_MID + ((p.idx * 37) % 15) - 7);
        if (team === sp.team && ["ST", "ST_L", "ST_R", "CB_L", "CB_R", "AMF", "CM_L", "LW", "RW"].includes(p.role)) target = box;
        if (team !== sp.team && p.role !== "ST") target = V(sp.team.targetGoalX - sp.team.attackDir * rnd(2, 9), 0, GOAL_MID + ((p.idx * 29) % 13) - 6);
      }
      if (p.isGK && this.phase !== "goalkick") target = V(team.ownGoalX + team.attackDir * 1.2, 0, GOAL_MID);
      if (p.isGK && this.phase === "goalkick" && team !== sp.team) target = V(team.ownGoalX + team.attackDir * 1.2, 0, GOAL_MID);
      p.moveTo(target, this.phase === "kickoff" ? 0.6 : 0.8, ball.pos);
    }
    const k = sp.taker!;
    if (el < 0.05 && this.phase === "throwin" && has("Player_ThrowB_Out")) { /* walked in by throwIn() */ }
    else if (el < 0.05) {
      // the asset teleports the taker & ball for throw-ins / corners / goal kicks
      ball.pos.set(sp.spot.x, this.phase === "throwin" ? 1.9 : BALL_R, sp.spot.z);
      if (this.phase !== "kickoff") { const back = flat(V(FIELD_X / 2, 0, FIELD_Z / 2)).sub(sp.spot).normalize(); k.pos.copy(sp.spot).addScaledVector(back, -0.5); k.pos.y = 0; }
      k.dir.copy(flat(V(FIELD_X / 2, 0, FIELD_Z / 2)).sub(k.pos).normalize());
      k.stop();
    }
    if (this.phase === "kickoff") {
      k.moveTo(sp.spot.clone().add(V(-sp.team.attackDir * 0.45, 0, 0)), 0.5, V(sp.team.targetGoalX, 0, GOAL_MID));
      if (el > 2.2) {
        this.giveBall(k);
        const mate = sp.team.players.filter((p) => p !== k && !p.isGK).sort((a, b) => a.pos.distanceTo(k.pos) - b.pos.distanceTo(k.pos))[0];
        this.phase = "playing";
        sfx("RefereeShortWhistle", 0.6);
        if (this.minutes === 0) this.log("whistle", "Стартовый свисток");
        this.pass(k, mate.pos.clone(), false);
      }
      return;
    }
    if (this.phase === "throwin" && has("Player_ThrowB_Out")) return this.throwIn(el);
    if (el > 1.6 && !ball.holder) {
      this.giveBall(k);
      if (this.phase === "throwin") k.gkHolding = true;
    }
    if (ball.holder === k && el > 2.4 && !k.action) {
      const team = sp.team;
      if (this.phase === "throwin") {
        const cand = team.players.filter((p) => p !== k && !p.isGK && p.pos.distanceTo(k.pos) < 15).sort((a, b) => a.pos.distanceTo(k.pos) - b.pos.distanceTo(k.pos));
        const tg = (cand[0] || team.players[5]).pos.clone();
        k.dir.copy(flat(tg).sub(flat(k.pos)).normalize());
        k.play("ThrowIn", t, 1.16, 0.55, () => {
          k.gkHolding = false;
          const d = Math.min(15, flat(tg).distanceTo(flat(k.pos))); // MAX_THROWIN_DISTANCE
          const v = ballistic(ball.pos, V(tg.x, 0.3, tg.z).sub(k.pos).setLength(d).add(k.pos).setY(0.3), 25);
          ball.hit(k, v, this.time);
          sfx("PlayerThrowIn", 0.6, k.pos);
          this.phase = "playing";
        });
      } else if (this.phase === "corner") {
        const tg = V(team.targetGoalX - team.attackDir * rnd(5, 9), 0, GOAL_MID + rnd(-4, 4));
        this.phase = "playing";
        this.pass(k, tg, true, true);
      } else if (this.phase === "goalkick") {
        // GKGoalKick: FindAOpponentToPass (one of the 3 most advanced team-mates) + DEGAGE_SPEED_MOD beyond him
        const m = AI.findAOpponentToPass(this, k);
        const tg = m ? m.pos.clone().addScaledVector(flat(m.pos).sub(flat(k.pos)).normalize(), 15) : V(FIELD_X / 2, 0, rnd(15, 45));
        tg.x = clamp(tg.x, 2, FIELD_X - 2); tg.z = clamp(tg.z, 2, FIELD_Z - 2);
        this.phase = "playing";
        this.pass(k, tg, true);
      }
    }
  }

  /** AA throw-in: the taker walks to the ball, picks it up, raises it, aims and throws (ThrowB_Grab/Up/Idle/Out). */
  throwStage = 0; throwAt = 0;
  throwIn(el: number) {
    const sp = this.setPiece!, k = sp.taker!, ball = this.ball, t = this.time;
    const inward = V(0, 0, sp.spot.z < GOAL_MID ? 1 : -1);
    if (el < 0.05) {
      ball.pos.set(sp.spot.x, BALL_R, sp.spot.z); ball.vel.set(0, 0, 0);
      if (k.pos.distanceTo(sp.spot) > 16) k.pos.copy(sp.spot).add(flat(k.pos).sub(sp.spot).setLength(12));
      this.throwStage = 0;
    }
    if (this.throwStage === 0) {
      const stand = sp.spot.clone().addScaledVector(inward, -0.55);
      if (k.moveTo(stand, 1, sp.spot, 0.25) && !k.busy(t)) {
        this.throwStage = 1;
        k.dir.copy(inward);
        const g = CLIP["Player_ThrowB_Grab"];
        k.act("Player_ThrowB_Grab", t, {
          hit: g?.handsDown ?? 0.4,
          onHit: () => { this.giveBall(k); k.gkHolding = true; },
          then: () => k.act("Player_ThrowB_Up", this.time, { then: () => { this.throwStage = 2; this.throwAt = this.time + rnd(0.5, 1.1); } }),
        });
      }
      return;
    }
    if (this.throwStage === 2 && t > this.throwAt && !k.busy(t)) {
      const team = sp.team;
      const cand = team.players.filter((p) => p !== k && !p.isGK && p.pos.distanceTo(k.pos) < 18).sort((a, b) => a.pos.distanceTo(k.pos) - b.pos.distanceTo(k.pos));
      const tg = (cand[0] || team.players[5]).pos.clone();
      k.dir.copy(flat(tg).sub(flat(k.pos)).normalize());
      this.throwStage = 3;
      const c = CLIP["Player_ThrowB_Out"];
      k.act("Player_ThrowB_Out", t, {
        hit: c.hands,
        onHit: () => {
          k.gkHolding = false;
          const d = Math.min(15, flat(tg).distanceTo(flat(k.pos))); // MAX_THROWIN_DISTANCE
          const v = ballistic(ball.pos, V(tg.x, 0.3, tg.z).sub(k.pos).setLength(d).add(k.pos).setY(0.3), 25);
          ball.hit(k, v, this.time);
          sfx("PlayerThrowIn", 0.6, k.pos);
          this.phase = "playing";
          this.throwGrace = true;
        },
        cut: c.hands + 0.5,
      });
    }
  }
  referee() {
    const [r, l1, l2] = this.referees;
    const b = this.ball.holder ? this.ball.holder.pos : this.ball.pos;
    // MiddleReferee: diagonal system, keep ~12m away from the ball
    const off = V(-8, 0, b.z > GOAL_MID ? -8 : 8);
    r.moveTo(V(clamp(b.x + off.x, 5, FIELD_X - 5), 0, clamp(b.z + off.z, 5, FIELD_Z - 5)), 0.8, b, 2);
    // LinemanReferee: follow offside line on the touchline
    l1.moveTo(V(clamp(Math.max(b.x, FIELD_X / 2), FIELD_X / 2, FIELD_X), 0, -1.2), 0.9, b, 0.8);
    l2.moveTo(V(clamp(Math.min(b.x, FIELD_X / 2), 0, FIELD_X / 2), 0, FIELD_Z + 1.2), 0.9, b, 0.8);
  }
}

// ============================================================================================================
// AI — port of FStudio.MatchEngine.Players.Behaviours / Positions / PlayerBase helpers / Tactics.TeamTactics
// ============================================================================================================
interface BehaviourPreset {
  DefenceAttackSlider: number; HorizontalSuppress: number; VerticalSuppress: number; StayCloseToBallVertically: number;
  HorizontalSupressWhenGoingForward: number; HorizontalSupressWhenGoingDefense: number;
  DefenceAttackSliderAddByBallProgress: (x: number) => number; PlayCloseToBallByBallProgressCurve: (x: number) => number;
  howManyPlayersWillChaseTheBall: (x: number) => number; MarkOpponentByBallProgress: (x: number) => number;
  HorizontalSupressGoingForwardCurve: (x: number) => number; HorizontalSupressGoingDefenseCurve: (x: number) => number;
}

// Resources/Singletons/EngineSettings.asset (AnimationCurve keys: time, value, inSlope, outSlope)
const ES = {
  PassingAngleCurve: hc([[0.004916621, 1.301496, 0, 0], [0.2567286, 0.9832411, -2.582135, -2.582135], [0.5022719, 0.499567, 0, 0], [0.7056717, 0.9821913, 2.331481, 2.331481], [0.9986033, 1.300211, 0, 0]]),
  PassPowerByPassAngleCurve: hc([[0.14357, 0.9053652, -1.991142e-05, -1.991142e-05], [24.23704, 0.6927686, -0.01149026, -0.01149026], [43.46688, 0.525375, -0.006338363, -0.006338363], [90.1753, 0.4019651, -0.0003591528, -0.0003591528]]),
  PassPowerByAngledPassDistanceCurve: hc([[0.1266019, 1.126917, -0.005200667, -0.005200667], [19.29238, 1.061289, -0.001688421, -0.001688421], [49.01088, 1.044559, 0.0001839723, 0.0001839723]]),
  CanSeeSecureAngleModifierByBallProgressCurve: hc([[0.008675951, 3.327565, -0.03381171, -0.03381171], [0.292161, 2.614218, -5.184943, -5.184943], [0.5054146, 1.234433, -1.339089, -1.339089], [0.9983686, 0.813981, -0.5057723, -0.5057723]]),
  CanSeeThreadDistanceAdditionByBallProgress: hc([[0.00605011, -1.031738, 0, 0], [0.4739667, -0.7298568, 1.226095, 1.226095], [0.7272929, -0.3451839, 1.585384, 1.585384], [0.9952342, 0.05821285, 1.420853, 1.420853]]),
  CanSeeAngleModByDistanceCurve: hc([[2.366116, 3.839922, -0.006370235, -0.006370235], [14.63678, 1.459186, -0.06264, -0.06264], [22.64884, 1.048105, -0.002147805, -0.002147805], [36.74028, 1.670542, 0.04061853, 0.04061853], [59.56018, 2.058877, 0.003172871, 0.003172871]]),
  PassingCrossBlockApproveDistanceToTargetByDistance: hc([[0.4785297, 10.05676, -0.2198503, -0.2198503], [27.66209, 7.799108, 0.1597524, 0.1597524], [49.87553, 9.946129, 0.007912894, 0.007912894]]),
  PassingCrossBlockApproveDistanceToPasserByDistance: hc([[0.09171104, 9.36364, -0.3074212, -0.3074212], [49.78386, 4.774363, -0.0006257481, -0.0006257481]]),
  CrossingBehindDistanceByFieldProgress: hc([[0.008632869, -19.99235, 0, 0], [0.4697483, -2.208426, 66.34708, 66.34708], [0.6260181, 12.50633, 45.09157, 45.09157], [0.9986973, 25.5918, 78.71252, 78.71252]]),
  CrossTargetAdditionNormalByDistance: hc([[0.3374729, 4.129003, 0.0327517, 0.0327517], [28.33881, 8.073088, 0.2188794, 0.2188794], [58.4073, 19.21929, 0.5895444, 0.5895444], [99.78316, 28.56343, 0, 0]]),
  AI_ShootToleranceDistanceCurveMod: hc([[0.520526, 8.155369e+07, -81.52364, -81.52364], [14.62024, 4.717428e+07, -3910222, -3910222], [18.42004, 3.067577e+07, -5360298, -5360298], [23.12336, 4220004, -2488497, -2488497], [26.33846, 213091.8, -21658.52, -21658.52], [49.51142, 2167.487, -5765.628, -5765.628]]),
  AI_ShootToleranceDividerAngleCurveMod: hc([[0.1716385, 1, 0.3191422, 0.3191422], [42.56483, 6.532791, 0.4814531, 0.4814531], [48.90875, 787.9342, 192.9681, 192.9681], [52.28733, 1858.827, 129.3498, 129.3498], [91.07649, 3706.79, 5.256011, 5.256011]]),
  AI_DistanceToAngleCurveMod: hc([[4.959106e-05, 0.5020447, 0.003649077, 0.003649077], [7.712342, 0.570182, 0.0189758, 0.0189758], [20.09764, 1.002975, 0.05696223, 0.05696223]]),
  AvoidanceCurve: hc([[0, 0, 0.08105743, 0.08105743], [0.5400508, 0.200387, 0.9855456, 0.9855456], [0.9976807, 0.430748, 0.08223218, 0.08223218]]),
  BallChasingChaserToBallDistanceAdditionCurve: hc([[0, 0, 0, 0], [17.39323, 6.45197, 1.203816, 1.203816], [39.98276, 51.58282, 0, 0]]),
  AgileToDirectionAngleDifferencyHardness: hc([[0, 1, 0, 0], [180, 10, 0, 0]]),
  AgileToDirectionMoveSpeedHardness: hc([[0.01248169, 1.499115, 0, 0], [6, 2, 0.2102571, 0.2102571]]),
  BestOptionToTargetMaxDistanceByBallProgressCurve: hc([[0.00579071, 50.82783, 0, 0], [0.3934326, 18.58218, -68.51437, -68.51437], [0.9944882, 19.85132, 76.35193, 76.35193]]),
  Angle_PlayerProgress: hc([[0, 0, 2.802121, 2.802121], [0.6024775, 1.004822, 0, 0]]),
  DirectionErrorModByVelocityCurve: hc([[-0.231113, 0.3390241, 0.1745273, 0.1745273], [27.65563, 10.84583, 1.227025, 1.227025], [42.7785, 43.63599, 3.314934, 3.314934], [79.75839, 150.0629, 0.1730131, 0.1730131]]),
  DirectionErrorSkillModCurve: hc([[0.002821494, 1.42638, -0.1769825, -0.1769825], [0.3822561, 0.9251006, -2.471602, -2.471602], [0.5943748, 0.4636066, -1.848089, -1.848089], [0.7666745, 0.1511215, -1.335629, -1.335629], [0.8755393, 0.03559953, -0.522485, -0.522485], [0.9959862, 0, -0.1127306, -0.1127306]]),
  ShootPowerByDistanceCurve: hc([[-0.01471329, 13.65049, 0.02128772, 0.02128772], [12.07856, 14.09352, 0.03817043, 0.03817043], [24.67063, 14.63939, 0.04175702, 0.04175702], [80.36668, 16.00665, 0.00617869, 0.00617869]]),
  ShootPowerBySkillCurve: hc([[0, 0.9975586, 0, 0], [0.5746978, 1.134599, 0.6010213, 0.6010213], [0.9959632, 1.896241, 3.104782, 3.104782]]),
  ShootErrorRemoveByDistance: hc([[0.002098083, 1.000671, -0.1440589, -0.1440589], [20.02106, 0.005255994, 0, 0]]),
  RunningForwardCurves: [hc([[0, 0, 0, 0], [1, 1, 0, 0]]), hc([[-0.001533742, 0.006436066, 0, 0], [0.7155681, 0.041611, 0.1496004, 0.1496004], [0.8570609, 0.5238095, 5.891179, 5.891179], [1.003068, 0.9979888, 2.098149, 2.098149]]), hc([[-0.003067485, -0.001608986, 0, 0], [0.738131, 0.06571853, 0.2153372, 0.2153372], [1.005822, 1.005545, 0.6038392, 0.6038392]])],
  JoinTheAttackCurves: [hc([[0, 0, 0, 0], [0.5038635, 0.1995593, 0.4491998, 0.4491998], [1.003031, 0.3006257, 0, 0]]), hc([[0, 0, 0, 0], [0.9984741, 0.02419281, 0, 0]])],
  BallPrediction_Angle_Effect_DistanceCurve: hc([[0, 2, -0.0998961, -0.0998961], [10.02793, 0.9982485, -0.0998961, -0.0998961]]), // EngineOptions_BallDropPrediction.asset
  RelaxationToVelocityCurve: hc([[0, 1, 0, 0], [4.878977, 1.280878, 0.112901, 0.112901], [6.452257, 1.588533, 0.2534071, 0.2534071], [10.02877, 2.015349, 0.01283338, 0.01283338]]),
  shootPowerModByAngleFree: hc([[0.3867788, 0.9969635, -0.001436648, -0.001436648], [22.57099, 0.8280287, -0.01572376, -0.01572376], [45, 0.4684606, -0.002252261, -0.002252261]]), // EngineOptions_ShootingSettings.asset
  shieldSideLengthCurve: hc([[0, -9, 0, 0], [0.5, 0, 18, 18], [1, 9, 0, 0]]), // GKSettings.asset
  shieldForwardRadiusCurve: hc([[0.003466912, 0.100965, 0, 0], [0.7549576, 6.300068, 22.3276, 22.3276], [0.9979858, 15.01952, 43.13939, 43.13939]]), // GKSettings.asset
  shieldSideByForwardCurve: hc([[-2.028421e-06, 0.1454384, 0, 0], [1, 1, 0, 0]]), // GKSettings.asset
};
// PlayableFormations/Balanced/Balanced.asset (the TeamTactics every formation of the stand teams maps to)
const TT = {
  sliderPowerCurveByDistanceToTarget: hc([[0.0027771, 0.8363647, 0, 0], [1, 1, 0, 0]]),
  MarkingDistanceByPlayerFieldProgress: hc([[0.003660073, -0.276742, 0, 0], [0.09656167, 0.2211024, 14.4524, 14.4524], [0.4164671, 2.706817, 6.37582, 6.37582], [0.9984741, 8.938889, 0, 0]]),
  passAndRunChanceModifierByBallProgress: hc([[0.002090454, 0.5360002, 0, 0], [0.1992029, 0.6922452, 1.288061, 1.288061], [0.5044975, 0.8582832, 0.3023823, 0.3023823], [0.9976196, 1.038177, 0.106475, 0.106475]]),
  JoinAttackPowerByFieldProgressCurve: hc([[0.001693726, 0, 0, 0], [0.3649749, 0.4891595, 2.812568, 2.812568], [0.5408452, 0.97945, 2.143307, 2.143307], [0.9991369, 1.469579, -0.01801607, -0.01801607]]),
  verticalDispersion: 0,
  defenseHorizontalDispersion: 0.1,
  midfieldHorizontalDispersion: 0.05,
  attackHorizontalDispersion: 0.05,
  fullBacksPositioningAddition: 0.05,
  wingPositioningAddition: 0,
  passAndRunChance: 100,
};
// PlayableFormations/ManagerTactics_Default.asset: Presets[Balanced].behaviours[TeamBehaviour] (BehaviourPreset)
const PRESETS: BehaviourPreset[] = [
  { // Defending
    DefenceAttackSlider: 0,
    HorizontalSuppress: 0.05,
    VerticalSuppress: 0.05,
    StayCloseToBallVertically: 0.1,
    HorizontalSupressWhenGoingForward: 0,
    HorizontalSupressWhenGoingDefense: 0.7,
    DefenceAttackSliderAddByBallProgress: hc([[0.04361019, 0.04168115, 0.08736767, 0.08736767], [0.1962529, 0.08752391, 0.7268956, 0.7268956], [0.3334112, 0.2084973, 1.543219, 1.543219], [0.4679498, 0.3423988, 0.6925484, 0.6925484], [0.6621687, 0.4418227, 0.2958817, 0.2958817], [0.9866989, 0.5027341, 0.001141834, 0.001141834]]),
    PlayCloseToBallByBallProgressCurve: hc([[-0.000183261, 0.08014581, -0.04218709, -0.04218709], [0.1657035, 0.04710889, -0.3091045, -0.3091045], [0.4324231, 0.009137846, -0.0341029, -0.0341029], [0.9986644, 0.00122842, 0.001515116, 0.001515116]]),
    howManyPlayersWillChaseTheBall: hc([[0.002655387, 2.605669, 0, -1.502113], [0.3659719, 2.059926, -1.502113, -2.257399], [0.5385079, 1.670443, -2.257399, -1.593481], [0.6882327, 1.43186, -1.593481, -0.3638387], [0.8014452, 1.390669, -0.3638387, 3.913895], [0.9949188, 2.147904, 3.913895, 0.6359468]]),
    MarkOpponentByBallProgress: hc([[0.002110561, 0.99933, 2.459987e-05, 2.459987e-05], [0.1129766, 0.7433194, -3.546451, -3.546451], [0.1514406, 0.5831173, -4.262996, -4.262996], [0.2705884, 0.1395937, -1.28578, -1.28578], [0.4902043, 0.02487627, -0.0635043, -0.0635043], [1.000445, 0.005157471, 0, 0]]),
    HorizontalSupressGoingForwardCurve: hc([[0, 1, 0, 0], [1, 1, 0, 0]]),
    HorizontalSupressGoingDefenseCurve: hc([[-0.003063725, 0.00241354, 0, 0], [0.5030137, 0.2421017, 0.6083724, 0.6083724], [0.7988805, 0.6799307, 1.524171, 1.524171], [0.9980974, 0.8468339, 0, 0]]),
  },
  { // Attacking
    DefenceAttackSlider: 0.5,
    HorizontalSuppress: 0,
    VerticalSuppress: 0.15,
    StayCloseToBallVertically: 0,
    HorizontalSupressWhenGoingForward: 0.3,
    HorizontalSupressWhenGoingDefense: 0,
    DefenceAttackSliderAddByBallProgress: hc([[0.0155162, 0.01063499, 0, 0], [0.1767442, 0.3398214, 1.703139, 1.703139], [0.4999148, 0.5686102, 0.165845, 0.165845]]),
    PlayCloseToBallByBallProgressCurve: hc([[0.001669155, -0.0006803647, 0, 0], [0.5097871, 0.004081316, 0.005603044, 0.005603044], [0.6982072, 0.18782, 1.710474, 1.710474], [0.8325372, 0.3719108, 1.065466, 1.065466], [1.00153, 0.4965472, 0.6262827, 0.6262827]]),
    howManyPlayersWillChaseTheBall: hc([[0.004379272, 2.605377, -4.918298, -4.918298], [0.216036, 1.427184, -4.056056, -4.056056], [0.6212793, 1.499824, 4.109088, 4.109088], [0.8712117, 2.942679, 5.76998, 5.76998], [0.9982922, 3.39416, 0.5859648, 0.5859648]]),
    MarkOpponentByBallProgress: hc([[0.01285553, 0.3969369, -2.0045, -2.0045], [0.1762953, 0.06932189, -0.6474648, -0.6474648], [0.2749891, 0.009028584, -0.03186469, -0.03186469], [1, 0.001190186, -0.01736765, -0.01736765]]),
    HorizontalSupressGoingForwardCurve: hc([[0.5014725, 0.002655029, 0, 0], [0.7403585, 0.6272383, 3.540413, 3.540413], [0.8616317, 0.8478274, -0.4418013, -0.4418013], [1, 0.5496053, -2.863909, -2.863909]]),
    HorizontalSupressGoingDefenseCurve: hc([[0, 1, 0, 0], [1, 1, 0, 0]]),
  },
  { // BallChasing
    DefenceAttackSlider: 0.4,
    HorizontalSuppress: 0,
    VerticalSuppress: 0.25,
    StayCloseToBallVertically: 0.2,
    HorizontalSupressWhenGoingForward: 0,
    HorizontalSupressWhenGoingDefense: 0.5,
    DefenceAttackSliderAddByBallProgress: hc([[0.00776439, 0.09957428, 0, 0], [0.3658226, 0.1688873, 0.2826743, 0.2826743], [0.9910155, 0.5287533, 0.8984376, 0.8984376]]),
    PlayCloseToBallByBallProgressCurve: hc([[0.005877667, 0.08978763, -0.04218709, -0.04218709], [0.2610121, 0.03736443, -0.1077985, -0.1077985], [1.002821, 0.01119577, -0.006808615, -0.006808615]]),
    howManyPlayersWillChaseTheBall: hc([[0.003660197, 1.839858, 0, -1.224339], [0.3477786, 1.418541, -1.224339, -2.309066], [0.7408673, 0.5108731, -2.309066, 5.562879], [0.9941254, 1.919717, 5.562879, 0.6359468]]),
    MarkOpponentByBallProgress: hc([[0.0007740138, 0.7894683, -0.1028993, -0.1028993], [0.3912447, 0.6015084, -0.8701171, -0.8701171], [0.9976376, 0.07907105, 0, 0]]),
    HorizontalSupressGoingForwardCurve: hc([[0, 1, 0, 0], [1, 1, 0, 0]]),
    HorizontalSupressGoingDefenseCurve: hc([[0.0007740138, 0.7894683, -0.1028993, -0.1028993], [0.3912447, 0.6015084, -0.8701171, -0.8701171], [0.9976376, 0.07907105, 0, 0]]),
  },
  { // WaitingForTeamGK
    DefenceAttackSlider: 0.5,
    HorizontalSuppress: 0.12,
    VerticalSuppress: 0.55,
    StayCloseToBallVertically: 0,
    HorizontalSupressWhenGoingForward: 0.5,
    HorizontalSupressWhenGoingDefense: 0,
    DefenceAttackSliderAddByBallProgress: hc([[0, 0, 0, 0], [1, 0, 0, 0]]),
    PlayCloseToBallByBallProgressCurve: hc([[0.00154321, 0.002012072, 0, 0]]),
    howManyPlayersWillChaseTheBall: hc([[0.001525879, 2.538849, 0, -5.070862], [0.3031298, 1.009457, -5.070862, 1.00962], [0.7981865, 1.509276, 1.00962, 14.31461], [0.9019514, 2.994631, 14.31461, 0.6359468]]),
    MarkOpponentByBallProgress: hc([[0.002555847, 0.0001907349, 0, 0], [0.9946289, 0.0004577637, -0.002445593, -0.002445593]]),
    HorizontalSupressGoingForwardCurve: hc([[-0.07577728, 0, 0.9295604, 0.9295604], [1, 1, 0.9295604, 0.9295604]]),
    HorizontalSupressGoingDefenseCurve: hc([[0.00154321, 0.002012072, 0, 0]]),
  },
  { // WaitingForOpponentGK
    DefenceAttackSlider: 0.3,
    HorizontalSuppress: 0.2,
    VerticalSuppress: 0.3,
    StayCloseToBallVertically: 0.1,
    HorizontalSupressWhenGoingForward: 0,
    HorizontalSupressWhenGoingDefense: 0.3,
    DefenceAttackSliderAddByBallProgress: hc([[0, 0, 0, 0]]),
    PlayCloseToBallByBallProgressCurve: hc([[0, 0.004024145, 0, 0]]),
    howManyPlayersWillChaseTheBall: hc([[0.001525879, 2.538849, 0, -5.070862], [0.3031298, 1.009457, -5.070862, 1.00962], [0.7981865, 1.509276, 1.00962, 14.31461], [0.9019514, 2.994631, 14.31461, 0.6359468]]),
    MarkOpponentByBallProgress: hc([[0.003837585, 0.5039749, 0, 0], [1, 0, -0.2045212, -0.2045212]]),
    HorizontalSupressGoingForwardCurve: hc([[0, 1, 0, 0], [1, 1, 0, 0]]),
    HorizontalSupressGoingDefenseCurve: hc([[-0.003063725, 0.00241354, 0, 0], [0.6031985, 0.06408276, 0.2792989, 0.2792989], [0.7678325, 0.365758, 3.270313, 3.270313], [0.9972427, 1.006034, 0, 0]]),
  },
  { // TeamThrowIn
    DefenceAttackSlider: 0.55,
    HorizontalSuppress: 0,
    VerticalSuppress: 0,
    StayCloseToBallVertically: 0.2,
    HorizontalSupressWhenGoingForward: 0,
    HorizontalSupressWhenGoingDefense: 0.5,
    DefenceAttackSliderAddByBallProgress: hc([[0, 0, 0, 0], [0.9941406, 0.3577423, 0, 0]]),
    PlayCloseToBallByBallProgressCurve: hc([[-0.002882199, 0.3995705, -0.01575593, -0.01575593], [1.009583, 0.3836182, -0.01575593, -0.01575593]]),
    howManyPlayersWillChaseTheBall: hc([[0.001525879, 2.538849, 0, -5.070862], [0.3031298, 1.009457, -5.070862, 1.00962], [0.7981865, 1.509276, 1.00962, 14.31461], [0.9019514, 2.994631, 14.31461, 0.6359468]]),
    MarkOpponentByBallProgress: hc([[0, 0.9979858, 0, 0], [1, 0, -0.2045212, -0.2045212]]),
    HorizontalSupressGoingForwardCurve: hc([[0, 1, 0, 0], [1, 1, 0, 0]]),
    HorizontalSupressGoingDefenseCurve: hc([[-0.003063725, 0.00241354, 0, 0], [0.6031985, 0.06408276, 0.2792989, 0.2792989], [0.7678325, 0.365758, 3.270313, 3.270313], [0.9972427, 1.006034, 0, 0]]),
  },
  { // OpponentThrowIn
    DefenceAttackSlider: 0.05,
    HorizontalSuppress: 0,
    VerticalSuppress: 0,
    StayCloseToBallVertically: 0.2,
    HorizontalSupressWhenGoingForward: 0,
    HorizontalSupressWhenGoingDefense: 0.5,
    DefenceAttackSliderAddByBallProgress: hc([[0, 0, 0, 0], [0.9961853, 0.3000259, 0, 0]]),
    PlayCloseToBallByBallProgressCurve: hc([[3.814697e-06, 0.3068768, 0, 0], [0.9983171, 0.249503, 0, 0]]),
    howManyPlayersWillChaseTheBall: hc([[0.001525879, 2.538849, 0, -5.070862], [0.3031298, 1.009457, -5.070862, 1.00962], [0.7981865, 1.509276, 1.00962, 14.31461], [0.9019514, 2.994631, 14.31461, 0.6359468]]),
    MarkOpponentByBallProgress: hc([[0, 0.9979858, 0, 0], [1, 0, -0.2045212, -0.2045212]]),
    HorizontalSupressGoingForwardCurve: hc([[0, 1, 0, 0], [1, 1, 0, 0]]),
    HorizontalSupressGoingDefenseCurve: hc([[-0.003063725, 0.00241354, 0, 0], [0.6031985, 0.06408276, 0.2792989, 0.2792989], [0.7678325, 0.365758, 3.270313, 3.270313], [0.9972427, 1.006034, 0, 0]]),
  },
];

/** Players/PlayerBase.MovementType */
enum MT { Relax, Normal, Best }
/** PlayerBase.PassType (+ input: Through) */
enum PT { Short, Long, Through }
/** RunForwardWithBallBehaviour.ForwardCurve */
enum FC { EarlyToGoal, Wingman, MostlyStraight }
/** RunForwardWithBallBehaviour.BewareMod → bewareVelocityMod */
const BEWARE = { SuperCareful: 2.3, Careful: 1.8, Normal: 1.3, Risky: 0.75 };
/** JoinTheAttackBehaviour.ForwardCurve */
enum JC { GoalFocused, KeepX }
/** BallChasingBehaviour.BallChasingResult */
enum CH { None, Secondary, True, TrueButCaution }

const TACKLING_DISTANCE = 2; // PlayerBase.TACKLING_DISTANCE

/** EngineSettings.ThroughtPassOptions (EngineSettings.asset; all enabled) */
const PASS_OPTIONS: { name: string; user: boolean; tvm: number; toX: number; toZ: number; toAttack: number; pri: number; fwd: boolean; types: PT[] }[] = [
  { name: "Super Critical Vision", user: false, tvm: 1, toX: 0, toZ: 0, toAttack: 0, pri: 2, fwd: true, types: [PT.Short] },
  { name: "Attacking Throught Pass", user: false, tvm: 1.2, toX: 0, toZ: 0.3, toAttack: 0, pri: 2, fwd: false, types: [PT.Short] },
  { name: "VeryMuchToGoalX", user: false, tvm: 0, toX: 0.4, toZ: 0, toAttack: 0, pri: 1, fwd: true, types: [PT.Short] },
  { name: "DeepZBallLight", user: false, tvm: 0, toX: 0.175, toZ: 0.253, toAttack: 0, pri: 1, fwd: false, types: [PT.Short, PT.Long] },
  { name: "DeepZBall", user: false, tvm: 0, toX: 0.282, toZ: 0.509, toAttack: 0, pri: 0, fwd: true, types: [PT.Short] },
  { name: "ToBarelyFoot", user: false, tvm: 0.5, toX: 0, toZ: 0, toAttack: 0, pri: -1, fwd: false, types: [PT.Short, PT.Long] },
  { name: "ToTheFoot", user: false, tvm: 0, toX: 0, toZ: 0, toAttack: 0, pri: -2, fwd: false, types: [PT.Short, PT.Long] },
  { name: "LastOption", user: false, tvm: 0, toX: 0, toZ: 0, toAttack: 0.5, pri: -10, fwd: false, types: [PT.Short] },
  { name: "[USER] Attacking Throught Pass", user: true, tvm: 1.2, toX: 0, toZ: 0.05, toAttack: 0, pri: 2, fwd: false, types: [PT.Through] },
  { name: "[USER] ToBarelyFoot", user: true, tvm: 0.5, toX: 0, toZ: 0, toAttack: 0, pri: -1, fwd: false, types: [PT.Short, PT.Long] },
];

/** MatchGoalNet.prefab goalPoints (local x = across the mouth, y around the 1.17 m high parent) */
const GOAL_POINTS: [number, number][] = [];
for (const z of [2.976, -3.003, 1.52, 0, -1.519]) for (const y of [0.24, 1.1, 1.94]) GOAL_POINTS.push([z, y]);

// code-built curves of the behaviours (new AnimationCurve(new Keyframe(t, v)) → flat tangents; FStudio Curve → linear)
const C = {
  // ShootingBehaviour
  shootSkillTol: curve([[0, 0.5], [0.5, 0.9], [0.6, 1], [0.7, 1.3], [0.75, 1.5], [0.8, 1.6], [0.85, 1.8], [0.9, 1.9], [1, 2]]),
  keepingTol: curve([[0, 0], [0.5, 0.25], [0.6, 0.5], [0.7, 0.75], [0.75, 1], [0.8, 1.25], [0.85, 1.5], [0.9, 1.75], [1, 2]]),
  heightTol: curve([[-10, 0], [0, 0], [0.4, 15], [1, 40], [2, 80], [20, 100]]),
  heightTolByBP: curve([[0, 0], [0.75, 0.2], [0.85, 0.7], [0.9, 1], [1, 100]]),
  // ChipShootingBehaviour.POWER_BY_FIELD_PROGRESS
  chipPower: zc([[0, 0.8], [0.7, 0.6], [0.8, 0.45], [0.9, 0.25], [1, 0.15]]),
  // CrossingBehaviour
  crossChance: zc([[0, 0], [0.5, 0.5], [0.7, 1], [0.8, 10], [0.9, 30], [0.95, 60], [1, 90]]),
  crossMaxBack: curve([[0, 0], [0.85, 0], [0.9, 5], [0.93, 12], [0.96, 15], [1, 20]]),
  // RunForwardWithBallBehaviour
  carefulByBP: zc([[0, 1], [0.25, 0.9], [0.5, 0.6], [0.75, 0.3], [0.9, 0.2], [1, 0.1]]),
  carefulByAngle: zc([[0, 0], [20, 0.01], [30, 0.05], [50, 0.1], [90, 0.4]]),
  // DribblingBehaviour
  dribbleFP: zc([[0, 0], [0.5, 0.1], [0.75, 0.2], [1, 0.3]]),
  dribbleSkill: zc([[50, 0], [70, 0.1], [80, 0.2], [90, 0.3], [100, 0.4]]),
  // BallChasingBehaviour
  chaseSubtract: zc([[0, 7], [0.25, 3], [0.5, 1], [1, 0]]),
  caution: zc([[0, 0.05], [0.4, 0.09], [0.6, 0.06], [1, 0.03]]),
  // TryToTackleBehaviour.dotCurve
  tackleDot: zc([[-0.8, 0], [-0.5, 0.05], [0, 0.1], [1, 0.3]]),
  // PassAndRunBehaviour.timeCurveByBallProgress
  passRunTime: zc([[0, 4], [0.5, 7], [1, 10]]),
  // GKShieldBehaviour
  gkReaction: zc([[0, 65], [100, 100]]),
  // Our/OpponentGKDegageBehaviour movementCurve (distance → MovementType)
  ourGKMove: curve([[5, 0], [10, 1], [15, 2]]),
  oppGKMove: curve([[5, 0], [15, 1], [25, 2]]),
};

abstract class Behaviour {
  force = false; // BaseBehaviour.ForceBehaviour
  abstract readonly name: string;
  abstract behave(m: Match, p: Player, active: boolean): boolean;
}

/** shared context of BaseBehaviour.SetBehaviour */
function ctx(m: Match, p: Player) {
  const team = p.team!, opp = m.opp(team);
  return {
    team, opp, ball: m.ball, t: m.time, dt: m.dt, tb: team.behaviour,
    mates: team.players, opps: opp.players,
    ownGoal: V(team.ownGoalX, 0, GOAL_MID), targetGoal: V(team.targetGoalX, 0, GOAL_MID), dirX: team.attackDir,
    offsideLine: opp.ownLine, // the line we may be caught behind
  };
}

const AI = {
  // ------------------------------------------------------------------ MatchManager / GameTeam frame state
  teamStates(m: Match) {
    const ball = m.ball, bp = ball.holder ? ball.holder.pos : ball.pos;
    for (const team of m.teams) {
      // MatchManager.CalculateOffsideLine: second closest man to our goal, the ball if it is closer, never past halfway
      const g = team.ownGoalX;
      const xs = team.players.map((p) => p.pos.x).sort((a, b) => Math.abs(a - g) - Math.abs(b - g));
      let line = xs[1] ?? g;
      if (Math.abs(ball.pos.x - g) < Math.abs(line - g)) line = ball.pos.x;
      if (Math.abs(line - g) > FIELD_X / 2) line = FIELD_X / 2;
      team.ownLine = line;
      // GameTeam.BallProgress / TeamDensity
      team.ballProgress = Math.abs(team.ownGoalX - bp.x) / FIELD_X;
      let sx = 0, n = 0;
      for (const p of team.players) if (!p.isGK) { sx += p.pos.x; n++; }
      team.density = THREE.MathUtils.lerp(sx / Math.max(1, n), ball.pos.x, 0.5) / FIELD_X;
      if (team.side === 1) team.density = 1 - team.density;
    }
    for (const team of m.teams) {
      // MatchManager.GetTeamEvent
      const h = ball.holder;
      if (h && h.isGK && h.gkUntouchable) team.behaviour = h.team === team ? TB.WaitingForTeamGK : TB.WaitingForOpponentGK;
      else if (h) team.behaviour = h.team === team ? TB.Attacking : TB.Defending;
      else if (ball.lastHolder) team.behaviour = ball.lastHolder.team === team ? TB.Attacking : TB.Defending;
      else team.behaviour = TB.BallChasing;
      const opp = m.opp(team);
      for (const p of team.players) {
        p.fieldProgress = team.progress(p.pos.x);
        // PlayerBase.Behave: IsInOffside against the opponent's line
        p.isInOffside = AI.isPositionOffside(team, p.pos.x, opp.ownLine);
      }
      // GameTeam.UpdateMarkings every second
      if (m.time >= team.nextMarking) { team.nextMarking = m.time + 1; AI.updateMarkings(m, team); }
    }
  },
  /** PlayerBase.IsPositionOffside */
  isPositionOffside(team: Team, x: number, line: number) {
    return Math.abs(team.targetGoalX - x) < Math.abs(team.targetGoalX - line);
  },
  /** GameTeam.UpdateMarkings */
  updateMarkings(m: Match, team: Team) {
    const opp = m.opp(team), t = m.time;
    for (const p of team.players) p.markingTarget = null;
    for (const o of opp.players) o.markersList = [];
    const markers = team.players.filter((p) => t >= p.disabledUntil);
    const targets = opp.players.filter((o) => !o.isGK && t >= o.disabledUntil).sort((a, b) => b.fieldProgress - a.fieldProgress);
    for (const o of targets) {
      const best = AI.bestOptionsToTargetPlayer(m, o, markers, team.ballProgress, 4);
      o.markersList.push(...best);
      for (const mk of best) if (!mk.markingTarget) { mk.markingTarget = o; break; }
    }
    // include GK (LimitedCollection(5))
    const gk = opp.gk;
    for (const mk of markers) { mk.markersList.push(gk); if (mk.markersList.length > 5) mk.markersList.shift(); }
  },
  /** PlayerBase.BestOptionsToTargetPlayer */
  bestOptionsToTargetPlayer(m: Match, target: Player, players: Player[], bp: number, n: number, considerOffside = true) {
    const maxD = ES.BestOptionToTargetMaxDistanceByBallProgressCurve(bp), t = m.time;
    const res: [Player, number][] = [];
    for (const p of players) {
      if (t < p.disabledUntil || (considerOffside && p.caughtInOffside)) continue;
      let d = AI.predicter(p, target.pos, target.vel).distanceTo(p.pos);
      if (p.isGK) d += -5; // BestOptionToTargetGKAddition
      if (d >= maxD) continue;
      res.push([p, d / (p.data.acceleration * p.data.topSpeed)]);
    }
    return res.sort((a, b) => a[1] - b[1]).slice(0, Math.max(0, n)).map((r) => r[0]);
  },
  /** PlayerBase.Predicter(source, target, velocity) */
  predicter(src: Player, target: THREE.Vector3, vel: THREE.Vector3) {
    const dir = flat(src.pos).sub(flat(target));
    const sp = flat(vel).length();
    if (sp < 1e-4) return flat(target);
    const angle = angleDeg(dir, flat(vel)) * sp * Math.pow(dir.length(), 0.5); // Angle_Distance_Power
    const mod = Math.pow(angle, 1.5) * 0.0005 * ES.Angle_PlayerProgress(src.fieldProgress); // Angle_Power, Angle_Multi
    return flat(target).addScaledVector(flat(vel).normalize(), mod);
  },
  /** PlayerBase.Direction (CodeBasedController movement direction) */
  mdir(p: Player) { return p.moveDir.lengthSq() > 1e-6 ? p.moveDir.clone() : p.dir.clone(); },
  /** PlayerBase.IsFrontOfMe */
  isFront(p: Player, target: THREE.Vector3, th = 0) { return p.team!.attackDir > 0 ? target.x >= p.pos.x + th : target.x <= p.pos.x - th; },

  // ------------------------------------------------------------------ CodeBasedController
  /** CodeBasedController.MoveTo: true when reached */
  go(m: Match, p: Player, target: THREE.Vector3, face = true, mt = MT.Best) {
    const d = flat(target).sub(flat(p.pos)), dist = d.length();
    if (dist <= p.radius) { AI.stop(m, p); if (face && dist > 1e-3) p.lookDir = d; return true; }
    d.divideScalar(dist);
    const cur = p.moveDir.lengthSq() > 1e-6 ? p.moveDir.clone().normalize() : d.clone();
    const ang = angleDeg(cur, d);
    const turn = p.agility / (ES.AgileToDirectionMoveSpeedHardness(p.moveSpeed) * ES.AgileToDirectionAngleDifferencyHardness(ang) + 1);
    const nd = cur.lerp(d, Math.min(1, m.dt * turn));
    p.moveDir.copy(nd.lengthSq() > 1e-6 ? nd.normalize() : d);
    let tm = 1 - ang / 180;
    if (mt === MT.Relax) tm *= 0.25; else if (mt === MT.Normal) tm *= 0.75;
    p.targetMoveSpeed = Math.min(1, tm);
    if (face) p.lookDir = d.clone();
    return false;
  },
  /** CodeBasedController.Stop */
  stop(m: Match, p: Player) {
    p.targetMoveSpeed = THREE.MathUtils.lerp(p.targetMoveSpeed, 0, Math.min(1, m.dt * 5));
    if (p.targetMoveSpeed < 0.02) p.targetMoveSpeed = 0;
    if (p.moveDir.lengthSq() > 1e-6) p.moveDir.lerp(p.dir, Math.min(1, m.dt * 5)).normalize(); // DIRECTION_RECOVERY_WHEN_STOP
  },
  /** CodeBasedController.LookTo: true once facing within 60° (+60°/m of ball height while holding) */
  lookTo(m: Match, p: Player, dir: THREE.Vector3) {
    const d = flat(dir);
    if (d.lengthSq() < 1e-6) return true;
    p.lookDir = d;
    p.dir.lerp(d.clone().normalize(), Math.min(1, m.dt * p.agility * (p.holding ? 1.1 : 1) * 0.35)).normalize(); // LerpRotation
    const lim = 60 + (p.holding ? m.ball.pos.y * 60 : 0);
    return angleDeg(p.dir, d) <= lim;
  },
  /** PlayerBase.FocusToBall */
  focusToBall(m: Match, p: Player) {
    if (!p.holding && !(p.activeB instanceof RunBehindDefenseLineBehaviour)) p.lookDir = flat(m.ball.pos).sub(flat(p.pos));
  },
  /** Avoidance.AvoidMarkers → new target 2 m ahead */
  avoidMarkers(m: Match, p: Player, targets: Player[], target: THREE.Vector3, dist = 7) {
    const dir = flat(target).sub(flat(p.pos));
    const fin = V();
    let any = false;
    for (const o of targets) {
      if (o === p || o.isGK || m.time < o.disabledUntil) continue;
      const toMe = flat(p.pos).sub(flat(o.pos)), l = toMe.length();
      const pow = Math.max(0, (dist - l) / dist);
      if (pow <= 0 || l < 1e-4) continue;
      const am = ES.AvoidanceCurve(pow);
      if (am <= 0) continue;
      fin.addScaledVector(toMe.normalize(), am); any = true;
    }
    if (!any || dir.lengthSq() < 1e-6) return target;
    let a = angleDeg(dir, fin) * Math.sign(dir.z * fin.x - dir.x * fin.z || 1); // Vector3.SignedAngle around up
    a = clamp(a, -50, 50);
    const r = dir.normalize().applyAxisAngle(V(0, 1, 0), THREE.MathUtils.degToRad(a));
    return flat(p.pos).addScaledVector(r, 2);
  },
  /** PlayerBase.CanChaseMe */
  canChaseMe(m: Match, p: Player, mk: Player, careful: number) {
    const toM = flat(mk.pos).sub(flat(p.pos)), l = toM.length();
    const n = l > 1e-4 ? toM.clone().divideScalar(l) : V();
    const dot = AI.mdir(p).dot(n);
    const dot2 = V(p.team!.targetGoalX, 0, GOAL_MID).sub(flat(p.pos)).normalize().dot(n);
    const reach = (0.3 * l * (2.5 - dot - dot2 * 0.25)) / (mk.targetMoveSpeed * 0.04 + 1);
    return reach < careful;
  },
  /** PlayerBase.CanMyMarkersChaseMe */
  canMyMarkersChaseMe(m: Match, p: Player, careful: number) {
    return p.markersList.some((mk) => m.time >= mk.disabledUntil && AI.canChaseMe(m, p, mk, careful));
  },

  // ------------------------------------------------------------------ Ball.BallPosition (BallPhysics.Predicter)
  ballPosition(m: Match, p: Player, relax: number) {
    const ball = m.ball;
    const h = (p.data.height ?? 180) / 100;
    if (ball.crossMode) {
      // CrossModePredicter (EngineOptions_BallDropPredictionForCrosses)
      const ct = ball.crossDrag, toR = flat(p.pos).sub(ct), dist = toR.length();
      const nv = ball.vel.clone().normalize();
      let angle = angleDeg(nv, toR) * Math.pow(dist, 1.3);
      angle = Math.pow(angle, 0.19) * 0.76;
      const pv = (12 / (p.vel.length() + 1)) * 0.4 * angle;
      const k = angle - h * 1.1 + Math.pow(Math.max(1e-6, ball.crossHeight), 0.001) * 0.1 + Math.pow(dist, 0.4) * 0.225 + pv;
      const r = ct.clone().addScaledVector(nv, k); r.y = 0;
      return r;
    }
    const bp = flat(ball.pos), toR = flat(p.pos).sub(bp), dist = toR.length();
    const vel = ball.vel.clone().multiplyScalar(ES.RelaxationToVelocityCurve(relax));
    const vm = vel.length();
    if (vm < 1e-3) return bp;
    let angle = vm * angleDeg(vel, toR) * dist;
    angle = Math.pow(angle, 0.76) * 0.0053 * ES.BallPrediction_Angle_Effect_DistanceCurve(dist);
    const velPow = (Math.pow(vm, 0.8) + dist * 0.01 * vm) * 0.75;
    const v = flat(vel);
    if (v.lengthSq() < 1e-8) return bp;
    v.normalize().multiplyScalar(velPow * angle);
    if (v.lengthSq() > 1e-8) v.addScaledVector(v.clone().normalize(), Math.max(0, 0.2 - h * 0.08)); // YPow 0 → ×1
    return bp.add(v);
  },
  /** BallChasingBehaviour.BallChasingDistance */
  chasingDistance(m: Match, p: Player) {
    const pr = AI.ballPosition(m, p, 0), bp = flat(m.ball.pos);
    return pr.distanceTo(bp) + pr.distanceTo(flat(p.pos)) + ES.BallChasingChaserToBallDistanceAdditionCurve(bp.distanceTo(flat(p.pos))) + (p.isGK ? 1 : 0);
  },
  /** BallChasingBehaviour.AmITheChaser */
  amITheChaser(m: Match, p: Player, self: { chasingDistance: number }): [CH, number] {
    const c = ctx(m, p);
    const count = Math.round(PRESETS[c.tb].howManyPlayersWillChaseTheBall(c.team.ballProgress));
    const list = c.mates.filter((x) => m.time >= x.disabledUntil && !x.caughtInOffside)
      .map((x) => [x, AI.chasingDistance(m, x)] as [Player, number]).sort((a, b) => a[1] - b[1]).slice(0, Math.max(0, count + 1));
    let req = 1;
    for (let i = 1; i < list.length; i++) { if (list[i][1] / 10 <= i + 1) req++; else break; }
    const team = list.slice(0, req);
    const mine = p.isGK ? team.slice(0, 1).find((x) => x[0] === p) : team.filter((x) => !x[0].isGK).slice(0, Math.max(0, count)).find((x) => x[0] === p);
    if (!mine) { self.chasingDistance = -1; return [CH.None, 0]; }
    self.chasingDistance = mine[1];
    let relax = 0;
    const oppCh = c.opps.map((o) => o.activeB).filter((b): b is BallChasingBehaviour => b instanceof BallChasingBehaviour);
    if (oppCh.length) relax = Math.max(0, Math.min(...oppCh.map((b) => b.chasingDistance)) - mine[1]);
    if (p.fieldProgress < 0.5 && !m.ball.crossMode && m.ball.pos.y < 0.3)
      for (const b of oppCh) if (b.chasingDistance > 0 && b.chasingDistance < mine[1]) return [CH.TrueButCaution, relax];
    return [CH.True, relax];
  },
  /** BaseBehaviour.IsTheBallGoingOutside */
  ballGoingOutside(m: Match, p: Player) {
    const b = m.ball;
    if (b.vel.length() < 5) return false;
    const pr = b.pos.clone().addScaledVector(b.vel, 3);
    if (pr.x >= 0 && pr.x <= FIELD_X && pr.z >= 0 && pr.z <= FIELD_Z) return false;
    return p.pos.distanceTo(pr) > b.vel.length() * 3 + 12;
  },
  /** BaseBehaviour.ShouldIAttackWhenNotHoldingTheBall */
  shouldIAttack(m: Match, p: Player) {
    const b = m.ball;
    if (b.holder === p) return false;
    if (b.holder && b.holder.team !== p.team) return false;
    if (!b.holder && b.lastHolder && b.lastHolder.team !== p.team) return false;
    return true;
  },
  roughValidated(tb: TB) { return tb === TB.BallChasing || tb === TB.Attacking || tb === TB.Defending; },
  /** AbstractTeammatesShouldBeware.ShouldIBeware */
  shouldIBeware(m: Match, p: Player): Player | null {
    const c = ctx(m, p);
    const opps = c.opps.filter((o) => !o.isGK && !o.isInOffside).sort((a, b) => b.fieldProgress - a.fieldProgress);
    const n = Math.min(3, opps.length);
    const mates = c.mates.filter((x) => !x.isGK).sort((a, b) => a.fieldProgress - b.fieldProgress).slice(0, n);
    const i = mates.indexOf(p);
    return i >= 0 ? opps[i] : null;
  },
  /** GameTeam.KeepPlayerBehavioursForAShortTime */
  keepShort(m: Match, team: Team) { for (const x of team.players) x.nextB = m.time + 0.1; },

  // ------------------------------------------------------------------ Tactics.TeamTactics.GetFieldPosition (+ PlayerBase wrapper)
  getFieldPosition(m: Match, p: Player, _mateHasBall: boolean, tb: TB, ballPos: THREE.Vector3, marking: Player | null) {
    const team = p.team!;
    if (p.isGK) return V(team.ownGoalX + team.attackDir, 0, GOAL_MID); // GK.GetFieldPosition
    const role = p.role, base = baseRole(role);
    const f = m.data.formal[role] || m.data.formal[base] || [0.5, 0.5];
    let H = f[0], Vp = f[1];
    const disp = base === "CB" || base === "RB" || base === "LB" ? TT.defenseHorizontalDispersion
      : base === "DMF" ? (TT.defenseHorizontalDispersion + TT.midfieldHorizontalDispersion) / 2
      : base === "CM" || base === "RMF" || base === "LMF" ? TT.midfieldHorizontalDispersion
      : base === "AMF" ? (TT.midfieldHorizontalDispersion + TT.attackHorizontalDispersion) / 2
      : base === "LW" || base === "RW" || base === "ST" ? TT.attackHorizontalDispersion : 0.5;
    H = clamp(H + disp * (H - 0.5), 0, 1);
    const toEnd = 1 - Vp;
    Vp += toEnd * TT.verticalDispersion;
    if (role === "LB" || role === "RB") Vp += toEnd * TT.fullBacksPositioningAddition;
    else if (role === "LMF" || role === "RMF" || role === "LW" || role === "RW") Vp += toEnd * TT.wingPositioningAddition;
    const tac = PRESETS[tb];
    const dirX = team.attackDir;
    // FieldPositionUtility.PositionToVector3
    const pos = V(Vp * FIELD_X, 0, H * FIELD_Z);
    if (dirX < 0) { pos.x = FIELD_X - pos.x; pos.z = FIELD_Z - pos.z; }
    pos.x += (FIELD_X / 2 - pos.x) * tac.VerticalSuppress;
    const hMid = FIELD_Z / 2 - pos.z;
    pos.z += hMid * tac.HorizontalSuppress;
    const bp = team.ballProgress;
    const slider = clamp(tac.DefenceAttackSlider + tac.DefenceAttackSliderAddByBallProgress(bp), 0, 1);
    let dEnd = dirX > 0 ? FIELD_X - pos.x : pos.x;
    const dStart = dirX > 0 ? pos.x : FIELD_X - pos.x;
    if (slider >= 0.5) pos.x += dEnd * (slider - 0.5) * TT.sliderPowerCurveByDistanceToTarget(1 - dEnd / FIELD_X) * dirX * (0.5 + Vp / 2);
    else pos.x -= dStart * (0.5 - slider) * 2 * TT.sliderPowerCurveByDistanceToTarget(1 - dStart / FIELD_X) * dirX * ((1 - Vp) / 2 + 0.5);
    pos.x = THREE.MathUtils.lerp(pos.x, ballPos.x, tac.StayCloseToBallVertically);
    const b0 = V(ballPos.x, 0, ballPos.z);
    pos.addScaledVector(b0.sub(pos), tac.PlayCloseToBallByBallProgressCurve(bp));
    dEnd = dirX > 0 ? FIELD_X - pos.x : pos.x;
    const dPct = dEnd / FIELD_X;
    pos.z += hMid * tac.HorizontalSupressGoingForwardCurve(1 - dPct) * tac.HorizontalSupressWhenGoingForward;
    pos.z += hMid * tac.HorizontalSupressGoingDefenseCurve(dPct) * tac.HorizontalSupressWhenGoingDefense;
    if (marking) {
      const md = TT.MarkingDistanceByPlayerFieldProgress(1 - marking.fieldProgress);
      const tp = flat(marking.pos);
      const tg = tp.clone().addScaledVector(V(team.ownGoalX, 0, GOAL_MID).sub(tp).normalize(), md);
      pos.lerp(tg, clamp(tac.MarkOpponentByBallProgress(1 - marking.fieldProgress), 0, 1));
    }
    pos.y = 0;
    // PlayerBase.GetFieldPosition: fix by offside, positioning mistake, clamp
    const line = m.opp(team).ownLine;
    if (AI.isPositionOffside(team, pos.x + dirX, line)) pos.x = line - dirX;
    pos.add(p.posMistake);
    pos.x = clamp(pos.x, 0, FIELD_X); pos.z = clamp(pos.z, 0, FIELD_Z);
    return pos;
  },

  // ------------------------------------------------------------------ passing (PlayerBase.FindPassTarget & co.)
  /** PlayerBase.FindPassPositions */
  findPassPositions(m: Match, p: Player, tp: Player) {
    const pred = p.pos.clone().addScaledVector(p.vel, 0.14), tpred = flat(tp.pos).addScaledVector(tp.vel, 0.14);
    const dist = flat(pred).distanceTo(tpred);
    const toPasser = flat(p.pos).sub(tpred);
    const ang = angleDeg(toPasser, AI.mdir(tp));
    const pa = ES.PassingAngleCurve(ang / 180);
    const fwd = flat(tp.vel).multiplyScalar(pa * 2.1).addScaledVector(flat(tp.vel), pa * 0.15 * dist);
    const tg = V(tp.team!.targetGoalX, 0, GOAL_MID);
    const res: { opt: (typeof PASS_OPTIONS)[number]; target: Player; pos: THREE.Vector3 }[] = [];
    const tdir = AI.mdir(tp);
    for (const opt of PASS_OPTIONS) {
      // ThroughtPassPoint
      const q = tpred.clone();
      q.x = THREE.MathUtils.lerp(q.x, tg.x, opt.toX); q.z = THREE.MathUtils.lerp(q.z, tg.z, opt.toZ);
      q.addScaledVector(fwd, opt.tvm).lerp(tg, opt.toAttack);
      if (opt.fwd && ((tp.team!.attackDir > 0 && tdir.x < 0) || (tp.team!.attackDir < 0 && tdir.x > 0))) continue;
      if (q.z + 0.25 > FIELD_Z || q.z - 0.25 < 0 || q.x - 0.25 < 0 || q.x + 0.25 > FIELD_X) continue; // BoundCheck
      res.push({ opt, target: tp, pos: q });
    }
    return res;
  },
  /** PlayerBase.CanSeeTarget → [short available, long available] */
  canSeeTarget(m: Match, p: Player, types: PT[], tp: Player, point: THREE.Vector3, blockers: Player[]): [boolean, boolean] {
    const passer = flat(p.pos).addScaledVector(p.vel, 0.14), at = flat(tp.pos).addScaledVector(tp.vel, 0.14);
    const p2pt = point.clone().sub(passer), at2pt = point.distanceTo(at), p2at = at.clone().sub(passer);
    const p2ptD = p2pt.length();
    const secure = 7 * ES.CanSeeSecureAngleModifierByBallProgressCurve(tp.fieldProgress);
    const thAdd = ES.CanSeeThreadDistanceAdditionByBallProgress(tp.fieldProgress);
    const crossFromPasser = ES.PassingCrossBlockApproveDistanceToPasserByDistance(p2ptD);
    const crossToTarget = ES.PassingCrossBlockApproveDistanceToTargetByDistance(p2ptD);
    const behind = ES.CrossingBehindDistanceByFieldProgress(tp.fieldProgress);
    const backwards = p.team!.attackDir > 0 ? -p2pt.z : p2pt.z; // (sic: z in the original)
    const hasS = types.includes(PT.Short), hasL = types.includes(PT.Long);
    let sOk = true, lOk = true;
    for (const th of blockers) {
      const tpos = flat(th.pos).addScaledVector(th.vel, 0.14);
      const p2th = tpos.clone().sub(passer);
      const aPT = angleDeg(p2pt, p2th), aPA = angleDeg(p2at, p2pt);
      const thToPasser = tpos.distanceTo(passer) + thAdd, thToPoint = tpos.distanceTo(point) + thAdd;
      const am = ES.CanSeeAngleModByDistanceCurve(thToPasser);
      const forPasser = aPA > aPT || (thToPasser < p2ptD && aPT < secure * am);
      const forTarget = thToPoint < at2pt;
      const shortBlocked = !hasS || forPasser || forTarget;
      const out = aPT > secure * 2;
      const longBlocked = !hasL || !(backwards < behind && at2pt < thToPoint && (out || thToPasser > crossFromPasser) && (out || thToPoint > crossToTarget));
      if (shortBlocked) sOk = false;
      if (longBlocked) lOk = false;
      if (!sOk && !lOk) break;
    }
    return [sOk, lOk];
  },
  /** PlayerBase.AvailablePassTargets (ordered, best first); userType filters [USER] options for InputBehaviours */
  availablePassTargets(m: Match, p: Player, mates: Player[], userType?: PT) {
    const t = m.time, opps = m.opp(p.team!).players;
    const out: { type: PT; target: Player; pos: THREE.Vector3; pri: number; score: number }[] = [];
    for (const tp of mates) {
      if (t < tp.disabledUntil || tp.isInOffside) continue;
      if (tp.isGK && tp.behaviours.some((b) => b instanceof GKShieldBehaviour && b.onJump)) continue;
      for (const o of AI.findPassPositions(m, p, tp)) {
        if (userType !== undefined && (!o.opt.user || !o.opt.types.includes(userType))) continue;
        if (o.pos.distanceTo(flat(p.pos)) <= 3) continue; // MinimumPassDistance
        const types = userType === PT.Through ? [PT.Short] : o.opt.types; // InputThroughPass: CanSee as a ground ball
        const [s, l] = AI.canSeeTarget(m, p, types, tp, o.pos, opps);
        const cands: PT[] = [];
        if (s) cands.push(userType === PT.Through ? PT.Through : PT.Short);
        if (l && !tp.isGK) cands.push(PT.Long);
        for (const type of cands) {
          if (o.pos.distanceTo(flat(p.pos)) <= o.pos.distanceTo(flat(tp.pos))) continue;
          const xp = p.team!.attackDir > 0 ? o.pos.x : FIELD_X - o.pos.x;
          const score = (type === PT.Long ? -0.5 : 0) + Math.pow(Math.max(0, xp), 0.8) + Math.abs(FIELD_Z / 2 - o.pos.z) * p.team!.ballProgress * -0.05
            + flat(p.pos).distanceTo(o.pos) * 0.03 + o.opt.pri * 0.5;
          out.push({ type, target: tp, pos: o.pos, pri: o.opt.pri, score });
        }
      }
    }
    return out.sort((a, b) => b.score - a.score);
  },
  /** PlayerBase.BestPassTarget: first option + pass power */
  bestPassTarget(m: Match, p: Player, mates: Player[]) {
    const first = AI.availablePassTargets(m, p, mates)[0];
    if (!first) return null;
    return { ...first, power: AI.passPower(p, first.target, first.pos) };
  },
  passPower(p: Player, tp: Player, pos: THREE.Vector3) {
    const us2t = flat(tp.pos).sub(flat(p.pos)), us2p = pos.clone().sub(flat(p.pos));
    return ES.PassPowerByPassAngleCurve(angleDeg(us2t, us2p)) * ES.PassPowerByAngledPassDistanceCurve(us2p.length());
  },
  /** PlayerBase.FindPassTarget */
  findPassTarget(m: Match, p: Player, mates: Player[]) {
    return AI.bestPassTarget(m, p, mates.filter((x) => x !== p && (AI.isFront(p, x.pos) || Math.abs(x.pos.x - p.pos.x) < 25)));
  },
  /** Player Long pass/cross from a pass target (PassingBehaviour / AbstractInputPassBehaviour) */
  doPass(m: Match, p: Player, tg: { type: PT; target: Player; pos: THREE.Vector3; power: number }) {
    p.passingTarget = tg.target;
    if (tg.type === PT.Long) {
      const d = tg.pos.clone().sub(flat(p.pos));
      const add = ES.CrossTargetAdditionNormalByDistance(d.length());
      m.pass(p, tg.pos.clone().addScaledVector(d.normalize(), add * tg.power), true);
    } else m.pass(p, tg.pos.clone(), false);
  },
  /** AbstractInputPassBehaviour: team-mates by smallest angle to the stick, widening 5° by 5° */
  inputPassTarget(m: Match, p: Player, aim: THREE.Vector3, type: PT) {
    const mates = p.team!.players.filter((x) => x !== p);
    const a = flat(aim);
    for (let lim = 5; lim <= 180; lim += 5) {
      const near = mates.filter((x) => angleDeg(a, flat(x.pos).sub(flat(p.pos))) <= lim);
      if (!near.length) continue;
      const opts = AI.availablePassTargets(m, p, near, type);
      if (!opts.length) continue;
      const best = opts.sort((x, y) => y.pri - x.pri || y.score - x.score)[0];
      return { ...best, power: AI.passPower(p, best.target, best.pos) };
    }
    return null;
  },
  /** after a pass/cross leaves the foot: PassingTarget chases it, reaction delay, pass & run (Ball.Pass/Cross, PlayerBase.BallHit) */
  afterBallHit(m: Match, p: Player, team: Team, short: boolean) {
    AI.assignOffsides(m, team, p);
    const tgt = p.passingTarget;
    p.passingTarget = null;
    // Ball.DelayBehaviourSelectionByReactionSkill (ActualReaction reads positioning in the asset)
    for (const x of m.allPlayers) x.nextB = m.time + (x.data.positioning ?? 70) / 1000;
    if (tgt && tgt !== p && m.userPlayer !== tgt) AI.activate(tgt, BallChasingWithoutCondition);
    // TeamTactics.RollPassAndRunChance
    if (short && m.userPlayer !== p && irnd(0, 100) > TT.passAndRunChanceModifierByBallProgress(team.ballProgress) * TT.passAndRunChance) AI.activate(p, PassAndRunBehaviour);
  },
  /** MatchManager.AssignOffsides on a ball hit (not throw-ins) */
  assignOffsides(m: Match, team: Team, hitter: Player) {
    for (const x of team.players) if (x !== hitter && x.isInOffside) x.caughtInOffside = true;
  },
  /** Ball.Hold → PlayerBase.OnBallHold, MatchManager.ResetOffsides / ResetBehaviours, GK.OnBallHold */
  onBallHold(m: Match, p: Player) {
    for (const x of m.allPlayers) { x.caughtInOffside = false; x.nextB = 0; }
    p.nextB = 0; p.activeB = null; for (const b of p.behaviours) b.force = false;
    p.passingTarget = null;
    for (const x of m.allPlayers) if (x !== p) x.gkUntouchable = false;
    p.gkUntouchable = false;
  },
  /** GK.OnBallHold: secure the ball when it came from the opponents inside the secure area */
  onGKSecure(m: Match, p: Player) {
    const lh = m.ball.lastHolder;
    if (!lh || lh.team !== p.team) {
      p.gkUntouchable = true;
      for (const x of p.team!.players) { x.activeB = null; x.nextB = 0; for (const b of x.behaviours) b.force = false; } // GameTeam.ResetBehaviours
    }
  },
  activate(p: Player, cls: Function) {
    const b = p.behaviours.find((x) => x instanceof cls && x.constructor === cls);
    if (b) { p.activeB = b; p.active = b.name; p.nextB = -1; }
  },

  // ------------------------------------------------------------------ shooting (GoalNet)
  /** GoalNet.GetShootingVector: [point, angleFree] */
  shootingPoint(m: Match, p: Player): [THREE.Vector3, number] {
    const team = p.team!, me = flat(p.pos);
    let best: [THREE.Vector3, number] | null = null, bk = Infinity;
    for (const [lz, y] of GOAL_POINTS) {
      const pt = V(team.targetGoalX, y, GOAL_MID + lz * team.attackDir);
      const p2 = flat(pt).sub(me);
      let free = 45;
      for (const o of m.opp(team).players) free = Math.min(free, Math.min(angleDeg(flat(o.pos).sub(me), p2), 45));
      const key = irnd(-5, 5) + Math.abs(pt.x - FIELD_Z / 2) + rnd(0, y) + (45 - free) / 2;
      if (key < bk) { bk = key; best = [pt, free]; }
    }
    return best!;
  },
  /** GoalNet.GetShootingVectorFromPoint (Ball.ApplyDirectionError) */
  shootingVector(m: Match, p: Player, point: THREE.Vector3) {
    const from = V(p.pos.x, 0, p.pos.z);
    const dir = point.clone().sub(from), dist = dir.length();
    const skill = p.data.shooting / 100;
    const max = ES.DirectionErrorModByVelocityCurve(dist) * ES.DirectionErrorSkillModCurve(skill);
    const yaw = rnd(max / 4, max) * (Math.random() < 0.5 ? -1 : 1), pitch = rnd(max / 4, max) * (Math.random() < 0.5 ? -1 : 1);
    let e = dir.clone().applyAxisAngle(V(0, 1, 0), THREE.MathUtils.degToRad(yaw));
    const side = V(-e.z, 0, e.x).normalize();
    if (side.lengthSq() > 0) e.applyAxisAngle(side, THREE.MathUtils.degToRad(pitch));
    e = e.lerp(dir, clamp(ES.ShootErrorRemoveByDistance(dist), 0, 1)).normalize();
    e.add(V(e.x, 0, e.z).multiplyScalar(0.003));
    e.multiplyScalar(ES.ShootPowerByDistanceCurve(dist) * ES.ShootPowerBySkillCurve(skill));
    e.y += dist * 0.115;
    if (e.y < 1) e.y = 1;
    return e;
  },
  /** AbstractShootingBehaviour.AngleToGoal */
  angleToGoal(p: Player) {
    const team = p.team!, me = flat(p.pos), gd = V(team.attackDir, 0, 0);
    const l = V(team.targetGoalX, 0, GOAL_MID + 3.55).sub(me), r = V(team.targetGoalX, 0, GOAL_MID - 3.55).sub(me);
    return Math.min(angleDeg(gd, l), angleDeg(gd, r));
  },
  canShoot(p: Player) {
    const team = p.team!;
    const dx = p.pos.x - team.targetGoalX, dz = p.pos.z - GOAL_MID;
    if (Math.abs(dz) > 4 && Math.abs(dx) <= 6 && AI.angleToGoal(p) > 80) return false;
    return true;
  },
  /** GKPassBehaviour.FindAOpponentToPass: one of the three most advanced team-mates. Added on the owner's request:
   *  never one an opponent is closer to than he is (marked / intercepted), when another is free. */
  findAOpponentToPass(m: Match, gk: Player) {
    const team = gk.team!;
    const top = team.players.filter((x) => x !== gk).sort((a, b) => (b.pos.x - a.pos.x) * team.attackDir).slice(0, 3);
    const others = m.opp(team).players;
    const free = top.filter((x) => {
      const land = flat(x.pos).addScaledVector(flat(x.pos).sub(flat(gk.pos)).normalize(), 15);
      return !others.some((o) => !o.isGK && (o.pos.distanceTo(x.pos) < 4 || flat(o.pos).distanceTo(land) < flat(x.pos).distanceTo(land)));
    });
    const pool = free.length ? free : top;
    return pool.length ? pick(pool) : null;
  },
  /** GK kick out of the hands (GKDegage/GKSendAway → PlayerBase.Cross; AA Goal_Ball_* takes) */
  gkKick(m: Match, p: Player, target: THREE.Vector3) {
    const tg = target.clone(); tg.x = clamp(tg.x, 2, FIELD_X - 2); tg.z = clamp(tg.z, 2, FIELD_Z - 2);
    p.dir.copy(flat(tg).sub(flat(p.pos)).normalize()); p.stop();
    const d = flat(tg).distanceTo(flat(p.pos));
    const near = d < 26;
    const release = () => {
      if (m.ball.holder !== p) return;
      p.gkHolding = false; p.gkUntouchable = false;
      const dd = flat(tg).distanceTo(flat(m.ball.pos));
      const v = near ? flat(tg).sub(flat(m.ball.pos)).setLength(clamp(6 + dd * 0.45, 8, 16)).setY(1.2)
        : ballistic(m.ball.pos, V(tg.x, 0.3, tg.z), clamp(CrossHeightByDistance(dd) * 1.1, 12, 40));
      m.ball.hit(p, v, m.time);
      if (!near) { m.ball.crossMode = true; m.ball.crossHeight = v.y; m.ball.crossDrag.copy(flat(tg)).addScaledVector(flat(tg).sub(flat(p.pos)), -0.25); }
      m.stats.passes[p.team!.side]++;
      AI.afterBallHit(m, p, p.team!, false);
    };
    if (has("Goal_Ball_Kick")) {
      const clip = near ? "Goal_Ball_ThrowBall" : "Goal_Ball_KickWithHand", c = CLIP[clip];
      p.act(clip, m.time, { hit: near ? c.hands : c.rf, cut: (near ? c.hands : c.rf) + 0.6, onHit: release });
    } else p.play("GKDropKick", m.time, 0.55, 0.5, release);
  },

  // ------------------------------------------------------------------ PlayerBase.ProcessBehaviours
  processBehaviours(m: Match, p: Player) {
    if (irnd(0, 100) < SKIP_RATE) return;
    const t = m.time;
    const forced = p.behaviours.filter((b) => b.force);
    if (forced.length) { for (const b of forced) b.behave(m, p, p.activeB === b); return; }
    const reset = p.nextB >= 0 && p.nextB < t;
    if (!reset) {
      if (p.activeB) { if (!p.activeB.behave(m, p, true)) p.activeB = null; return; }
    } else p.activeB = null;
    for (const b of p.behaviours) {
      if (b.behave(m, p, b === p.activeB)) { p.activeB = b; p.active = b.name; p.nextB = t + BEHAVIOUR_CHANGE; return; }
    }
    p.activeB = null; p.active = "";
  },
};

const BASE_ROLE: Record<string, string> = { CB_L: "CB", CB_R: "CB", DMF_L: "DMF", DMF_R: "DMF", CM_L: "CM", CM_R: "CM", AMF_L: "AMF", AMF_R: "AMF", ST_L: "ST", ST_R: "ST" };
const baseRole = (r: string) => BASE_ROLE[r] ?? r;

// ============================================================================================ behaviours
/** Players/Behaviours/ShootingBehaviour.cs */
class ShootingBehaviour extends Behaviour {
  name = "ShootingBehaviour";
  dir = V(); point = V(); free = 45;
  constructor(public minBP = 0, public tolMulti = 1) { super(); }
  tolerance(m: Match, p: Player) {
    const gk = m.opp(p.team!).gk.data, d = p.data;
    const shooting = d.shooting * 0.75 + d.shootPower * 0.25;
    const keeping = gk.positioning * 0.25 + gk.acceleration * 0.125 + gk.ballControl * 0.125 + gk.reaction * 0.25 + gk.topSpeed * 0.25;
    const tol = C.shootSkillTol(shooting / 100) * this.tolMulti;
    return Math.max(1, 1 + tol - C.keepingTol(keeping / 100) + C.heightTol(m.ball.pos.y) * C.heightTolByBP(p.team!.ballProgress));
  }
  behave(m: Match, p: Player, active: boolean) {
    if (m.ball.holder !== p) return false;
    if (!active) {
      if (p.team!.ballProgress < this.minBP || !AI.canShoot(p)) return false;
      const team = p.team!, gk = m.opp(team).gk;
      const toGoal = V(team.targetGoalX, 0, GOAL_MID).sub(flat(p.pos)).length();
      const oneOnOne = Math.abs(team.targetGoalX - gk.pos.x) > 5 && gk.pos.distanceTo(p.pos) < 10;
      const tol = this.tolerance(m, p) + (oneOnOne ? 20 : 0);
      // EngineSettings.ShootRoll
      const ang = AI.angleToGoal(p);
      const roller = (1e-6 * tol * ES.AI_ShootToleranceDistanceCurveMod(toGoal)) / ES.AI_ShootToleranceDividerAngleCurveMod(ang * ES.AI_DistanceToAngleCurveMod(toGoal))
        * (toGoal < 14 ? 6 : toGoal < 20 ? 4 : toGoal < 26 ? 2 : toGoal < 32 ? 1.3 : 1); // tuning on top of the original: shoot more near goal
      if (!(rnd(0, 100) < roller)) return false;
      const [pt, free] = AI.shootingPoint(m, p);
      this.point.copy(pt); this.free = free; this.dir.copy(pt).sub(p.pos);
    }
    AI.keepShort(m, p.team!);
    AI.stop(m, p);
    if (AI.lookTo(m, p, this.dir)) {
      const v = AI.shootingVector(m, p, this.point).multiplyScalar(ES.shootPowerModByAngleFree(this.free));
      m.shoot(p, 0, 1, v);
    }
    return true;
  }
}
/** Players/Behaviours/ChipShootingBehaviour.cs */
class ChipShootingBehaviour extends Behaviour {
  name = "ChipShootingBehaviour";
  behave(m: Match, p: Player, _active: boolean) {
    if (m.ball.holder !== p) return false;
    const team = p.team!, goal = V(team.targetGoalX, 0, GOAL_MID), me = flat(p.pos);
    const meToGoal = me.distanceTo(goal);
    if (meToGoal < 18) return false; // MIN_CHIP_SHO0T_DISTANCE
    if (!AI.canShoot(p)) return false;
    if (angleDeg(goal.clone().sub(me), V(team.attackDir, 0, 0)) > 45) return false;
    const opps = m.opp(team).players;
    // lastOpponent: smallest XPower in the opponent's own attacking direction = the deepest defender (usually the keeper)
    const last = opps.slice().sort((a, b) => (b.pos.x - a.pos.x) * team.attackDir)[0];
    const lastToGoal = flat(last.pos).distanceTo(goal), meToLast = me.distanceTo(flat(last.pos));
    if (!(meToLast < lastToGoal * 1.4)) return false;
    const [pt, free] = AI.shootingPoint(m, p);
    const v = AI.shootingVector(m, p, pt).multiplyScalar(ES.shootPowerModByAngleFree(free));
    v.y += C.chipPower(p.fieldProgress) * v.length();
    v.divideScalar(2.7);
    AI.stop(m, p);
    if (AI.lookTo(m, p, pt.clone().sub(p.pos))) m.shoot(p, 0, 1, v);
    return true;
  }
}
/** Players/Behaviours/CrossingBehaviour.cs */
class CrossingBehaviour extends Behaviour {
  name = "CrossingBehaviour";
  target: Player | null = null;
  constructor(public minBP = 0, public mult = 1) { super(); }
  behave(m: Match, p: Player, active: boolean) {
    if (m.ball.holder !== p) return false;
    if (!active) {
      if (p.team!.ballProgress < this.minBP) return false;
      if (!(irnd(0, 100) < C.crossChance(p.fieldProgress) * this.mult)) return false;
      const zp = (v: THREE.Vector3) => Math.abs(v.z - FIELD_Z / 2);
      const myZ = zp(p.pos) - 1, mx = p.pos.x, dirX = p.team!.attackDir, back = C.crossMaxBack(p.fieldProgress);
      const cands = p.team!.players.filter((x) => x !== p && !x.isInOffside && zp(x.pos) < myZ && Math.abs(mx - x.pos.x) < 20
        && Math.abs(p.pos.z - x.pos.z) > 14 && (mx - x.pos.x) * dirX < back && flat(p.pos).distanceTo(flat(x.pos)) >= 16);
      const sc = (x: Player) => x.fieldProgress * 10 + (AI.canMyMarkersChaseMe(m, x, 1) ? 0 : 10);
      const tp = cands.sort((a, b) => sc(b) - sc(a))[0];
      if (!tp) return false;
      p.passingTarget = tp; this.target = tp;
    }
    const tp = this.target!;
    AI.keepShort(m, p.team!);
    if (AI.lookTo(m, p, flat(tp.pos).sub(flat(p.pos)))) {
      p.passingTarget = tp;
      m.stats.crosses[p.team!.side]++;
      m.onCross?.(p, tp);
      m.pass(p, flat(tp.pos), true, true);
      return false;
    }
    return true;
  }
}
// ---- tuning on top of the original (owner's request): runs into the box and crosses to them -------------------
/** goal-line distance and box test for a team attacking `team.targetGoalX` */
const toLine = (team: Team, x: number) => Math.abs(team.targetGoalX - x);
const inBox = (team: Team, q: THREE.Vector3) => toLine(team, q.x) < 16.5 && Math.abs(q.z - GOAL_MID) < 20;
/** who runs where this frame: near post, far post, penalty spot — cached per team per frame */
function boxSlots(m: Match, team: Team): Map<Player, THREE.Vector3> | null {
  const cache = (team as any)._box as { t: number; map: Map<Player, THREE.Vector3> | null } | undefined;
  if (cache && cache.t === m.time) return cache.map;
  const h = m.ball.holder;
  let map: Map<Player, THREE.Vector3> | null = null;
  if (h && h.team === team && !h.isGK && toLine(team, h.pos.x) < 36) {
    const side = Math.sign(h.pos.z - GOAL_MID) || 1, dir = team.attackDir, gx = team.targetGoalX;
    // offside: stay level with the last defender until the ball itself is past him
    const line = m.opp(team).ownLine, capX = (x: number) => ((x - line) * dir > 0 && (h.pos.x - line) * dir < 0 ? line - dir * 0.4 : x);
    const spots = [
      V(capX(gx - dir * 6), 0, GOAL_MID + side * 2.5),   // near post
      V(capX(gx - dir * 8), 0, GOAL_MID - side * 4),     // far post
      V(capX(gx - dir * 12.5), 0, GOAL_MID - side * 1),  // penalty spot / edge of the six
    ];
    const order = ["ST", "ST_L", "ST_R", "AMF", "AMF_L", "AMF_R", "LW", "RW", "LMF", "RMF", "CM", "CM_L", "CM_R"];
    const cands = team.players.filter((x) => x !== h && !x.isGK && !x.caughtInOffside && order.includes(x.role) && m.time >= x.disabledUntil)
      // the winger on the ball's flank stays wide as an outlet; the far one comes in
      .filter((x) => !(/W$|MF$/.test(x.role) && /^L|^R/.test(x.role) && Math.sign(x.pos.z - GOAL_MID) === side && Math.abs(x.pos.z - GOAL_MID) > 12))
      .sort((a, b) => order.indexOf(a.role) - order.indexOf(b.role));
    map = new Map();
    const free = spots.slice();
    for (const x of cands) {
      if (!free.length) break;
      free.sort((a, b) => a.distanceTo(x.pos) - b.distanceTo(x.pos));
      map.set(x, free.shift()!);
    }
  }
  (team as any)._box = { t: m.time, map };
  return map;
}
/** off the ball: attack the near post / far post / penalty spot while a team-mate has it in the last third */
class BoxRunBehaviour extends Behaviour {
  name = "BoxRunBehaviour";
  behave(m: Match, p: Player, _active: boolean) {
    if (p.holding || p.caughtInOffside) return false;
    const spot = boxSlots(m, p.team!)?.get(p);
    if (!spot) return false;
    // arrive with a small late dart, not standing on the spot: aim a touch short until the ball is wide and deep
    const h = m.ball.holder!, deep = toLine(p.team!, h.pos.x) < 22;
    const tgt = deep ? spot : spot.clone().setX(spot.x - p.team!.attackDir * 3);
    AI.go(m, p, tgt, false, deep ? MT.Best : MT.Normal);
    AI.focusToBall(m, p);
    return true;
  }
}
/** on the ball within 22 m and with a sight of goal: have a go (the original's roll almost never fires here) */
class BoxShootBehaviour extends Behaviour {
  name = "BoxShootBehaviour";
  dir = V(); point = V(); free = 45;
  behave(m: Match, p: Player, active: boolean) {
    if (m.ball.holder !== p) return false;
    const team = p.team!;
    if (!active) {
      const d = V(team.targetGoalX, 0, GOAL_MID).distanceTo(flat(p.pos));
      if (d > 22 || !AI.canShoot(p) || AI.angleToGoal(p) > 55) return false;
      if (m.time < ((p as any)._shotRoll ?? 0)) return false;
      (p as any)._shotRoll = m.time + 0.3;
      if (Math.random() > (d < 12 ? 0.6 : d < 17 ? 0.4 : 0.2)) return false;
      const [pt, free] = AI.shootingPoint(m, p);
      this.point.copy(pt); this.free = free; this.dir.copy(pt).sub(p.pos);
    }
    AI.keepShort(m, team);
    AI.stop(m, p);
    if (AI.lookTo(m, p, this.dir)) {
      const v = AI.shootingVector(m, p, this.point).multiplyScalar(ES.shootPowerModByAngleFree(this.free));
      m.shoot(p, 0, 1, v);
    }
    return true;
  }
}
/** on the ball, a wide man in the attacking half: carry it down the line towards the byline instead of cutting in,
 *  so the cross comes from out wide while the box fills */
class WingDriveBehaviour extends Behaviour {
  name = "WingDriveBehaviour";
  behave(m: Match, p: Player, _active: boolean) {
    if (m.ball.holder !== p || !/^(L|R)(W|MF|B)$/.test(p.role)) return false;
    const team = p.team!, tl = toLine(team, p.pos.x), wide = Math.abs(p.pos.z - GOAL_MID);
    if (tl < 9 || tl > 42 || wide < 11) return false;
    const dir = team.attackDir;
    // somebody right in front of him: let the original behaviours (pass / dribble) handle it
    if (m.opp(team).players.some((o) => (o.pos.x - p.pos.x) * dir > 0 && (o.pos.x - p.pos.x) * dir < 4 && Math.abs(o.pos.z - p.pos.z) < 2)) return false;
    const side = Math.sign(p.pos.z - GOAL_MID);
    const tgt = V(team.targetGoalX - dir * 7, 0, GOAL_MID + side * clamp(wide, 13, 22));
    AI.go(m, p, tgt, true, MT.Best);
    return true;
  }
}
/** on the ball, wide in the last 24 m: cross to a team-mate in the box (aimed ahead of his run) */
class BoxCrossBehaviour extends Behaviour {
  name = "BoxCrossBehaviour";
  target: Player | null = null; point = V();
  behave(m: Match, p: Player, active: boolean) {
    if (m.ball.holder !== p) return false;
    const team = p.team!;
    if (!active) {
      if (Math.abs(p.pos.z - GOAL_MID) < 9 || toLine(team, p.pos.x) > 30) return false;
      if (m.time < ((p as any)._crossRoll ?? 0)) return false;
      (p as any)._crossRoll = m.time + 0.35;
      const opps = m.opp(team).players;
      const mates = team.players.filter((x) => x !== p && !x.isGK && !x.isInOffside && inBox(team, x.pos) && toLine(team, x.pos.x) < 14);
      if (!mates.length) return false;
      if (Math.random() > (mates.length >= 2 ? 0.7 : 0.4)) return false;
      const space = (x: Player) => Math.min(...opps.map((o) => o.pos.distanceTo(x.pos)));
      const tp = mates.sort((a, b) => space(b) - space(a))[0];
      this.target = tp;
      this.point.copy(flat(tp.pos)).addScaledVector(tp.vel, 0.7);
    }
    const tp = this.target!;
    AI.keepShort(m, team);
    if (AI.lookTo(m, p, this.point.clone().sub(flat(p.pos)))) {
      p.passingTarget = tp;
      m.stats.crosses[team.side]++;
      m.onCross?.(p, tp);
      m.pass(p, this.point.clone(), true, true);
      return false;
    }
    return true;
  }
}
/** Players/Behaviours/PassingBehaviour.cs */
class PassingBehaviour extends Behaviour {
  name = "PassingBehaviour";
  target: ReturnType<typeof AI.bestPassTarget> = null;
  // (maxBP) ctor or (minBP, onlyIfCloserToGoalNet / onlyIfFrontOfUs, threshold) ctors — those leave maxBallProgress = 0 (sic)
  constructor(public minBP = 0, public maxBP = 1, public closer = false, public front = false, public frontTh = 0) { super(); }
  behave(m: Match, p: Player, active: boolean) {
    if (m.ball.holder !== p) return false;
    if (!active) {
      const bp = p.team!.ballProgress;
      if (bp < this.minBP || bp > this.maxBP) return false;
      const goal = V(p.team!.targetGoalX, 0, GOAL_MID), dg = flat(p.pos).distanceTo(goal);
      const mates = p.team!.players.filter((x) => (!this.closer || flat(x.pos).distanceTo(goal) < dg) && (!this.front || AI.isFront(p, x.pos, this.frontTh)));
      this.target = AI.findPassTarget(m, p, mates);
      if (!this.target) return false;
    }
    const tg = this.target!;
    AI.keepShort(m, p.team!);
    AI.stop(m, p);
    if (AI.lookTo(m, p, tg.pos.clone().sub(flat(p.pos)))) AI.doPass(m, p, tg);
    return true;
  }
}
/** PassingBehaviour(float minBallProgress, bool, [float]) — maxBallProgress stays 0: never passes (as in the asset) */
const deadPassing = (min: number, front: boolean, th = 0) => new PassingBehaviour(min, 0, !front && th === 0, front && th !== 0, th);
/** Players/Behaviours/RunForwardWithBallBehaviour.cs */
class RunForwardWithBallBehaviour extends Behaviour {
  name = "RunForwardWithBallBehaviour";
  constructor(public o: { min: number; max: number; curve: FC; beware: number; ignoreChasing: boolean; minH: number; mt: MT }) { super(); }
  /** 1st ctor (minBallProgress, curve, beware = Normal, ignoreChasing = true, minBallHeight = 0, maxBallProgress = 1, mt = Best) */
  static a(min: number, curve: FC, beware = BEWARE.Normal, ignoreChasing = true, minH = 0, max = 1, mt = MT.Best) { return new RunForwardWithBallBehaviour({ min, max, curve, beware, ignoreChasing, minH, mt }); }
  /** 2nd ctor (maxBallProgress, beware, curve, minBallProgress = 0): ignoreChasing false */
  static b(max: number, beware: number, curve: FC, min = 0) { return new RunForwardWithBallBehaviour({ min, max, curve, beware, ignoreChasing: false, minH: 0, mt: MT.Best }); }
  behave(m: Match, p: Player, active: boolean) {
    const o = this.o, team = p.team!;
    if (m.ball.holder !== p) return false;
    const bp = team.ballProgress;
    if (bp > o.max || bp < o.min || m.ball.pos.y < o.minH) return false;
    const toGoal = V(team.targetGoalX, 0, GOAL_MID).sub(flat(p.pos));
    const run = V(team.attackDir, 0, 0).lerp(toGoal, clamp(ES.RunningForwardCurves[o.curve](bp), 0, 1));
    if (!o.ignoreChasing && AI.canMyMarkersChaseMe(m, p, o.beware + C.carefulByBP(p.fieldProgress) + C.carefulByAngle(angleDeg(V(team.attackDir, 0, 0), toGoal)))) return false;
    let target = flat(p.pos).addScaledVector(run, 5);
    const av = AI.avoidMarkers(m, p, m.opp(team).players, target);
    if (av.z >= 0 && av.z <= FIELD_Z && av.x >= 0 && av.x <= FIELD_X) target = av;
    if (!active) p.runFwdFinal.copy(flat(p.pos)).addScaledVector(AI.mdir(p), 2);
    p.runFwdFinal.lerp(target, Math.min(1, m.dt * 3));
    return !AI.go(m, p, p.runFwdFinal, true, o.mt);
  }
}
/** Players/Behaviours/DribblingBehaviour.cs */
class DribblingBehaviour extends RunForwardWithBallBehaviour {
  name = "DribblingBehaviour";
  constructor(curve: FC) { super({ min: 0, max: 1, curve, beware: BEWARE.Risky, ignoreChasing: true, minH: 0, mt: MT.Best }); }
  behave(m: Match, p: Player, active: boolean) {
    if (!p.holding || m.ball.holder !== p) return false;
    if (!active) {
      const d = p.data, skill = d.topSpeed * 0.2 + d.dribbleSpeed * 0.2 + (d.ballKeeping ?? 70) * 0.6;
      if (!(Math.random() < C.dribbleSkill(skill) * C.dribbleFP(p.fieldProgress))) return false;
    }
    return super.behave(m, p, true);
  }
}
/** Players/Behaviours/BallChasingBehaviour.cs (base of the chasing family) */
class BallChasingBehaviour extends Behaviour {
  name = "BallChasingBehaviour";
  chasingDistance = -1; // IBallChasing.ChasingDistance
  act: [CH, number] = [CH.None, 0];
  behave(m: Match, p: Player, active: boolean) {
    const c = ctx(m, p);
    if (c.ball.holder || !AI.roughValidated(c.tb) || p.caughtInOffside) return false;
    if (!active) { this.act = AI.amITheChaser(m, p, this); if (this.act[0] !== CH.None) active = true; }
    if (!active) return false;
    // EnvironmentCheckForChasing
    const mine = AI.chasingDistance(m, p), sub = C.chaseSubtract(c.team.ballProgress);
    for (const x of c.mates) {
      if (x === p || !(x.activeB instanceof BallChasingBehaviour)) continue;
      if (AI.chasingDistance(m, x) < mine && x.pos.distanceTo(p.pos) < 10 - sub) return false;
    }
    if (AI.ballGoingOutside(m, p)) return false;
    const look = c.ball.pos.y > 3;
    let pt = AI.ballPosition(m, p, this.act[1]);
    if (this.act[0] === CH.True) AI.go(m, p, pt, !look);
    else {
      pt = pt.lerp(c.ownGoal, C.caution(p.fieldProgress));
      AI.go(m, p, pt, !look, this.act[0] === CH.TrueButCaution ? MT.Best : MT.Normal);
    }
    if (look) AI.lookTo(m, p, c.ball.pos.clone().sub(p.pos));
    return true;
  }
}
/** Players/Behaviours/BallChasingWithoutCondition.cs: only via ActivateBehaviour (pass receiver) */
class BallChasingWithoutCondition extends BallChasingBehaviour {
  name = "BallChasingWithoutCondition";
  behave(m: Match, p: Player, active: boolean) {
    if (!active) return false;
    const c = ctx(m, p);
    if (c.ball.holder || !AI.roughValidated(c.tb) || p.caughtInOffside) return false;
    this.act = AI.amITheChaser(m, p, this);
    const look = c.ball.pos.y > 3;
    AI.go(m, p, AI.ballPosition(m, p, this.act[1]), !look);
    if (look) AI.lookTo(m, p, c.ball.pos.clone().sub(p.pos));
    this.chasingDistance = AI.chasingDistance(m, p);
    return true;
  }
}
/** Players/Behaviours/PassAndRunBehaviour.cs: forced run after a short pass (ActivateBehaviour) */
class PassAndRunBehaviour extends BallChasingBehaviour {
  name = "PassAndRunBehaviour";
  on = false; until = 0;
  reset() { this.force = false; this.on = false; }
  behave(m: Match, p: Player, active: boolean) {
    if (!active) { this.reset(); return false; }
    if (!AI.shouldIAttack(m, p)) { this.reset(); return false; }
    const c = ctx(m, p);
    if (!this.on) { this.on = true; this.force = true; this.until = c.t + C.passRunTime(c.team.ballProgress); }
    if (this.until < c.t || AI.amITheChaser(m, p, this)[0] !== CH.None) { this.reset(); return false; }
    let target = flat(p.pos).addScaledVector(V(c.dirX, 0, 0), 5).lerp(c.targetGoal, clamp(ES.RunningForwardCurves[2](p.fieldProgress), 0, 1));
    if (p.isInOffside) return true;
    target = AI.avoidMarkers(m, p, c.mates, target, 3);
    target.x = clamp(target.x, 0, FIELD_X); target.z = clamp(target.z, 0, FIELD_Z);
    if (AI.go(m, p, target, true)) { this.reset(); return false; }
    return true;
  }
}
/** Players/Behaviours/SendBallToSafe.cs */
class SendBallToSafe extends BallChasingBehaviour {
  name = "SendBallToSafe";
  target = V();
  behave(m: Match, p: Player, active: boolean) {
    if (!p.holding || m.ball.holder !== p) return false;
    const team = p.team!;
    if (team.density < team.ballProgress) return false;
    if (team.ballProgress > 0.3) return false;
    if (p.pos.z < FIELD_Z / 2 - 22 || p.pos.z > FIELD_Z / 2 + 22) return false;
    if (!active) {
      const f = V(team.attackDir, 0, 0).applyAxisAngle(V(0, 1, 0), THREE.MathUtils.degToRad(rnd(-80, 80)));
      this.target.copy(flat(p.pos)).addScaledVector(f, rnd(20, 30));
    }
    if (AI.lookTo(m, p, this.target.clone().sub(flat(p.pos)))) m.pass(p, this.target.clone(), true);
    return true;
  }
}
/** Players/Behaviours/CriticalSendBallToSafe.cs */
class CriticalSendBallToSafe extends BallChasingBehaviour {
  name = "CriticalSendBallToSafe";
  target = V();
  behave(m: Match, p: Player, active: boolean) {
    if (!p.holding || m.ball.holder !== p) return false;
    const team = p.team!;
    if (team.ballProgress > 0.2) return false;
    if (!active) {
      if (!m.opp(team).players.some((o) => m.time >= o.disabledUntil && o.pos.distanceTo(p.pos) < 3)) return false;
      const f = AI.mdir(p).normalize().lerp(V(team.attackDir, 0, 0), 0.5).normalize();
      this.target.copy(flat(p.pos)).addScaledVector(f, rnd(26, 38));
    }
    if (AI.lookTo(m, p, this.target.clone().sub(flat(p.pos)))) m.pass(p, this.target.clone(), true);
    return true;
  }
}
/** Players/Behaviours/AbstractTeammatesShouldBeware.cs + JoinTheAttackBehaviour.cs */
class JoinTheAttackBehaviour extends BallChasingBehaviour {
  name = "JoinTheAttackBehaviour";
  tac = V();
  constructor(public curve: JC, public pct: number, public power: number) { super(); }
  behave(m: Match, p: Player, active: boolean) {
    if (!AI.shouldIAttack(m, p) || p.caughtInOffside) return false;
    const c = ctx(m, p), bp = c.team.ballProgress;
    if (bp < 0.5) return false;
    if (!active) {
      if (AI.isPositionOffside(c.team, p.pos.x + c.dirX, c.offsideLine)) return false;
      const tac = AI.getFieldPosition(m, p, c.ball.holder?.team === c.team, c.tb, c.ball.pos, null);
      const lerper = ES.JoinTheAttackCurves[this.curve](bp);
      const tx = THREE.MathUtils.lerp(c.ball.pos.x - c.dirX, c.offsideLine - c.dirX, clamp(this.pct * bp, 0, 1));
      tac.x = lerp(tac.x, tx, this.power * TT.JoinAttackPowerByFieldProgressCurve(bp));
      this.tac.copy(tac.lerp(c.targetGoal, clamp(lerper, 0, 1)));
    }
    // CanIJoinAttack
    if (AI.amITheChaser(m, p, this)[0] !== CH.None || (p.fieldProgress > 0.35 && AI.shouldIBeware(m, p))) return false;
    if (AI.ballGoingOutside(m, p)) return false;
    if (p.pos.x < 1 || p.pos.x > FIELD_X - 1) return false;
    const mt = bp < 0.35 ? MT.Relax : bp < 0.55 ? MT.Normal : MT.Best;
    this.tac.copy(AI.avoidMarkers(m, p, c.mates, this.tac, 5));
    return !AI.go(m, p, this.tac, true, mt);
  }
}
/** Players/Behaviours/MarkTheLastGuy.cs */
class MarkTheLastGuy extends BallChasingBehaviour {
  name = "MarkTheLastGuy";
  target: Player | null = null;
  behave(m: Match, p: Player, active: boolean) {
    if (p.holding || !AI.shouldIAttack(m, p) || p.team!.ballProgress < 0.5) return false;
    if (!active) { this.target = AI.shouldIBeware(m, p); if (!this.target) return false; }
    const tp = flat(this.target!.pos), og = V(p.team!.ownGoalX, 0, GOAL_MID);
    let target = tp.clone().addScaledVector(og.sub(tp).normalize(), 5);
    target = AI.avoidMarkers(m, p, p.team!.players, target, 3);
    AI.focusToBall(m, p);
    AI.go(m, p, target, false, MT.Best);
    return true;
  }
}
/** Players/Behaviours/TryToTackleBehaviour.cs */
class TryToTackleBehaviour extends Behaviour {
  name = "TryToTackleBehaviour";
  index = -1;
  behave(m: Match, p: Player, active: boolean) {
    const c = ctx(m, p), h = c.ball.holder;
    if (!h || h.team === c.team || !AI.roughValidated(c.tb) || c.ball.pos.y > 0.5) return false;
    if (!active) {
      const n = Math.round(PRESETS[c.tb].howManyPlayersWillChaseTheBall(c.team.ballProgress));
      if (n < 0) return false;
      // second-man press of the user (held "press"): that team-mate is always picked
      const best = AI.bestOptionsToTargetPlayer(m, h, c.mates, c.team.ballProgress, n);
      this.index = m.pressMate === p ? 0 : best.indexOf(p);
      if (this.index < 0 || (p.isGK && this.index !== 0)) return false;
    }
    const hd = AI.mdir(h).normalize();
    const toGoalDot = C.tackleDot(hd.dot(c.ownGoal.clone().sub(flat(h.pos)).normalize()));
    const dot = hd.dot(flat(h.pos).sub(flat(p.pos)).normalize());
    const g = C.tackleDot(dot) * toGoalDot;
    const pr = AI.predicter(p, h.pos, h.vel);
    pr.addScaledVector(p.posMistake, pr.distanceTo(flat(p.pos)) * 0.05);
    let fin = pr.lerp(c.ownGoal, clamp(g, 0, 1));
    if (this.index > 0) fin = AI.avoidMarkers(m, p, c.mates, fin, 3);
    AI.go(m, p, fin, true);
    p.jockey = h.pos.distanceTo(p.pos) < 4;
    if (dot < -0.25 && h.pos.distanceTo(p.pos) < TACKLING_DISTANCE / 1.5 && !h.gkUntouchable) { m.tackle(p, h); return false; }
    return true;
  }
}
/** Players/Behaviours/RunBehindDefenseLineBehaviour.cs */
class RunBehindDefenseLineBehaviour extends Behaviour {
  name = "RunBehindDefenseLineBehaviour";
  run = V();
  behave(m: Match, p: Player, active: boolean) {
    const c = ctx(m, p), h = c.ball.holder;
    if (!h || h === p || h.team !== c.team) { this.force = false; return false; }
    if (!active) {
      if (p.isInOffside) { this.force = false; return false; }
      const dh = p.pos.distanceTo(h.pos), dl = Math.abs(p.pos.x - c.offsideLine);
      if (dh < 30 && dl > 5 && dl < 10) { this.run.copy(c.targetGoal).sub(flat(p.pos)).normalize().multiplyScalar(5); this.force = true; }
      else return false;
    }
    if (p.isInOffside) { this.force = false; return false; }
    const target = AI.avoidMarkers(m, p, c.mates, flat(p.pos).add(this.run), 5);
    AI.go(m, p, target, true);
    return true;
  }
}
/** Players/Behaviours/BecomeAPassOptionBehaviour.cs */
class BecomeAPassOptionBehaviour extends Behaviour {
  name = "BecomeAPassOptionBehaviour";
  next = 0; target = V();
  static DIRS = [V(1, 0, 0), V(1, 0, 1), V(1, 0, -1), V(-1, 0, 0), V(-1, 0, 1), V(-1, 0, -1), V(0, 0, 1), V(0, 0, -1)];
  behave(m: Match, p: Player, active: boolean) {
    if (p.holding) return false;
    const c = ctx(m, p);
    if (!active) {
      const h = c.ball.holder;
      if (!h || h.team !== c.team || !(this.next < c.t)) return false;
      const hp = flat(h.pos);
      const closest = c.mates.filter((x) => x !== h && !x.isGK && hp.distanceTo(flat(x.pos)) < 15 && Math.abs(hp.x - x.pos.x) > 10)
        .sort((a, b) => hp.distanceTo(flat(a.pos)) - hp.distanceTo(flat(b.pos)))[0];
      if (closest !== p) return false;
      // IsInBounds is called on the direction itself (sic): only (1,0,0) and (1,0,1) can pass
      const dirs = BecomeAPassOptionBehaviour.DIRS.slice().sort((a, b) => hp.clone().addScaledVector(a, 10).distanceTo(flat(p.pos)) - hp.clone().addScaledVector(b, 10).distanceTo(flat(p.pos)))
        .slice(0, 3).filter((d) => !(d.x <= 0 || d.x >= FIELD_X || d.z >= FIELD_Z || d.z < 0));
      for (const d of dirs) {
        const cp = hp.clone().addScaledVector(d, 10);
        const inBox = m.allPlayers.filter((x) => Math.abs(x.pos.x - cp.x) < 3 && Math.abs(x.pos.z - cp.z) < 3);
        if (inBox.length === 0 || (inBox.length === 1 && inBox[0] === h)) { active = true; this.target.copy(cp); this.next = c.t + 10; break; }
      }
      if (!active) return false;
    }
    if (p.isInOffside || AI.ballGoingOutside(m, p)) return false;
    this.target.copy(AI.avoidMarkers(m, p, c.mates, this.target, 5));
    return AI.go(m, p, this.target, false); // (sic) active only once reached
  }
}
/** Players/Behaviours/IsInOffsideBehaviour.cs */
class IsInOffsideBehaviour extends Behaviour {
  name = "IsInOffsideBehaviour";
  behave(m: Match, p: Player, _a: boolean) {
    if (!p.caughtInOffside) return false;
    const v = flat(m.ball.vel); if (v.lengthSq() > 1e-6) v.normalize();
    v.applyAxisAngle(V(0, 1, 0), THREE.MathUtils.degToRad(p.pos.z > FIELD_Z / 2 ? -90 : 90)); // Quaternion.Euler(0, ±90) (left-handed)
    AI.go(m, p, flat(p.pos).addScaledVector(v, 10), true, MT.Relax);
    return true;
  }
}
/** AbstractTacticalPositioning: smoothed target */
abstract class TacticalBase extends Behaviour {
  tp = V(); has = false;
  setTarget(m: Match, v: THREE.Vector3) {
    if (!this.has) { this.tp.copy(v); this.has = true; }
    else this.tp.lerp(v, Math.min(1, m.dt * rnd(0.5, 1.5)));
    return this.tp;
  }
  static required(a: THREE.Vector3, b: THREE.Vector3) { const d = flat(a).distanceTo(flat(b)); return d > 4 ? MT.Best : d > 2 ? MT.Normal : MT.Relax; }
}
/** Players/Behaviours/TacticalPositioningBehaviour.cs */
class TacticalPositioningBehaviour extends TacticalBase {
  name = "TacticalPositioningBehaviour";
  behave(m: Match, p: Player, _a: boolean) {
    const c = ctx(m, p);
    const tac = AI.getFieldPosition(m, p, c.ball.holder?.team === c.team, c.tb, c.ball.pos, p.markingTarget);
    const tp = this.setTarget(m, tac);
    let mt = c.tb === TB.WaitingForOpponentGK ? MT.Best : MT.Normal;
    if (mt !== MT.Best) mt = TacticalBase.required(p.pos, tp);
    if (p.caughtInOffside) mt = MT.Relax;
    const target = AI.avoidMarkers(m, p, c.mates, tp, 3);
    AI.go(m, p, target, false, mt);
    AI.focusToBall(m, p);
    return true;
  }
}
/** Players/Behaviours/DefensiveTacticalPositioningBehaviour.cs */
class DefensiveTacticalPositioningBehaviour extends TacticalBase {
  name = "DefensiveTacticalPositioningBehaviour";
  behave(m: Match, p: Player, _a: boolean) {
    const c = ctx(m, p), bpos = c.ball.pos;
    const tac = AI.getFieldPosition(m, p, c.ball.holder?.team === c.team, c.tb, bpos, p.markingTarget);
    let noOff = false;
    const holderTeam = c.ball.holder?.team ?? null;
    if (holderTeam !== c.team) {
      if (c.dirX > 0 && tac.x > bpos.x - 5) { noOff = true; tac.x = THREE.MathUtils.lerp(tac.x, bpos.x - 5, 0.5); }
      else if (c.dirX < 0 && tac.x < bpos.x + 5) { noOff = true; tac.x = THREE.MathUtils.lerp(tac.x, bpos.x + 5, 0.5); }
    }
    if (!noOff) {
      const lh = c.mates.filter((x) => !x.isGK && x !== p && AI.isFront(x, bpos, -2))
        .sort((a, b) => (c.dirX > 0 ? a.pos.x - b.pos.x : b.pos.x - a.pos.x))[0];
      if (lh && AI.isFront(p, lh.pos)) tac.x = lh.pos.x;
    }
    let mt = TacticalBase.required(p.pos, tac);
    if (c.tb === TB.WaitingForTeamGK) mt = MT.Normal;
    if (p.caughtInOffside) mt = MT.Relax;
    const tp = this.setTarget(m, tac);
    AI.go(m, p, tp, false, mt);
    AI.focusToBall(m, p);
    return true;
  }
}
/** Players/Behaviours/StrikerTacticalPositioningBehaviour.cs */
class StrikerTacticalPositioningBehaviour extends TacticalBase {
  name = "StrikerTacticalPositioningBehaviour";
  behave(m: Match, p: Player, _a: boolean) {
    const c = ctx(m, p);
    if (c.tb !== TB.Attacking || c.ball.holder === p) return false;
    const tac = AI.getFieldPosition(m, p, c.ball.holder?.team === c.team, c.tb, c.ball.pos, null);
    const bx = c.ball.pos.x - c.dirX;
    if (c.dirX > 0 && tac.x < bx) tac.x = bx; else if (c.dirX < 0 && tac.x > bx) tac.x = bx;
    const tp = this.setTarget(m, tac);
    let mt = AI.isFront(p, c.ball.pos) ? MT.Best : MT.Normal;
    if (mt !== MT.Best) mt = TacticalBase.required(p.pos, tp);
    if (p.caughtInOffside) mt = MT.Relax;
    const target = AI.avoidMarkers(m, p, c.mates, tp, 3);
    AI.go(m, p, target, false, mt);
    AI.focusToBall(m, p);
    return true;
  }
}
/** Players/Behaviours/OurGKDegageBehaviour.cs / OpponentGKDegageBehaviour.cs: spread while a keeper holds it */
class GKDegageWaitBehaviour extends Behaviour {
  constructor(public ours: boolean, public name: string) { super(); }
  behave(m: Match, p: Player, _a: boolean) {
    const h = m.ball.holder;
    if (!h || !h.isGK || !h.gkUntouchable || (h.team === p.team) !== this.ours) return false;
    const tac = AI.getFieldPosition(m, p, false, this.ours ? TB.WaitingForTeamGK : TB.WaitingForOpponentGK, m.ball.pos, null);
    const d = tac.distanceTo(flat(p.pos));
    AI.go(m, p, tac, false, Math.round((this.ours ? C.ourGKMove : C.oppGKMove)(d)) as MT);
    AI.focusToBall(m, p);
    return true;
  }
}

// ---------------------------------------------------------------------------------------- GK (Positions/GK.cs)
/** GK/GKBallHoldStay.cs */
class GKBallHoldStay extends Behaviour {
  name = "GKBallHoldStay";
  timer = 0; expired = false;
  behave(m: Match, p: Player, _a: boolean) {
    if (!p.gkUntouchable || m.ball.holder !== p) { this.timer = 0; this.expired = false; return false; }
    if (this.expired) return false;
    const t = m.time;
    if (this.timer === 0) this.timer = t + rnd(1.25, 3);
    if (m.opp(p.team!).players.some((o) => o.pos.distanceTo(p.pos) < 10 || !AI.isFront(p, o.pos))) this.timer = t + 1;
    AI.stop(m, p);
    AI.lookTo(m, p, V(p.team!.attackDir, 0, 0));
    this.expired = !(this.timer > t);
    return !this.expired;
  }
}
/** GK/GKGoToPenaltyPoint.cs */
class GKGoToPenaltyPoint extends Behaviour {
  name = "GKGoToPenaltyPoint";
  skip = false; target: THREE.Vector3 | null = null; mt = MT.Best;
  behave(m: Match, p: Player, _a: boolean) {
    if (!p.gkUntouchable) { this.skip = false; this.target = null; return false; }
    if (this.skip) { this.target = null; return false; }
    const team = p.team!;
    if (!this.target) {
      this.target = V(team.ownGoalX + team.attackDir * 8, 0, GOAL_MID + 4); // + Random.Range(4, 4) on z
      this.mt = irnd(0, 100) < 50 ? MT.Best : MT.Normal;
      if (!AI.isFront(p, this.target)) { this.skip = true; return false; }
    }
    if (AI.go(m, p, this.target, true, this.mt)) { this.skip = true; return false; }
    return true;
  }
}
/** GK/GKDegage.cs: stop, wait BALL_HIT_DELAYER, kick to one of the most advanced team-mates + DEGAGE_SPEED_MOD */
class GKDegage extends Behaviour {
  name = "GKDegage";
  timer = 0; hitter = false; target: Player | null = null;
  behave(m: Match, p: Player, active: boolean) {
    if (m.ball.holder !== p && !this.hitter) return false;
    if (m.ball.holder !== p) { this.hitter = false; this.force = false; this.target = null; return false; }
    if (!active && !p.gkUntouchable) return false;
    if (p.moveSpeed > 0.1) { AI.stop(m, p); p.targetMoveSpeed = 0; return true; }
    const t = m.time;
    if (!this.hitter) { this.timer = t + 0.45; this.force = true; this.hitter = true; } // (the asset drops the ball here: the AA take keeps it in the hands)
    if (this.timer > t) return true;
    if (!this.target) this.target = AI.findAOpponentToPass(m, p);
    if (!this.target) { this.hitter = false; this.force = false; return false; }
    const dir = flat(this.target.pos).sub(flat(p.pos)).normalize();
    if (AI.lookTo(m, p, dir)) {
      this.hitter = false; this.timer = 0; this.force = false;
      AI.gkKick(m, p, flat(this.target.pos).addScaledVector(dir, 15));
      this.target = null;
    }
    return true;
  }
}
/** GK/GKSendAway.cs: holding without protection (back-pass) → long ball to an advanced team-mate */
class GKSendAway extends Behaviour {
  name = "GKSendAway";
  target: Player | null = null;
  behave(m: Match, p: Player, active: boolean) {
    if (p.gkUntouchable || m.ball.holder !== p) return false;
    if (!active) { this.target = AI.findAOpponentToPass(m, p); if (!this.target) return false; }
    if (!this.target) return false;
    if (AI.lookTo(m, p, flat(this.target.pos).sub(flat(p.pos)))) { m.pass(p, flat(this.target.pos), true); this.target = null; }
    return true;
  }
}
/** GK/GKShieldBehaviour.cs */
class GKShieldBehaviour extends BallChasingBehaviour {
  name = "GKShieldBehaviour";
  onJump = false; expire = 0;
  behave(m: Match, p: Player, active: boolean) {
    const ball = m.ball, team = p.team!, t = m.time;
    if (ball.holder === p) { this.onJump = false; this.force = false; return false; }
    if (this.expire !== 0 && this.expire < t) { this.onJump = false; this.force = false; }
    if (this.onJump) { if (t >= p.actionUntil) { this.onJump = false; this.force = false; } return true; }
    const bvel = ball.holder ? ball.holder.vel : ball.vel; // (a held ball moves with its holder)
    if (bvel.length() < 10 && super.behave(m, p, false)) return true;
    const bs = flat(ball.pos), be = bs.clone().add(flat(bvel));
    const lineX = team.ownGoalX + 2 * team.attackDir;
    let go: THREE.Vector3;
    const den = be.x - bs.x, s = Math.abs(den) > 1e-6 ? (lineX - bs.x) / den : -1;
    if (!ball.holder && s >= 0 && s <= 1) {
      go = V(lineX, 0, bs.z + (be.z - bs.z) * s);
      // ShouldIJump → the AA dive (Match.gkDive) with the reaction roll
      const sp = ball.vel.length();
      const secs = bs.distanceTo(go) / (sp + 1);
      const xd = Math.abs(go.x - p.pos.x);
      if (Math.abs(go.z - GOAL_MID) <= 6 && secs < 0.6 && xd >= 0.25 && xd < 5 && AI.isFront(p, bs) && V(team.attackDir, 0, 0).dot(ball.vel.clone().normalize()) < 0
        && irnd(0, 100) < C.gkReaction(p.data.reaction)) {
        const tLine = Math.max(0.05, (p.pos.x - ball.pos.x) / (ball.vel.x || 1e-3));
        const pz = ball.pos.z + ball.vel.z * tLine;
        const py = ball.pos.y + ball.vel.y * tLine - 0.5 * GRAVITY * tLine * tLine;
        const skill = 0.75 + (p.data.reaction + p.data.positioning - 150) * 0.004;
        this.onJump = true; this.force = true; this.expire = t + 2 / Math.max(0.3, (p.data.jump ?? 70) / 100);
        if (has("Goal_HitBall_L_Succ")) m.gkDive(p, pz - p.pos.z, py, tLine, skill);
        else {
          const dz = pz - p.pos.z;
          p.dir.set(team.attackDir, 0, 0);
          p.play(py < 0.6 ? "GKBallSave_Low" : "GKJump", t, 1.1);
          p.action!.clip = py < 0.6 ? "GKBallSave_Low" : dz * -team.attackDir > 0 ? "GKJumpLeft" : "GKJumpRight";
          p.actionMove.set(0, 0, clamp(dz / Math.max(0.35, tLine), -6, 6) * skill);
          p.moveUntil = t + Math.min(0.6, tLine);
        }
        return true;
      }
    } else {
      if (!ball.holder && AI.amITheChaser(m, p, this)[0] !== CH.None) { super.behave(m, p, true); return true; }
      // GKSettings.GKPosition
      const bp = team.ballProgress;
      const fwd = ES.shieldForwardRadiusCurve(bp);
      const side = ES.shieldSideLengthCurve(be.z / FIELD_Z) * ES.shieldSideByForwardCurve(bp) + FIELD_Z / 2;
      go = V(team.ownGoalX + fwd * team.attackDir, 0, side);
    }
    go.addScaledVector(p.posMistake, bs.distanceTo(flat(p.pos)) * 0.1 * 0.2);
    go.x = clamp(go.x, 0, FIELD_X);
    AI.focusToBall(m, p);
    AI.go(m, p, go, false);
    return true;
  }
}

// ---------------------------------------------------------------------------------------- Positions/*.cs
const RF = RunForwardWithBallBehaviour;
const B = BEWARE;
/** PlayerBase base behaviours (set pieces / input are handled by the match flow) */
function baseBehaviours(): Behaviour[] {
  return [
    new GKDegageWaitBehaviour(true, "OurGKDegageBehaviour"), new GKDegageWaitBehaviour(false, "OpponentGKDegageBehaviour"),
    new IsInOffsideBehaviour(), new ChipShootingBehaviour(), new ShootingBehaviour(0.75, 0.5), new BoxShootBehaviour(), new BoxCrossBehaviour(), new WingDriveBehaviour(),
    RF.a(0, FC.Wingman, B.SuperCareful, false, 0, 0.4, MT.Normal),
    RF.a(0, FC.Wingman, B.Risky, false, 0.5, 0.65),
    new ShootingBehaviour(0, 1), new CrossingBehaviour(0.925, 2), new DribblingBehaviour(FC.MostlyStraight),
    RF.a(0.5, FC.EarlyToGoal, B.Careful, false), new ShootingBehaviour(0, 1.25), RF.a(0.7, FC.EarlyToGoal, B.Normal, false),
    new ShootingBehaviour(0, 1.5), new CrossingBehaviour(0.8), deadPassing(0.8, true, 5), new PassingBehaviour(0, 0.95),
    new ShootingBehaviour(0, 2.5), new CrossingBehaviour(0.925, 10), new CrossingBehaviour(0.8, 1), new CrossingBehaviour(0.7, 0.25),
    new CriticalSendBallToSafe(),
  ];
}
const tail = (): Behaviour[] => [new SendBallToSafe(), RF.a(0, FC.EarlyToGoal)];
const chase = (): Behaviour[] => [new BallChasingBehaviour(), new BallChasingWithoutCondition(), new TryToTackleBehaviour()];
const POSITION_BEHAVIOURS: Record<string, () => Behaviour[]> = {
  // Positions/Scorer.cs
  ST: () => [RF.b(1, B.Normal, FC.EarlyToGoal, 0.75), new ShootingBehaviour(), deadPassing(0.7, true, -5), deadPassing(0, true, -10), new CrossingBehaviour(),
    RF.b(1, B.Risky, FC.EarlyToGoal), new PassingBehaviour(0, 1), new ShootingBehaviour(0, 2), new CrossingBehaviour(0.7, 2), ...tail(),
    new PassAndRunBehaviour(), ...chase(), new BoxRunBehaviour(), new RunBehindDefenseLineBehaviour(), new StrikerTacticalPositioningBehaviour(), new MarkTheLastGuy(), new TacticalPositioningBehaviour()],
  // Positions/Back.cs
  LB: () => [RF.b(1, B.Careful, FC.EarlyToGoal), new ShootingBehaviour(), deadPassing(0, true, 5), new CrossingBehaviour(), RF.b(0.5, B.Normal, FC.MostlyStraight),
    new PassingBehaviour(0, 1), RF.b(1, B.Risky, FC.Wingman, 0.75), new ShootingBehaviour(0, 2), new CrossingBehaviour(0.7, 2), ...tail(),
    new PassAndRunBehaviour(), ...chase(), new JoinTheAttackBehaviour(JC.KeepX, 1, 8), new MarkTheLastGuy(), new DefensiveTacticalPositioningBehaviour()],
  // Positions/Defender.cs
  CB: () => [RF.b(1, B.Careful, FC.EarlyToGoal), new ShootingBehaviour(), deadPassing(0.7, false), new CrossingBehaviour(), RF.b(0.5, B.Careful, FC.MostlyStraight),
    deadPassing(0, true, 0), RF.b(1, B.Careful, FC.EarlyToGoal), new PassingBehaviour(0, 1), new ShootingBehaviour(0, 2), new CrossingBehaviour(0.7, 2), ...tail(),
    new PassAndRunBehaviour(), ...chase(), new JoinTheAttackBehaviour(JC.KeepX, 0.25, 0.65), new MarkTheLastGuy(), new DefensiveTacticalPositioningBehaviour()],
  // Positions/DefensiveMidfielder.cs
  DMF: () => [RF.b(1, B.Careful, FC.EarlyToGoal), new ShootingBehaviour(), deadPassing(0.7, false), new CrossingBehaviour(), RF.b(0.7, B.Careful, FC.MostlyStraight),
    RF.b(1, B.Careful, FC.EarlyToGoal), deadPassing(0, true, 0), new PassingBehaviour(0, 1), new ShootingBehaviour(0, 2), new CrossingBehaviour(0.7, 2), ...tail(),
    new PassAndRunBehaviour(), ...chase(), new JoinTheAttackBehaviour(JC.KeepX, 0.4, 1.25), new MarkTheLastGuy(), new TacticalPositioningBehaviour()],
  // Positions/Midfielder.cs (no PassAndRun in its list)
  CM: () => [deadPassing(0.5, true, 0), new ShootingBehaviour(), deadPassing(0.7, false), new CrossingBehaviour(), RF.b(0.7, B.Careful, FC.MostlyStraight),
    new PassingBehaviour(0, 1), RF.a(0, FC.EarlyToGoal), new ShootingBehaviour(0, 2), new CrossingBehaviour(0.7, 2), new SendBallToSafe(),
    ...chase(), new BoxRunBehaviour(), new BecomeAPassOptionBehaviour(), new JoinTheAttackBehaviour(JC.KeepX, 0.75, 1.25), new MarkTheLastGuy(), new TacticalPositioningBehaviour()],
  // Positions/Wing.cs
  LMF: () => [RF.b(1, B.Careful, FC.EarlyToGoal), deadPassing(0.8, true, -10), deadPassing(0, true, -5), new ShootingBehaviour(), new CrossingBehaviour(),
    RF.b(0.5, B.Careful, FC.MostlyStraight), RF.b(1, B.Careful, FC.EarlyToGoal), RF.b(1, B.Normal, FC.Wingman), new PassingBehaviour(0, 0.75),
    new ShootingBehaviour(0, 2), new CrossingBehaviour(0.7, 2), ...tail(), new PassAndRunBehaviour(), ...chase(), new BoxRunBehaviour(), new BecomeAPassOptionBehaviour(),
    new JoinTheAttackBehaviour(JC.GoalFocused, 0.5, 1.25), new MarkTheLastGuy(), new TacticalPositioningBehaviour()],
  // Positions/AttackingWing.cs
  LW: () => [RF.b(0.5, B.Careful, FC.MostlyStraight), RF.b(1, B.Careful, FC.EarlyToGoal), deadPassing(0, true, 5), new ShootingBehaviour(), deadPassing(0.8, false),
    new CrossingBehaviour(), RF.b(1, B.Normal, FC.EarlyToGoal), new PassingBehaviour(0, 1), RF.b(1, B.Risky, FC.Wingman), new ShootingBehaviour(0, 2),
    new CrossingBehaviour(0.7, 2), ...tail(), new PassAndRunBehaviour(), ...chase(), new BoxRunBehaviour(), new BecomeAPassOptionBehaviour(), new StrikerTacticalPositioningBehaviour(),
    new MarkTheLastGuy(), new TacticalPositioningBehaviour()],
  // Positions/AttackingMidfielder.cs
  AMF: () => [RF.b(1, B.Careful, FC.EarlyToGoal), new ShootingBehaviour(), deadPassing(0.8, false), new CrossingBehaviour(), RF.b(1, B.Normal, FC.EarlyToGoal),
    deadPassing(0.5, true, 0), RF.b(1, B.Risky, FC.MostlyStraight), new PassingBehaviour(0, 0.75), new ShootingBehaviour(0, 2), new CrossingBehaviour(0.7, 2), ...tail(),
    new PassAndRunBehaviour(), ...chase(), new BoxRunBehaviour(), new BecomeAPassOptionBehaviour(), new JoinTheAttackBehaviour(JC.KeepX, 0.75, 1), new MarkTheLastGuy(), new TacticalPositioningBehaviour()],
};
POSITION_BEHAVIOURS.RB = POSITION_BEHAVIOURS.LB; POSITION_BEHAVIOURS.RMF = POSITION_BEHAVIOURS.LMF; POSITION_BEHAVIOURS.RW = POSITION_BEHAVIOURS.LW;
/** Positions/GK.cs (overrides the base list) */
const gkBehaviours = (): Behaviour[] => [new GKBallHoldStay(), new GKGoToPenaltyPoint(), new GKDegage(), RF.a(0, FC.Wingman, B.Normal, false, 0.8, 0.65),
  new GKSendAway(), new BallChasingWithoutCondition(), new TryToTackleBehaviour(), new GKShieldBehaviour()];
function makeBehaviours(role: string): Behaviour[] {
  if (role === "GK") return gkBehaviours();
  const f = POSITION_BEHAVIOURS[baseRole(role)] ?? POSITION_BEHAVIOURS.CM;
  return [...baseBehaviours(), ...f()];
}

// GameTeam.PrePositionForOffensiveKickOff / PrePositionDefensiveKickOff (KickOffPositioning(_Starter).asset)
const KICKOFF_DEFENSIVE: [number, number][] = [[0.497, 0.071], [0.2217, 0.3129], [0.7766, 0.2956], [0.4975, 0.2231], [0.3454, 0.2295], [0.6562, 0.2317], [0.5195, 0.3025], [0.4167, 0.3083], [0.6224, 0.3014], [0.3388, 0.399], [0.6231, 0.3968]];
const KICKOFF_STARTER: [number, number][] = [[0.4982, 0.1584], [0.1562, 0.4715], [0.8473, 0.4671], [0.4949, 0.2915], [0.2931, 0.322], [0.6983, 0.3253], [0.4915, 0.3766], [0.3385, 0.4377], [0.6496, 0.4377], [0.5006, 0.4813], [0.8581, 0.3886]];
