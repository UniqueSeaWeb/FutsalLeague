import {
  CanvasTexture, CylinderGeometry, DoubleSide, DynamicDrawUsage, Group, InstancedMesh, Mesh, MeshBasicMaterial, Object3D, Color,
  PerspectiveCamera, PlaneGeometry, RepeatWrapping, Vector3,
} from 'three';
import { ball, ballShadow, court, floodlights, L, night, stands, texture, TOWER_Z } from './parts';
import { createStage, ease, mix, type StageEvents } from './stage';

// ゴール裏から見た場面。原点はネットの足元、手前が +z
const GOAL_W = 3;
const GOAL_H = 2;
const DEPTH = 1.1; // ゴールの枠からネットまで
const SLOPE = 0.36; // ネットの裾は上より手前に張る
const EYE = 1.2;
const CAMERA_Z = 5;
const R = 0.17; // 見やすいよう実物より大きくする

const STEP = 1 / 120;
const SHOT = new Vector3(-1.1, R, -11);
const AIM = new Vector3(0.72, 1.36, -R);
const FLIGHT = 0.7;
const GRAVITY = 9.8;
const END = 3.5;

const NX = 48;
const NY = 32;
const base = (y: number) => SLOPE * (1 - y / GOAL_H);

/** ネットの網目。size は縦横のメートル */
function mesh(width: number, height: number, map: CanvasTexture, [nx, ny] = [1, 1]) {
  const own = map.clone();
  own.repeat.set(Math.round(width / 0.15), Math.round(height / 0.15));
  return new Mesh(new PlaneGeometry(width, height, nx, ny), new MeshBasicMaterial({ map: own, transparent: true, side: DoubleSide, depthWrite: false }));
}

function goalFromBehind() {
  const group = new Group();
  const weave = texture(64, 64, (g) => {
    g.strokeStyle = 'rgb(255 255 255 / .8)';
    g.lineWidth = 7;
    g.strokeRect(0, 0, 64, 64);
  });
  weave.wrapS = weave.wrapT = RepeatWrapping;
  weave.anisotropy = 4;
  const bar = (length: number, radius: number, color: string, x: number, y: number, z: number, turn: 'x' | 'z' | null) => {
    const m = new Mesh(new CylinderGeometry(radius, radius, length, 12), new MeshBasicMaterial({ color }));
    m.position.set(x, y, z);
    if (turn) m.rotation[turn] = Math.PI / 2;
    group.add(m);
  };
  const half = GOAL_W / 2;
  for (const x of [-half, half]) {
    bar(GOAL_H, 0.05, '#fff', x, GOAL_H / 2, -DEPTH, null);
    bar(DEPTH, 0.02, '#9dc4bd', x, GOAL_H, -DEPTH / 2, 'x');
    const side = mesh(DEPTH, GOAL_H, weave);
    side.position.set(x, GOAL_H / 2, -DEPTH / 2);
    side.rotation.y = Math.PI / 2;
    group.add(side);
  }
  bar(GOAL_W + 0.1, 0.05, '#fff', 0, GOAL_H, -DEPTH, 'z');
  bar(GOAL_W, 0.02, '#9dc4bd', 0, GOAL_H, 0, 'z');
  const roof = mesh(GOAL_W, DEPTH, weave);
  roof.position.set(0, GOAL_H, -DEPTH / 2);
  roof.rotation.x = Math.PI / 2;
  const net = mesh(GOAL_W, GOAL_H, weave, [NX, NY]);
  net.position.y = GOAL_H / 2;
  net.renderOrder = 2; // 手前のネットはボールより後に描く
  net.frustumCulled = false;
  weave.dispose();
  group.add(roof, net);
  return { group, net };
}

/** ゴールの両脇から上がる紙吹雪 */
function confetti(count: number) {
  const paper = new InstancedMesh(new PlaneGeometry(0.07, 0.1), new MeshBasicMaterial({ side: DoubleSide }), count);
  paper.instanceMatrix.setUsage(DynamicDrawUsage);
  paper.frustumCulled = false;
  const colors = ['#fabf00', '#fde599', '#fff', '#3fb5a3', '#008673'].map((c) => new Color(c));
  for (let i = 0; i < count; i++) paper.setColorAt(i, colors[i % colors.length]!);
  let seed = 11;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const bits = Array.from({ length: count }, (_, i) => {
    const side = i % 2 ? 1 : -1;
    return {
      start: new Vector3(side * (GOAL_W / 2 + 0.3), 0.1, mix(-0.8, 1, random())),
      speed: new Vector3(-side * mix(-0.5, 2.4, random()), mix(3, 7, random()), mix(-0.4, 0.6, random())),
      spin: mix(4, 12, random()), at: new Vector3(), v: new Vector3(),
    };
  });
  const o = new Object3D();
  return {
    paper,
    reset() { for (const b of bits) { b.at.copy(b.start); b.v.copy(b.speed); } },
    step(dt: number) {
      for (const b of bits) {
        if (b.at.y <= 0.02 && b.v.y < 0) continue;
        b.v.y -= 6 * dt;
        b.v.multiplyScalar(1 - 1.8 * dt); // 軽いので空気で減速する
        b.at.addScaledVector(b.v, dt);
        b.at.y = Math.max(b.at.y, 0.02);
      }
    },
    place(time: number) {
      bits.forEach((b, i) => {
        const landed = b.at.y <= 0.02;
        o.position.copy(b.at);
        o.rotation.set(landed ? Math.PI / 2 : time * b.spin, landed ? 0 : time * b.spin * 0.6, i);
        o.scale.setScalar(time > 0 ? 1 : 0);
        o.updateMatrix();
        paper.setMatrixAt(i, o.matrix);
      });
      paper.instanceMatrix.needsUpdate = true;
    },
  };
}

/** シュートがゴールに入り、ネットが揺れる。area の範囲にゴールを収める。goal のときに onGoal を呼ぶ */
export function startWinner(host: HTMLElement, area: HTMLElement, { still, onGoal, ...events }: StageEvents & { onGoal: () => void }) {
  const scene = night();
  const lights = floodlights();
  const pitch = new Group();
  pitch.add(court(), stands(), lights.group);
  pitch.position.z = -DEPTH - L / 2;
  const ground = new Mesh(new PlaneGeometry(80, 24), new MeshBasicMaterial({ color: '#004d42' }));
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.03;
  const line = new Mesh(new PlaneGeometry(20, 0.1), new MeshBasicMaterial({ color: '#fff' }));
  line.rotation.x = -Math.PI / 2;
  line.position.set(0, 0.005, -DEPTH);
  const { group, net } = goalFromBehind();
  const theBall = ball(R);
  const shadow = ballShadow(R);
  const papers = confetti(140);
  scene.add(pitch, ground, line, group, shadow, theBall, papers.paper);
  const camera = new PerspectiveCamera(40, 1, 0.1, 200);

  // ネットは「面の膨らみ」を格子で持ち、波として伝える
  const size = (NX + 1) * (NY + 1);
  const bulge = new Float32Array(size);
  const speed = new Float32Array(size);
  const cell = GOAL_W / NX;
  const at = new Vector3();
  const v = new Vector3();
  let time = 0; // 演出の中の時間（秒）。スローの間はゆっくり進む
  let scored = false;

  const reset = () => {
    time = 0;
    scored = false;
    bulge.fill(0);
    speed.fill(0);
    at.copy(SHOT);
    v.copy(AIM).sub(SHOT).divideScalar(FLIGHT);
    v.y += (GRAVITY * FLIGHT) / 2;
    papers.reset();
  };

  const step = () => {
    time += STEP;
    v.y -= GRAVITY * STEP;
    at.addScaledVector(v, STEP);
    const depth = at.z + R - base(at.y);
    if (depth > 0) {
      scored = true;
      // 伸びるときは強く受け止め、戻るときは弱く押し返す
      v.z -= (depth * (v.z > 0 ? 150 : 30) + v.z * 5) * STEP;
      v.x *= 1 - 6 * STEP;
      v.y *= 1 - 4 * STEP;
    }
    if (at.y < R) {
      at.y = R;
      v.y = Math.abs(v.y) > 0.6 ? -v.y * 0.4 : 0;
      v.x *= 0.94;
      v.z *= 0.94;
    }
    if (!scored) return;
    papers.step(STEP);
    for (let j = 1; j < NY; j++) {
      for (let i = 1; i < NX; i++) {
        const k = j * (NX + 1) + i;
        const pull = (bulge[k - 1]! + bulge[k + 1]! + bulge[k - NX - 1]! + bulge[k + NX + 1]! - 4 * bulge[k]!) / (cell * cell);
        speed[k]! += (pull * 14 - bulge[k]! * 10 - speed[k]! * 3.2) * STEP;
      }
    }
    for (let j = 1; j < NY; j++) {
      const y = GOAL_H * (1 - j / NY);
      for (let i = 1; i < NX; i++) {
        const k = j * (NX + 1) + i;
        bulge[k]! += speed[k]! * STEP;
        const far = Math.hypot((i / NX - 0.5) * GOAL_W - at.x, y - at.y);
        if (far >= R) continue;
        const touch = at.z + Math.sqrt(R * R - far * far) - base(y);
        if (bulge[k]! < touch) {
          bulge[k] = touch;
          speed[k] = Math.max(v.z, 0);
        }
      }
    }
  };

  const show = (real: number) => {
    const points = net.geometry.attributes.position!;
    for (let k = 0; k < size; k++) points.setZ(k, base(points.getY(k) + GOAL_H / 2) + bulge[k]!);
    points.needsUpdate = true;
    theBall.position.copy(at);
    theBall.rotation.set(-at.z * 2.4, 0.4, at.x * 3);
    shadow.position.set(at.x, 0.012, at.z);
    shadow.material.opacity = 1 / (1 + at.y * 2);
    papers.place(scored ? time - FLIGHT : 0);
    const near = ease(Math.min(real / 1400, 1));
    const hit = time - FLIGHT;
    const shake = hit > 0 && !still ? Math.exp(-hit * 9) * Math.sin(hit * 90) * 0.03 : 0;
    camera.position.set(mix(-0.9, 0, near) + shake, EYE + shake, mix(CAMERA_Z + 1.2, CAMERA_Z, near));
  };

  let real = 0;
  let rest = 0;
  reset();
  if (still) {
    while (time < FLIGHT + 0.12) step(); // ネットが一番伸びた瞬間の絵
    real = 1e4;
  }

  const stage = createStage(host, scene, camera, {
    ...events,
    layout(w, h) {
      const box = { x: area.offsetLeft + area.offsetWidth / 2, bottom: area.offsetTop + area.offsetHeight, w: area.offsetWidth, h: area.offsetHeight };
      const focal = CAMERA_Z * Math.min((box.w * 0.9) / (GOAL_W + 0.2), (box.h * 0.88) / (GOAL_H + 0.1));
      const horizon = box.bottom - (focal * EYE) / CAMERA_Z;
      camera.fov = (Math.atan(h / 2 / focal) * 360) / Math.PI;
      camera.setViewOffset(w, h, w / 2 - box.x, h / 2 - horizon, w, h);
      const away = CAMERA_Z - TOWER_Z - pitch.position.z;
      lights.place(Math.min(((Math.min(box.x, w - box.x) * 0.84) / focal) * away, 34), Math.min(EYE + ((horizon - 32) / focal) * away, 18)); // 上が切れない高さにする
    },
    frame(ms, slow) {
      if (still) { show(real); return false; }
      real += ms;
      if (real > 400) { // ひと呼吸おいてから蹴る
        const hit = time - FLIGHT;
        rest += (ms / 1000) * (hit < -0.02 || hit > 0.4 ? 1 : hit < 0.16 ? 0.2 : 0.56);
        const before = scored;
        while ((rest > STEP || slow) && time < END) { step(); rest -= STEP; }
        if (scored && !before) onGoal();
      }
      show(real);
      return time < END;
    },
  });
  return {
    ...stage,
    replay() {
      real = rest = 0;
      reset();
      stage.request();
    },
  };
}
