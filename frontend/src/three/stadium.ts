import { PerspectiveCamera } from 'three';
import { ball, ballShadow, court, floodlights, goal, L, night, stands, surroundings, TOWER_Z } from './parts';
import { breathe, createStage, ease, mix, type StageEvents } from './stage';

const BALL_R = 0.5;
const BALL_X = 1.5;
const BALL_Z = 0.8;
const CAMERA_Z = 13;
const INTRO_MS = 3200;

/**
 * トップ画面の夜のスタジアム。floor の上端あたりに地平線を合わせる。
 * 動くのは最初の数秒と、スクロール・マウス操作の間だけ
 */
export async function startStadium(host: HTMLElement, floor: HTMLElement, { still, ...events }: StageEvents) {
  const scene = night(0, 0);
  const lights = floodlights();
  const theBall = ball(BALL_R);
  await breathe();
  const shadow = ballShadow(BALL_R);
  const pitch = court();
  await breathe();
  pitch.blades(36000, [-9, 9], [-5, 6.5], 0.07);
  await breathe();
  const { group: farGoal } = goal(3, 2, 0.8, 0.7);
  farGoal.position.z = -L / 2;
  scene.add(pitch.group, stands(), lights.group, farGoal, shadow, theBall);
  const camera = new PerspectiveCamera(40, 1, 0.1, 200);
  let played = still ? INTRO_MS : 0;
  let pointer = 0;
  let sway = 0;

  const stage = createStage(host, scene, camera, surroundings(), {
    ...events,
    layout(w, h) {
      // 文字の下の空いた部分に地平線が来るよう、画角は変えずに絵だけを上下にずらす
      const focal = floor.offsetHeight * 2;
      const horizon = h - floor.offsetHeight * 0.64;
      camera.fov = (Math.atan(h / 2 / focal) * 360) / Math.PI;
      camera.setViewOffset(w, h, 0, h / 2 - horizon, w, h);
      // 狭い画面では、照明をボタンに重ならない高さに抑える
      const halfWidth = (w / 2 / focal) * (CAMERA_Z - TOWER_Z);
      lights.place(Math.min(halfWidth * (w < 1200 ? 0.84 : 0.92), 34), w < 1200 ? 10.5 : 18);
    },
    frame(ms, slow) {
      played = slow ? INTRO_MS : Math.min(played + ms, INTRO_MS);
      const t = played / INTRO_MS;
      const down = ease(t);
      const roll = ease(Math.min(t * 1.08, 1));
      const scrolled = still ? 0 : Math.min(scrollY / host.clientHeight, 1);
      sway += (pointer - sway) * 0.08;
      camera.position.set(mix(-7, 0, down) + sway, mix(15, 3.2, down) + scrolled * 1.5, mix(24, CAMERA_Z, down));
      camera.rotation.y = mix(-0.24, 0, down) + sway * 0.03;
      const x = mix(-11, BALL_X, roll);
      theBall.position.set(x, BALL_R, BALL_Z);
      theBall.rotation.set(0.4, 0.3, -(x - BALL_X) / BALL_R + 0.2);
      shadow.position.x = x;
      shadow.position.z = BALL_Z;
      return t < 1 || Math.abs(pointer - sway) > 0.01;
    },
  });
  if (!still) {
    const { signal, request } = stage;
    addEventListener('scroll', request, { signal, passive: true });
    host.addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'mouse') return;
      pointer = (e.clientX / innerWidth - 0.5) * 3;
      request();
    }, { signal });
  }
  return stage;
}
