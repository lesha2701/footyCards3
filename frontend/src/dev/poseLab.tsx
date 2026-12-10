/** Dev only: one footballer of «Тренировка 3D» close up on a loop
 * (`/training-lab.html?pose=run&yaw=2.6&t=0.3`): `t` freezes the clip there;
 * `strip=0.1&from=0.4` lays six frames of the clip every 0.1 s from 0.4 s in a row (its duration
 * goes to `window.__clipDuration`). */
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useState } from "react";

import { Lights } from "@/components/freeKick3d/FreeKickScene3D";
import { loadMatchAssets, type MatchAssets } from "@/components/pigball/assets";
import { Poser } from "@/components/training3d/poses";
import { trainingSquad } from "@/components/training3d/kit";
import TrainingGround from "@/components/training3d/TrainingGround";

function Man({ assets, clip, yaw, freeze }: { assets: MatchAssets; clip: string; yaw: number; freeze: number | null }) {
  const squad = useMemo(() => trainingSquad(assets), [assets]);
  const poser = useMemo(() => new Poser(assets.baked, 1), [assets]);
  const camera = useThree((s) => s.camera);
  useEffect(() => {
    poser.play(0, clip, { loop: true, fade: 0, at: freeze ?? 0 });
    camera.position.set(0, 1.3, 3.2);
    camera.lookAt(0, 1, 0);
  }, [poser, clip, freeze, camera]);
  useFrame((_, dt) => {
    poser.update(freeze === null ? dt : 0);
    squad.set(0, 0, 0, 0, yaw, poser.pose[0], true);
    squad.commit();
  });
  return <primitive object={squad.group} />;
}

function Strip({ assets, clip, yaw, step, from }: { assets: MatchAssets; clip: string; yaw: number; step: number; from: number }) {
  const poser = useMemo(() => new Poser(assets.baked, 1), [assets]);
  const n = Math.min(6, Math.ceil((poser.duration(clip) - from) / step) + 1);
  const posers = useMemo(() => Array.from({ length: n }, () => new Poser(assets.baked, 1)), [assets, n]);
  const camera = useThree((s) => s.camera);
  useEffect(() => {
    (window as unknown as { __clipDuration: number }).__clipDuration = poser.duration(clip);
    posers.forEach((p, i) => p.play(0, clip, { fade: 0, at: from + i * step }));
    camera.position.set(((n - 1) * 1.6) / 2, 2.2, 9 + n * 0.5);
    camera.lookAt(((n - 1) * 1.6) / 2, 0.8, 0);
  }, [poser, posers, clip, step, from, n, camera]);
  return <StripMen assets={assets} posers={posers} yaw={yaw} />;
}

function StripMen({ assets, posers, yaw }: { assets: MatchAssets; posers: Poser[]; yaw: number }) {
  const squads = useMemo(() => posers.map(() => trainingSquad(assets)), [assets, posers]);
  useFrame(() => {
    posers.forEach((p, i) => {
      p.update(0);
      squads[i].set(0, i * 1.6, 0, 0, yaw, p.pose[0], true);
      squads[i].commit();
    });
  });
  return (
    <>
      {squads.map((sq, i) => (
        <primitive key={i} object={sq.group} />
      ))}
    </>
  );
}

export default function PoseLab() {
  const q = new URLSearchParams(window.location.search);
  const [assets, setAssets] = useState<MatchAssets | null>(null);
  useEffect(() => {
    void loadMatchAssets(() => {}).then(setAssets);
  }, []);
  const t = q.get("t");
  return (
    <div style={{ position: "fixed", inset: 0 }}>
      <Canvas camera={{ fov: 40 }} gl={{ antialias: true }}>
        <Lights quality="high" time="day" />
        <TrainingGround quality="high" />
        {assets && q.get("strip") !== null && (
          <Strip assets={assets} clip={q.get("pose") ?? "run"} yaw={Number(q.get("yaw") ?? 0)} step={Number(q.get("strip"))} from={Number(q.get("from") ?? 0)} />
        )}
        {assets && q.get("strip") === null && <Man assets={assets} clip={q.get("pose") ?? "run"} yaw={Number(q.get("yaw") ?? 2.6)} freeze={t === null ? null : Number(t)} />}
      </Canvas>
    </div>
  );
}
