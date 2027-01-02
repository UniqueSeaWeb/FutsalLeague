import {
  AdditiveBlending, BackSide, BoxGeometry, BufferAttribute, BufferGeometry, CanvasTexture, CapsuleGeometry, Color, ConeGeometry, CylinderGeometry, DoubleSide,
  Fog, Group, HemisphereLight, IcosahedronGeometry, InstancedMesh, Mesh, MeshBasicMaterial, MeshPhysicalMaterial, MeshStandardMaterial, Object3D,
  PlaneGeometry, RepeatWrapping, Scene, ShaderMaterial, SphereGeometry, SpotLight, Sprite, SpriteMaterial, SRGBColorSpace, Vector3,
} from 'three';
import { mix } from './stage';

// 長さの単位はメートル。コートは 20×40、原点が中央、奥が -z
const W = 20;
export const L = 40;
const MARGIN = 4; // 線の外側の余白
const DARK = '#02211d'; // 光の届かない所
export const TOWER_Z = -37; // 照明塔の位置。奥の観客席の裏

/** 毎回同じ並びになる乱数 */
export function dice(seed: number) {
  return () => (seed = (seed * 16807) % 2147483647) / 2147483647;
}

function canvas(width: number, height: number, draw: (g: CanvasRenderingContext2D) => void) {
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  draw(c.getContext('2d', { willReadFrequently: true })!);
  return c;
}

export function texture(width: number, height: number, draw: (g: CanvasRenderingContext2D) => void) {
  const t = new CanvasTexture(canvas(width, height, draw));
  t.colorSpace = SRGBColorSpace;
  return t;
}

/** 夜空と4基の照明。z はコートの中央、aim は照明を向ける所。影もそのまわりだけを細かく計算する */
export function night(z: number, aim: number) {
  const scene = new Scene();
  scene.fog = new Fog(DARK, 40, 130);
  const sky = new Mesh(new SphereGeometry(150, 24, 16), new MeshBasicMaterial({
    side: BackSide, fog: false, depthWrite: false,
    map: texture(4, 256, (g) => {
      const fill = g.createLinearGradient(0, 0, 0, 256);
      fill.addColorStop(0, '#032b28');
      fill.addColorStop(0.36, '#053b36');
      fill.addColorStop(0.5, '#0d6155'); // 照明で明るんだ地平線
      fill.addColorStop(0.51, DARK);
      g.fillStyle = fill;
      g.fillRect(0, 0, 4, 256);
    }),
  }));
  sky.renderOrder = -1;
  scene.add(sky, new HemisphereLight('#8fc4bd', '#0c3a28', 0.3));
  for (const [x, far, color, power] of [[-26, -34, '#fff0d4', 2.5], [26, -34, '#fff0d4', 1.1], [-26, 34, '#eaf4ff', 1.3], [26, 34, '#eaf4ff', 0.5]] as const) {
    const light = new SpotLight(color, power, 0, 0.62, 1, 0);
    light.position.set(x, 24, z + far);
    light.target.position.set(0, 0, aim);
    scene.add(light, light.target);
    light.castShadow = power > 1; // 弱い照明の影は見えないので、計算を省く
    light.shadow.mapSize.set(1024, 1024);
    light.shadow.radius = 2.4;
    light.shadow.camera.near = 16; // 手前を切り詰めないと、遠い影が誤差に埋もれる
    light.shadow.focus = 0.4;
    light.shadow.bias = -0.0002;
    light.shadow.normalBias = 0.01;
    light.shadow.intensity = 0.86;
  }
  return scene;
}

/** ボールなどに映り込む景色。暗いスタジアムに、明るい照明が四方にある */
export function surroundings() {
  const scene = new Scene();
  const box = new BoxGeometry(1, 1, 1);
  const add = (color: string, power: number, x: number, y: number, z: number, sx: number, sy: number, sz: number) => {
    const m = new Mesh(box, new MeshBasicMaterial({ color: new Color(color).multiplyScalar(power), side: DoubleSide }));
    m.position.set(x, y, z);
    m.scale.set(sx, sy, sz);
    m.lookAt(0, 0, 0);
    scene.add(m);
  };
  scene.add(new Mesh(new SphereGeometry(60, 16, 12), new MeshBasicMaterial({ color: '#06302a', side: BackSide })));
  const turf = new Mesh(new PlaneGeometry(90, 90), new MeshBasicMaterial({ color: '#1c5a3c' }));
  turf.rotation.x = -Math.PI / 2;
  turf.position.y = -2;
  scene.add(turf);
  for (const x of [-22, 22]) for (const z of [-26, 26]) add('#fff6e4', 42, x, 18, z, 6, 3.4, 0.2);
  return scene;
}

/** 芝の細かい凹凸 */
function grain() {
  const random = dice(5);
  const t = new CanvasTexture(canvas(256, 256, (g) => {
    g.fillStyle = '#777';
    g.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 9000; i++) {
      const tone = Math.floor(random() * 255);
      g.strokeStyle = `rgb(${tone} ${tone} ${tone} / .5)`;
      const [x, y] = [random() * 256, random() * 256];
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + (random() - 0.5) * 5, y + 2 + random() * 6);
      g.stroke();
    }
  }));
  t.wrapS = t.wrapT = RepeatWrapping;
  t.repeat.set(20, 32);
  t.anisotropy = 8;
  return t;
}

/** 人工芝のコート。芝目の向きで縞になり、線も芝でできている */
export function court() {
  const S = 40; // 1mあたりのピクセル数
  const [w, h] = [(W + MARGIN * 2) * S, (L + MARGIN * 2) * S];
  const random = dice(3);
  const paint = canvas(w, h, (g) => {
    g.scale(S, S);
    g.fillStyle = '#174c2c';
    g.fillRect(0, 0, w, h);
    g.translate(MARGIN, MARGIN);
    for (let i = 0; i < 10; i++) {
      g.fillStyle = i % 2 ? '#24683a' : '#1a5630';
      g.fillRect(0, i * 4, W, 4);
    }
    g.strokeStyle = g.fillStyle = '#e9f0e6';
    g.lineWidth = 0.1;
    g.strokeRect(0, 0, W, L);
    g.beginPath();
    g.moveTo(0, L / 2);
    g.lineTo(W, L / 2);
    g.moveTo(W / 2 + 3, L / 2);
    g.arc(W / 2, L / 2, 3, 0, Math.PI * 2);
    for (const [y, dir] of [[0, 1], [L, -1]] as const) {
      const [l, r] = [W / 2 - 1.5, W / 2 + 1.5];
      g.moveTo(l - 6, y);
      g.arc(l, y, 6, Math.PI, (Math.PI / 2) * dir, dir === 1);
      g.lineTo(r, y + 6 * dir);
      g.arc(r, y, 6, (Math.PI / 2) * dir, 0, dir === 1);
    }
    g.stroke();
    for (const y of [6, 10, L / 2, L - 10, L - 6]) {
      g.beginPath();
      g.arc(W / 2, y, 0.12, 0, Math.PI * 2);
      g.fill();
    }
    // 踏まれてできた、ゆるやかな色むら
    for (let i = 0; i < 260; i++) {
      const [x, y, r] = [random() * (W + 8) - 4, random() * (L + 8) - 4, 0.6 + random() * 2.4];
      const blot = g.createRadialGradient(x, y, 0, x, y, r);
      const tone = random() > 0.5 ? '190 210 120' : '0 24 16';
      blot.addColorStop(0, `rgb(${tone} / .1)`);
      blot.addColorStop(1, `rgb(${tone} / 0)`);
      g.fillStyle = blot;
      g.fillRect(x - r, y - r, r * 2, r * 2);
    }
    // 芝の1本1本の明るさの違い
    const image = g.getImageData(0, 0, w, h);
    for (let i = 0; i < image.data.length; i += 4) {
      const k = 0.78 + random() * 0.44;
      image.data[i]! *= k;
      image.data[i + 1]! *= k;
      image.data[i + 2]! *= k;
    }
    g.putImageData(image, 0, 0);
  });
  const t = new CanvasTexture(paint);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 8;
  const floor = new Mesh(
    new PlaneGeometry(W + MARGIN * 2, L + MARGIN * 2),
    new MeshStandardMaterial({ map: t, bumpMap: grain(), bumpScale: 3, roughness: 0.92, envMapIntensity: 0.3 }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  const group = new Group();
  const around = new Mesh(new PlaneGeometry(160, 160), new MeshStandardMaterial({ color: '#133c26', roughness: 1, envMapIntensity: 0.2 }));
  around.rotation.x = -Math.PI / 2;
  around.position.y = -0.03;
  around.receiveShadow = true;
  group.add(floor, around);

  const pixels = paint.getContext('2d')!;
  /** 手前に生やす本物の芝。x, z はコートの座標 */
  const blades = (count: number, [x0, x1]: [number, number], [z0, z1]: [number, number], tall: number) => {
    const place = new Float32Array(count * 9);
    const normal = new Float32Array(count * 9);
    const color = new Float32Array(count * 9);
    const area = pixels.getImageData(0, 0, w, h).data;
    const c = new Color();
    for (let i = 0; i < count; i++) {
      const [x, z] = [mix(x0, x1, random()), mix(z0, z1, random())];
      const [turn, size, lean] = [random() * Math.PI, tall * (0.6 + random() * 0.6), (random() - 0.5) * tall];
      const [dx, dz] = [Math.cos(turn) * tall * 0.11, Math.sin(turn) * tall * 0.11];
      place.set([x - dx, 0, z - dz, x + dx, 0, z + dz, x + lean, size, z + (random() - 0.5) * tall], i * 9);
      const tilt = (random() - 0.5) * 0.9;
      for (let k = 0; k < 3; k++) normal.set([tilt, 1, tilt * 0.6], i * 9 + k * 3);
      const px = Math.floor((x + W / 2 + MARGIN) * S);
      const py = Math.floor((z + L / 2 + MARGIN) * S);
      const at = px >= 0 && px < w && py >= 0 && py < h ? (py * w + px) * 4 : 0;
      c.setRGB(area[at]! / 255, area[at + 1]! / 255, area[at + 2]! / 255, SRGBColorSpace);
      const k = 0.9 + random() * 0.5;
      color.set([c.r * 0.5, c.g * 0.5, c.b * 0.5, c.r * 0.5, c.g * 0.5, c.b * 0.5, c.r * k * 1.1, c.g * k, c.b * k * 0.9], i * 9);
    }
    const grass = new Mesh(
      new BufferGeometry()
        .setAttribute('position', new BufferAttribute(place, 3))
        .setAttribute('normal', new BufferAttribute(normal, 3))
        .setAttribute('color', new BufferAttribute(color, 3)),
      new MeshStandardMaterial({ vertexColors: true, side: DoubleSide, roughness: 0.8, envMapIntensity: 0.3 }),
    );
    // 裏から見た芝も、表と同じように光を受ける
    grass.material.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_begin>', 'vec3 normal = normalize( vNormal );\nvec3 nonPerturbedNormal = normal;');
    };
    grass.receiveShadow = true;
    group.add(grass);
  };
  return { group, blades };
}

/** 黒の正五角形12枚と白の正六角形20枚のボール。縫い目はくぼませ、表面には細かいシボを付ける */
export function ball(radius: number) {
  const p = (1 + Math.sqrt(5)) / 2;
  const faces: { x: number; y: number; z: number; five: boolean }[] = [];
  const add = (x: number, y: number, z: number, five: boolean) => {
    const k = Math.hypot(x, y, z) * (five ? 2.327 : 2.267);
    faces.push({ x: x / k, y: y / k, z: z / k, five });
  };
  for (const a of [-1, 1]) {
    for (const b of [-1, 1]) {
      for (const v of [[0, a, b * p], [a, b * p, 0], [b * p, 0, a]] as [number, number, number][]) add(...v, true);
      for (const v of [[a / p, 0, b * p], [0, b * p, a / p], [b * p, a / p, 0]] as [number, number, number][]) add(...v, false);
      for (const c of [-1, 1]) add(a, b, c, false);
    }
  }
  const [w, h] = [896, 448];
  const random = dice(9);
  const relief = new ImageData(w, h);
  const map = texture(w, h, (g) => {
    const image = g.createImageData(w, h);
    for (let y = 0; y < h; y++) {
      const lat = (y / h) * Math.PI;
      const [sin, cos] = [Math.sin(lat), Math.cos(lat)];
      for (let x = 0; x < w; x++) {
        const lon = (x / w) * Math.PI * 2;
        const [vx, vz] = [-Math.cos(lon) * sin, Math.sin(lon) * sin];
        let [first, second, five] = [0, 0, false];
        for (const f of faces) {
          const s = f.x * vx + f.y * cos + f.z * vz;
          if (s > first) { second = first; first = s; five = f.five; } else if (s > second) second = s;
        }
        const gap = first - second;
        const seam = Math.min(1, gap / 0.005); // 縫い目で0
        const puff = Math.min(1, gap / 0.05); // 縫い目に向かって丸く落ちる
        const grime = 1 - random() * 0.05;
        const tone = (five ? 22 : 236) * (0.36 + 0.64 * seam) * grime;
        const at = (y * w + x) * 4;
        image.data.set([tone, tone, tone * (five ? 1.06 : 0.97), 255], at);
        const high = 176 * Math.sqrt(puff) * (0.5 + 0.5 * seam) + 60 + random() * 7;
        relief.data.set([high, high, high, 255], at);
      }
    }
    g.putImageData(image, 0, 0);
  });
  map.anisotropy = 8;
  const bumpMap = new CanvasTexture(canvas(w, h, (g) => g.putImageData(relief, 0, 0)));
  bumpMap.anisotropy = 8;
  const mesh = new Mesh(new SphereGeometry(radius, 64, 48), new MeshPhysicalMaterial({
    map, bumpMap, bumpScale: 4, roughness: 0.44, clearcoat: 0.5, clearcoatRoughness: 0.24, envMapIntensity: 0.9,
  }));
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}

/** ボールが芝に触れる所の、光が届かない暗がり */
export function ballShadow(radius: number) {
  const map = texture(128, 128, (g) => {
    const fill = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    fill.addColorStop(0, 'rgb(0 14 8 / .92)');
    fill.addColorStop(0.4, 'rgb(0 14 8 / .6)');
    fill.addColorStop(1, 'rgb(0 14 8 / 0)');
    g.fillStyle = fill;
    g.fillRect(0, 0, 128, 128);
  });
  const shadow = new Mesh(new PlaneGeometry(radius * 3.2, radius * 3.2), new MeshBasicMaterial({ map, transparent: true, depthWrite: false }));
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.01;
  return shadow;
}

const paintGold = () => new MeshPhysicalMaterial({ color: '#e8b93f', metalness: 0.55, roughness: 0.3, clearcoat: 0.6, clearcoatRoughness: 0.2, envMapIntensity: 0.7 });

/** ネット。太さのある撚った糸で編む */
export function weave() {
  const t = texture(128, 128, (g) => {
    for (const turn of [0, 1]) {
      g.save();
      if (turn) g.transform(0, 1, 1, 0, 0, 0);
      for (const edge of [0, 128]) {
        const fill = g.createLinearGradient(0, edge - 6, 0, edge + 6);
        fill.addColorStop(0, '#8b9692');
        fill.addColorStop(0.5, '#fff');
        fill.addColorStop(1, '#8b9692');
        g.fillStyle = fill;
        g.fillRect(0, edge - 6, 128, 12);
        g.strokeStyle = 'rgb(60 80 74 / .5)';
        g.lineWidth = 2;
        for (let x = -8; x < 136; x += 8) {
          g.beginPath();
          g.moveTo(x, edge - 6);
          g.lineTo(x + 6, edge + 6);
          g.stroke();
        }
      }
      g.restore();
    }
    g.fillStyle = '#fff'; // 結び目
    for (const x of [0, 128]) for (const y of [0, 128]) { g.beginPath(); g.arc(x, y, 10, 0, 7); g.fill(); }
  });
  t.wrapS = t.wrapT = RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

/** ネットの1面。大きさはメートル */
export function netting(width: number, height: number, map: CanvasTexture, [nx, ny] = [1, 1]) {
  const own = map.clone();
  own.repeat.set(Math.round(width / 0.12), Math.round(height / 0.12));
  const m = new Mesh(new PlaneGeometry(width, height, nx, ny), new MeshStandardMaterial({
    map: own, transparent: true, side: DoubleSide, depthWrite: false, roughness: 0.8, envMapIntensity: 1.6,
    emissive: '#fff', emissiveMap: own, emissiveIntensity: 0.16, // 糸は光を通すので、陰の側も真っ暗にはならない
  }));
  m.receiveShadow = true;
  return m;
}

/** ゴール。枠の正面が z=0、ネットは -z 側で depth だけ奥にあり、裾は slope だけさらに広がる */
export function goal(width: number, height: number, depth: number, slope: number, cells: [number, number] = [1, 1]) {
  const group = new Group();
  const paint = paintGold();
  const steel = new MeshStandardMaterial({ color: '#aeb8b5', roughness: 0.4, metalness: 0.7 });
  const bar = (radius: number, from: [number, number, number], to: [number, number, number], material: MeshStandardMaterial) => {
    const [a, b] = [new Vector3(...from), new Vector3(...to)];
    const m = new Mesh(new CylinderGeometry(radius, radius, a.distanceTo(b), 20), material);
    m.position.copy(a).add(b).multiplyScalar(0.5);
    m.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), b.sub(a).normalize());
    m.castShadow = m.receiveShadow = true;
    group.add(m);
  };
  const half = width / 2;
  const map = weave();
  for (const x of [-half, half]) {
    bar(0.05, [x, 0, 0], [x, height + 0.05, 0], paint);
    bar(0.022, [x, height, 0], [x, height, -depth], steel);
    bar(0.022, [x, height, -depth], [x, 0.03, -depth - slope], steel);
    bar(0.022, [x, 0.03, 0], [x, 0.03, -depth - slope], steel);
    const side = netting(depth, height, map);
    // 裾の広がりに合わせて、下の奥の角を引く
    const points = side.geometry.attributes.position!;
    points.setX(3, points.getX(3) + slope);
    side.geometry.computeVertexNormals();
    side.position.set(x, height / 2, -depth / 2);
    side.rotation.y = Math.PI / 2;
    group.add(side);
  }
  bar(0.05, [-half - 0.05, height, 0], [half + 0.05, height, 0], paint);
  bar(0.022, [-half, height, -depth], [half, height, -depth], steel);
  bar(0.022, [-half, 0.03, -depth - slope], [half, 0.03, -depth - slope], steel);
  const roof = netting(width, depth, map);
  roof.position.set(0, height, -depth / 2);
  roof.rotation.x = Math.PI / 2;
  const back = netting(width, height, map, cells);
  back.position.set(0, height / 2, -depth);
  const points = back.geometry.attributes.position!;
  for (let i = 0; i < points.count; i++) points.setZ(i, -slope * (0.5 - points.getY(i) / height));
  back.geometry.computeVertexNormals();
  map.dispose();
  group.add(roof, back);
  return { group, back };
}

/** 体と頭。頭は肌の色、体は1人ずつの服の色になるよう、別々に持つ */
function people(count: number) {
  const cloth = new InstancedMesh(new CapsuleGeometry(0.17, 0.4, 3, 8).scale(1.3, 1, 1), new MeshStandardMaterial({ color: '#8a8a8a', roughness: 0.9, envMapIntensity: 0.4 }), count);
  const skin = new InstancedMesh(new IcosahedronGeometry(0.125, 1), new MeshStandardMaterial({ color: '#8a8a8a', roughness: 0.7, envMapIntensity: 0.4 }), count);
  return { cloth, skin };
}

/** コートを囲む観客席。コンクリートの段に、1人ずつ座らせる */
export function stands() {
  const group = new Group();
  const rows = 9;
  const random = dice(7);
  const step = new InstancedMesh(new BoxGeometry(1, 1, 1), new MeshStandardMaterial({ color: '#1d2b28', roughness: 0.95, envMapIntensity: 0.4 }), rows * 3);
  const at = new Object3D();
  const seats: [number, number, number][] = [];
  const row = (i: number, x: number, z: number, sx: number, sz: number, index: number) => {
    const top = 1.2 + i * 0.72;
    at.position.set(x, top / 2, z);
    at.scale.set(sx, top, sz);
    at.updateMatrix();
    step.setMatrixAt(index, at.matrix);
    const long = Math.max(sx, sz);
    for (let n = 0.4; n < long; n += 0.52) {
      if (random() < 0.16) continue; // 空席
      const along = n - long / 2 + (random() - 0.5) * 0.16;
      seats.push([sx > sz ? x + along : x + (random() - 0.5) * 0.2, top + 0.32 + random() * 0.14, sx > sz ? z + (random() - 0.5) * 0.2 : z + along]);
    }
  };
  for (let i = 0; i < rows; i++) {
    row(i, -(16 + i), -2, 1, 60, i * 3);
    row(i, 16 + i, -2, 1, 60, i * 3 + 1);
    row(i, 0, -(27 + i), 34 + i * 2, 1, i * 3 + 2);
  }
  const { cloth, skin } = people(seats.length);
  const clothes = ['#e8ece9', '#cfd6d3', '#1e2b2a', '#26332f', '#0f8f7c', '#0b6d5f', '#e2ab08', '#31485c', '#6b7471'].map((c) => new Color(c));
  const skins = ['#e0b394', '#cf9c7a', '#b98363', '#2a201b'].map((c) => new Color(c)); // 最後は髪や帽子で暗く見える人
  seats.forEach(([x, y, z], i) => {
    at.position.set(x, y, z);
    at.scale.setScalar(0.92 + random() * 0.16);
    at.rotation.set((random() - 0.5) * 0.2, 0, (random() - 0.5) * 0.2);
    at.updateMatrix();
    cloth.setMatrixAt(i, at.matrix);
    cloth.setColorAt(i, clothes[Math.floor(random() * clothes.length)]!);
    at.position.y += 0.46;
    at.updateMatrix();
    skin.setMatrixAt(i, at.matrix);
    skin.setColorAt(i, skins[Math.floor(random() * skins.length)]!);
  });
  step.receiveShadow = false;
  group.add(step, cloth, skin);

  // コートの際を囲む、光る看板
  const sign = (length: number, text: string) => {
    const t = texture(1024, 64, (g) => {
      g.fillStyle = '#04463c';
      g.fillRect(0, 0, 1024, 64);
      g.font = '800 40px "Noto Sans JP Variable", sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillStyle = '#fff';
      g.fillText(text, 512, 34);
      g.fillStyle = 'rgb(0 0 0 / .24)'; // 光の粒の間
      for (let i = 0; i < 1024; i += 4) g.fillRect(i, 0, 1, 64);
      for (let i = 0; i < 64; i += 4) g.fillRect(0, i, 1024, 1);
    });
    t.wrapS = RepeatWrapping;
    t.repeat.x = Math.round(length / 14);
    t.anisotropy = 8;
    return new Mesh(new PlaneGeometry(length, 0.9), new MeshBasicMaterial({ map: t, color: new Color(0.8, 0.8, 0.8) }));
  };
  // 横の看板は、画面の文字の後ろに来るので無地にする
  for (const [x, z, length, turn, text] of [[0, -25, 30, 0, '本社部フットサルリーグ'], [-15, -3, 44, Math.PI / 2, ''], [15, -3, 44, -Math.PI / 2, '']] as const) {
    const board = sign(length, text);
    board.position.set(x, 0.5, z);
    board.rotation.y = turn;
    group.add(board);
  }
  return group;
}

export function floodlights() {
  const group = new Group();
  const glow = texture(256, 256, (g) => {
    const fill = g.createRadialGradient(128, 128, 0, 128, 128, 128);
    fill.addColorStop(0, 'rgb(255 249 234 / .9)');
    fill.addColorStop(0.08, 'rgb(255 246 222 / .44)');
    fill.addColorStop(0.28, 'rgb(214 238 226 / .13)');
    fill.addColorStop(1, 'rgb(160 220 205 / 0)');
    g.fillStyle = fill;
    g.fillRect(0, 0, 256, 256);
  });
  const add = { blending: AdditiveBlending, transparent: true, depthWrite: false } as const;
  const metal = new MeshStandardMaterial({ color: '#5d6a67', roughness: 0.5, metalness: 0.6 });
  const lamp = new MeshBasicMaterial({ color: new Color('#fff6e2').multiplyScalar(6), fog: false });
  const halo = new SpriteMaterial({ ...add, map: glow, fog: false, toneMapped: false });
  // 空気に浮かぶ光の筋。縁は透けて、根元ほど明るい
  const beam = new ShaderMaterial({
    ...add, side: DoubleSide,
    vertexShader: 'varying float h; varying vec3 n; varying vec3 e; void main() { h = uv.y; n = normalMatrix * normal; vec4 p = modelViewMatrix * vec4(position, 1.); e = -p.xyz; gl_Position = projectionMatrix * p; }',
    fragmentShader: 'varying float h; varying vec3 n; varying vec3 e; void main() { float k = pow(abs(dot(normalize(n), normalize(e))), 2.4) * pow(h, 2.) * .15; gl_FragColor = vec4(vec3(1., .96, .86) * k, 1.); }',
  });
  const at = new Object3D();
  const towers = ([-1, 1] as const).map((side) => {
    const post = new Mesh(new CylinderGeometry(0.2, 0.36, 1, 12), metal);
    const panel = new Group();
    const lamps = new InstancedMesh(new CylinderGeometry(0.33, 0.33, 0.1, 20), lamp, 15);
    const cups = new InstancedMesh(new CylinderGeometry(0.4, 0.28, 0.4, 20, 1, true), metal, 15);
    for (let i = 0; i < 15; i++) {
      at.rotation.x = Math.PI / 2;
      at.position.set(((i % 5) - 2) * 0.92, (Math.floor(i / 5) - 1) * 0.92, 0);
      at.updateMatrix();
      lamps.setMatrixAt(i, at.matrix);
      cups.setMatrixAt(i, at.matrix);
    }
    panel.add(lamps, cups);
    for (const y of [-0.92, 0, 0.92]) {
      const rail = new Mesh(new BoxGeometry(4.6, 0.1, 0.1), metal);
      rail.position.set(0, y, -0.28);
      panel.add(rail);
    }
    const flare = new Sprite(halo);
    flare.scale.setScalar(17);
    const cone = new Mesh(new ConeGeometry(1, 1, 48, 1, true), beam);
    group.add(post, panel, flare, cone);
    return { side, post, panel, flare, cone };
  });
  /** 画面の幅に合わせて、照明塔を画面の端に立てる */
  const place = (x: number, y: number) => {
    for (const { side, post, panel, flare, cone } of towers) {
      const top = new Vector3(side * x, y, TOWER_Z);
      post.scale.y = y - 1.2;
      post.position.set(top.x, (y - 1.2) / 2, TOWER_Z - 0.5);
      panel.position.copy(top);
      panel.lookAt(0, 2, 8);
      flare.position.copy(top);
      // 円すいの先を照明に、底をコートに向ける
      const target = new Vector3(side * 2, 0, -6);
      cone.scale.set(y / 3, top.distanceTo(target), y / 3);
      cone.position.copy(top).add(target).multiplyScalar(0.5);
      cone.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), top.clone().sub(target).normalize());
    }
  };
  return { group, place };
}
