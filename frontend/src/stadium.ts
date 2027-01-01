import {
  AdditiveBlending, BoxGeometry, BufferAttribute, BufferGeometry, CanvasTexture, Color, ConeGeometry, CylinderGeometry, DirectionalLight, Fog,
  Group, HemisphereLight, InstancedMesh, LineBasicMaterial, LineSegments, type Material, Mesh, MeshBasicMaterial, MeshStandardMaterial, Object3D,
  PerspectiveCamera, PlaneGeometry, Points, PointsMaterial, Scene, SphereGeometry, Sprite, SpriteMaterial, SRGBColorSpace, Vector3, WebGLRenderer,
} from 'three';

// 長さの単位はメートル。コートは 20×40、原点が中央、奥が -z
const W = 20;
const L = 40;
const NIGHT = '#00231e';
const BALL_R = 0.5;
const BALL_X = 1.5;
const BALL_Z = 0.8;
const TOWER_Z = -37; // 奥の観客席の裏
const CAMERA_Z = 13;
const INTRO_MS = 3200;

function texture(width: number, height: number, draw: (g: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  draw(canvas.getContext('2d')!);
  const t = new CanvasTexture(canvas);
  t.colorSpace = SRGBColorSpace;
  return t;
}

/** コートの床。線と、照明が当たって明るい部分を1枚の絵にしておく（実際に光を計算するより軽い） */
function court() {
  const M = 4; // 線の外側の余白
  const S = 40; // 1mあたりのピクセル数
  const t = texture((W + M * 2) * S, (L + M * 2) * S, (g) => {
    g.scale(S, S);
    g.fillStyle = '#004d42';
    g.fillRect(0, 0, W + M * 2, L + M * 2);
    g.translate(M, M);
    for (let i = 0; i < 10; i++) {
      g.fillStyle = i % 2 ? '#008673' : '#007a69';
      g.fillRect(0, i * 4, W, 4);
    }
    g.strokeStyle = g.fillStyle = '#fff';
    g.lineWidth = 0.14;
    g.strokeRect(0, 0, W, L);
    g.beginPath();
    g.moveTo(0, L / 2);
    g.lineTo(W, L / 2);
    g.moveTo(W / 2 + 3, L / 2);
    g.arc(W / 2, L / 2, 3, 0, Math.PI * 2);
    for (const [y, dir] of [[0, 1], [L, -1]] as const) {
      const [l, r] = [W / 2 - 1.5, W / 2 + 1.5];
      g.moveTo(l - 6, y);
      g.arc(l, y, 6, Math.PI, Math.PI / 2, dir === 1);
      g.lineTo(r, y + 6 * dir);
      g.arc(r, y, 6, (Math.PI / 2) * dir, 0, dir === 1);
    }
    g.stroke();
    for (const y of [6, 10, L / 2, L - 10, L - 6]) {
      g.beginPath();
      g.arc(W / 2, y, 0.16, 0, Math.PI * 2);
      g.fill();
    }
    g.globalCompositeOperation = 'soft-light';
    for (const [x, y] of [[4, 8], [16, 8], [4, 30], [16, 30]] as const) {
      const pool = g.createRadialGradient(x, y, 0, x, y, 13);
      pool.addColorStop(0, 'rgb(255 249 229 / .64)');
      pool.addColorStop(1, 'rgb(255 249 229 / 0)');
      g.fillStyle = pool;
      g.fillRect(-M, -M, W + M * 2, L + M * 2);
    }
  });
  t.anisotropy = 8;
  const floor = new Mesh(new PlaneGeometry(W + M * 2, L + M * 2), new MeshBasicMaterial({ map: t }));
  floor.rotation.x = -Math.PI / 2;
  return floor;
}

/** 五角形12枚と六角形20枚のボール。球の各点がどの面に属するかを計算して模様にする */
function ball() {
  const p = (1 + Math.sqrt(5)) / 2;
  const faces: { n: Vector3; d: number; five: boolean }[] = [];
  const add = (x: number, y: number, z: number, five: boolean) => faces.push({ n: new Vector3(x, y, z).normalize(), d: five ? 2.327 : 2.267, five });
  for (const a of [-1, 1]) {
    for (const b of [-1, 1]) {
      for (const v of [[0, a, b * p], [a, b * p, 0], [b * p, 0, a]] as [number, number, number][]) add(...v, true);
      for (const v of [[0, a / p, b * p], [a / p, b * p, 0], [b * p, 0, a / p]] as [number, number, number][]) add(...v, false);
      for (const c of [-1, 1]) add(a, b, c, false);
    }
  }
  const [w, h] = [512, 256];
  const map = texture(w, h, (g) => {
    const image = g.createImageData(w, h);
    for (let y = 0; y < h; y++) {
      const lat = (y / h) * Math.PI;
      for (let x = 0; x < w; x++) {
        const lon = (x / w) * Math.PI * 2;
        const [vx, vy, vz] = [-Math.cos(lon) * Math.sin(lat), Math.cos(lat), Math.sin(lon) * Math.sin(lat)];
        let [first, second, five] = [0, 0, false];
        for (const f of faces) {
          const s = (f.n.x * vx + f.n.y * vy + f.n.z * vz) / f.d;
          if (s > first) [second, first, five] = [first, s, f.five]; else if (s > second) second = s;
        }
        const seam = first - second < 0.008;
        image.data.set(five ? [0, 61, 52, 255] : seam ? [148, 170, 166, 255] : [255, 255, 255, 255], (y * w + x) * 4);
      }
    }
    g.putImageData(image, 0, 0);
  });
  map.anisotropy = 4;
  return new Mesh(new SphereGeometry(BALL_R, 48, 32), new MeshStandardMaterial({ map, roughness: 0.48 }));
}

/** 四方の照明でできる、十字に伸びた影 */
function ballShadow() {
  const map = texture(256, 256, (g) => {
    g.translate(128, 128);
    const blob = (x: number, y: number, rx: number, ry: number, turn: number, alpha: number) => {
      g.save();
      g.rotate(turn);
      g.translate(x, y);
      g.scale(rx, ry);
      const fill = g.createRadialGradient(0, 0, 0, 0, 0, 1);
      fill.addColorStop(0, `rgb(0 30 25 / ${alpha})`);
      fill.addColorStop(1, 'rgb(0 30 25 / 0)');
      g.fillStyle = fill;
      g.fillRect(-1, -1, 2, 2);
      g.restore();
    };
    for (let i = 0; i < 4; i++) blob(44, 0, 68, 24, Math.PI / 4 + (i * Math.PI) / 2, 0.48);
    blob(0, 0, 40, 40, 0, 0.8);
  });
  const shadow = new Mesh(new PlaneGeometry(5, 5), new MeshBasicMaterial({ map, transparent: true, depthWrite: false }));
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.01;
  return shadow;
}

function goal(z: number, dir: 1 | -1) {
  const group = new Group();
  const white = new MeshBasicMaterial({ color: '#fff' });
  const bar = (length: number, x: number, y: number, across = false) => {
    const m = new Mesh(new CylinderGeometry(0.08, 0.08, length, 8), white);
    m.position.set(x, y, 0);
    if (across) m.rotation.z = Math.PI / 2;
    group.add(m);
  };
  bar(2, -1.5, 1);
  bar(2, 1.5, 1);
  bar(3.16, 0, 2, true);
  const points: number[] = [];
  const line = (...v: number[]) => points.push(...v);
  const back = (y: number) => -0.8 - (1 - y / 2) * 0.7; // 下へ行くほど奥に広がる
  for (let x = -1.5; x <= 1.5; x += 0.25) line(x, 2, 0, x, 2, back(2), x, 2, back(2), x, 0, back(0));
  for (let y = 0; y <= 2; y += 0.25) {
    line(-1.5, y, back(y), 1.5, y, back(y));
    for (const x of [-1.5, 1.5]) line(x, y, 0, x, y, back(y));
  }
  const net = new BufferGeometry().setAttribute('position', new BufferAttribute(new Float32Array(points), 3));
  group.add(new LineSegments(net, new LineBasicMaterial({ color: '#fff', transparent: true, opacity: 0.4 })));
  group.position.z = z;
  group.scale.z = dir;
  return group;
}

/** コートを囲む観客席。段は黒い影、観客は小さな光の点で表す */
function stands() {
  const group = new Group();
  const rows = 9;
  const step = new InstancedMesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial({ color: '#003a32' }), rows * 3);
  const at = new Object3D();
  const positions: number[] = [];
  const colors: number[] = [];
  const palette = ['#f2faf9', '#3fb5a3', '#008673', '#fde599', '#fabf00'].map((c) => new Color(c));
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647; // 毎回同じ並びにする
  const row = (i: number, x: number, z: number, sx: number, sz: number, index: number) => {
    const top = 1.2 + i * 0.72;
    at.position.set(x, top / 2, z);
    at.scale.set(sx, top, sz);
    at.updateMatrix();
    step.setMatrixAt(index, at.matrix);
    const long = Math.max(sx, sz);
    for (let n = 0; n < long * 1.5; n++) {
      const along = (random() - 0.5) * long;
      positions.push(sx > sz ? x + along : x, top + 0.24 + random() * 0.24, sx > sz ? z : z + along);
      const c = palette[Math.floor(random() ** 1.6 * palette.length)]!;
      const dim = 0.24 + random() * 0.56;
      colors.push(c.r * dim, c.g * dim, c.b * dim);
    }
  };
  for (let i = 0; i < rows; i++) {
    row(i, -(16 + i), -2, 1, 60, i * 3);
    row(i, 16 + i, -2, 1, 60, i * 3 + 1);
    row(i, 0, -(27 + i), 34 + i * 2, 1, i * 3 + 2);
  }
  const crowd = new BufferGeometry()
    .setAttribute('position', new BufferAttribute(new Float32Array(positions), 3))
    .setAttribute('color', new BufferAttribute(new Float32Array(colors), 3));
  const dot = texture(16, 16, (g) => {
    g.fillStyle = '#fff';
    g.arc(8, 8, 7, 0, Math.PI * 2);
    g.fill();
  });
  group.add(step, new Points(crowd, new PointsMaterial({ size: 0.4, vertexColors: true, map: dot, alphaTest: 0.5 })));
  // コートの際を囲む光る帯
  const board = new MeshBasicMaterial({ color: '#fabf00' });
  for (const [x, z, sx, sz] of [[0, -25, 30, 0.1], [-15, -3, 0.1, 44], [15, -3, 0.1, 44]] as const) {
    const m = new Mesh(new BoxGeometry(sx, 0.12, sz), board);
    m.position.set(x, 1, z);
    group.add(m);
  }
  return group;
}

function floodlights() {
  const group = new Group();
  const glow = texture(128, 128, (g) => {
    const fill = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    fill.addColorStop(0, 'rgb(255 249 229 / .88)');
    fill.addColorStop(0.16, 'rgb(255 240 200 / .32)');
    fill.addColorStop(1, 'rgb(255 240 200 / 0)');
    g.fillStyle = fill;
    g.fillRect(0, 0, 128, 128);
  });
  const fade = texture(4, 128, (g) => {
    const fill = g.createLinearGradient(0, 0, 0, 128);
    fill.addColorStop(0, '#fff9e5');
    fill.addColorStop(1, '#000');
    g.fillStyle = fill;
    g.fillRect(0, 0, 4, 128);
  });
  const add = { blending: AdditiveBlending, transparent: true, depthWrite: false, fog: false } as const;
  const pole = new MeshBasicMaterial({ color: '#0b5c50' });
  const lamp = new MeshBasicMaterial({ color: '#fff9e5', fog: false });
  const beam = new MeshBasicMaterial({ ...add, map: fade, opacity: 0.1, side: 2 });
  const halo = new SpriteMaterial({ ...add, map: glow });
  const at = new Object3D();
  const towers = ([-1, 1] as const).map((side) => {
    const post = new Mesh(new CylinderGeometry(0.16, 0.28, 1, 8), pole);
    const panel = new InstancedMesh(new BoxGeometry(0.64, 0.64, 0.2), lamp, 15);
    for (let i = 0; i < 15; i++) {
      at.position.set(((i % 5) - 2) * 0.88, (Math.floor(i / 5) - 1) * 0.88, 0);
      at.updateMatrix();
      panel.setMatrixAt(i, at.matrix);
    }
    const flare = new Sprite(halo);
    flare.scale.setScalar(13);
    const cone = new Mesh(new ConeGeometry(1, 1, 32, 1, true), beam);
    group.add(post, panel, flare, cone);
    return { side, post, panel, flare, cone };
  });
  /** 画面の幅に合わせて、照明塔を画面の端に立てる */
  const place = (x: number, y: number) => {
    for (const { side, post, panel, flare, cone } of towers) {
      const top = new Vector3(side * x, y, TOWER_Z);
      post.scale.y = y - 1.2;
      post.position.set(top.x, (y - 1.2) / 2, TOWER_Z - 0.4);
      panel.position.copy(top);
      panel.lookAt(0, 2, 8);
      flare.position.copy(top);
      // 円すいの先を照明に、底をコートに向ける
      const target = new Vector3(side * 2, 0, -6);
      cone.scale.set(y / 3.2, top.distanceTo(target), y / 3.2);
      cone.position.copy(top).add(target).multiplyScalar(0.5);
      cone.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), top.clone().sub(target).normalize());
    }
  };
  return { group, place };
}

const ease = (t: number) => 1 - (1 - t) ** 3;
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/**
 * 夜のスタジアムを host いっぱいに描く。floor の上端あたりに地平線を合わせる。
 * 動くのは最初の数秒と、スクロール・マウス操作の間だけ。止まっている間は描き直さない
 */
export function startStadium(host: HTMLElement, floor: HTMLElement, { still, onReady, onLost }: { still: boolean; onReady: () => void; onLost: () => void }) {
  const renderer = new WebGLRenderer({ antialias: true, powerPreference: 'low-power' });
  const canvas = renderer.domElement;
  canvas.className = 'stadium';
  canvas.setAttribute('aria-hidden', 'true');
  host.prepend(canvas);

  const scene = new Scene();
  scene.background = new Color(NIGHT);
  scene.fog = new Fog(NIGHT, 30, 84);
  const lights = floodlights();
  const theBall = ball();
  const shadow = ballShadow();
  const sun = new DirectionalLight('#fff9e5', 2.4);
  sun.position.set(-4, 8, 6);
  const rim = new DirectionalLight('#fabf00', 2);
  rim.position.set(6, 4, -8);
  scene.add(court(), stands(), lights.group, goal(-L / 2, 1), goal(L / 2, -1), shadow, theBall, sun, rim, new HemisphereLight('#d9eeeb', '#008673', 1.2));

  const camera = new PerspectiveCamera(40, 1, 0.1, 200);
  let played = still ? INTRO_MS : 0;
  let last = 0;
  let slow = 0;
  let frame = 0;
  let visible = true;
  let pointer = 0;
  let sway = 0;

  const resize = () => {
    const [w, h] = [host.clientWidth, host.clientHeight];
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    renderer.setSize(w, h, false);
    // 文字の下の空いた部分に地平線が来るよう、画角は変えずに絵だけを上下にずらす
    const view = floor.offsetHeight;
    const horizon = h - view * 0.64;
    camera.aspect = w / h;
    camera.fov = (Math.atan(h / 2 / (view * 2)) * 360) / Math.PI;
    camera.setViewOffset(w, h, 0, h / 2 - horizon, w, h);
    // 狭い画面ではボタンに重ならない高さに抑える
    const halfWidth = (w / 2 / (view * 2)) * (CAMERA_Z - TOWER_Z);
    lights.place(Math.min(halfWidth * (w < 1200 ? 0.84 : 0.92), 34), w < 1200 ? 10.5 : 18);
  };

  const draw = (now: number) => {
    frame = 0;
    if (played < INTRO_MS && last) {
      const passed = now - last;
      // 1コマ目の準備に時間がかかっても演出を飛ばさない。ずっと遅い端末では、すぐ最後の絵にする
      slow = passed > 120 ? slow + 1 : 0;
      played = slow > 4 ? INTRO_MS : Math.min(played + Math.min(passed, 50), INTRO_MS);
    }
    last = now;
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
    renderer.render(scene, camera);
    if (t < 1 || Math.abs(pointer - sway) > 0.01) request();
  };
  const request = () => { if (!frame && visible) frame = requestAnimationFrame(draw); };

  const stop = new AbortController();
  const { signal } = stop;
  const sized = new ResizeObserver(() => { resize(); request(); });
  // 画面の外に出たら描かない
  const seen = new IntersectionObserver(([e]) => {
    visible = e!.isIntersecting;
    if (visible) request();
  });
  canvas.addEventListener('webglcontextlost', () => { visible = false; onLost(); }, { signal });
  if (!still) {
    addEventListener('scroll', request, { signal, passive: true });
    host.addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'mouse') return;
      pointer = (e.clientX / innerWidth - 0.5) * 3;
      request();
    }, { signal });
  }
  resize();
  renderer.compile(scene, camera);
  sized.observe(host);
  seen.observe(host);
  requestAnimationFrame(onReady);

  return () => {
    stop.abort();
    sized.disconnect();
    seen.disconnect();
    cancelAnimationFrame(frame);
    scene.traverse((o) => {
      if (!(o instanceof Mesh || o instanceof Points || o instanceof LineSegments || o instanceof Sprite)) return;
      o.geometry.dispose();
      const m = o.material as Material & { map?: CanvasTexture | null };
      m.map?.dispose();
      m.dispose();
    });
    renderer.dispose();
    renderer.forceContextLoss();
    canvas.remove();
  };
}
