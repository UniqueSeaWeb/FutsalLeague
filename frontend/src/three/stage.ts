import { ACESFilmicToneMapping, Light, type Material, Mesh, type PerspectiveCamera, PMREMGenerator, type Scene, Sprite, Texture, WebGLRenderer } from 'three';

export interface StageEvents { still: boolean; onReady: () => void; onLost: () => void }

export const ease = (t: number) => 1 - (1 - t) ** 3;
/** 準備の合間に、画面の操作を受け付ける */
export const breathe = () => new Promise((resolve) => setTimeout(resolve));
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/** 場面で使った形・材質・絵・影を片付ける */
function discard(scene: Scene) {
  scene.traverse((o) => {
    if (o instanceof Light) o.dispose();
    if (!(o instanceof Mesh || o instanceof Sprite)) return;
    o.geometry.dispose();
    const m = o.material as Material;
    for (const value of Object.values(m)) if (value instanceof Texture) value.dispose();
    m.dispose();
  });
}

/**
 * host いっぱいに3Dを描く。frame が true を返す間だけ描き続け、止まっている間と画面の外では描かない。
 * around は、ボールなどに映り込む景色。frame には前のコマからの時間（ミリ秒）と、描画がずっと遅い端末かどうかを渡す
 */
export function createStage(host: HTMLElement, scene: Scene, camera: PerspectiveCamera, around: Scene, { onReady, onLost, layout, frame }: Omit<StageEvents, 'still'> & {
  layout: (width: number, height: number) => void;
  frame: (ms: number, slow: boolean) => boolean;
}) {
  const renderer = new WebGLRenderer({ antialias: true, powerPreference: 'low-power' });
  renderer.toneMapping = ACESFilmicToneMapping; // 明るい所も白く飛ばさず、写真のように丸める
  renderer.shadowMap.enabled = true;
  const maker = new PMREMGenerator(renderer);
  const reflection = maker.fromScene(around, 0.01);
  scene.environment = reflection.texture;
  maker.dispose();
  discard(around);
  const canvas = renderer.domElement;
  canvas.className = 'stage';
  canvas.setAttribute('aria-hidden', 'true');
  host.prepend(canvas);

  let waiting = 0;
  let visible = false; // 準備が済むまで描かない
  let last = 0;
  let slow = 0;
  let heavy = 0;
  let sharp = 2; // 画面の細かさの上限
  const draw = (now: number) => {
    waiting = 0;
    const passed = last ? now - last : 0;
    slow = passed > 120 ? slow + 1 : 0;
    // なめらかに動かない端末では、細かさを落として動きを優先する
    heavy = passed > 40 ? heavy + 1 : 0;
    if (heavy > 6 && sharp > 1) {
      sharp = 1;
      resize();
    }
    // 1コマ目の準備に時間がかかっても、動きを飛ばさない
    const more = frame(Math.min(passed, 50), slow > 4);
    if (!more && sharp < 2) { // 止まったあとの絵は、元の細かさで描く
      sharp = 2;
      resize();
    }
    renderer.render(scene, camera);
    last = more ? now : 0;
    if (more) request();
  };
  const request = () => { if (!waiting && visible) waiting = requestAnimationFrame(draw); };

  const resize = () => {
    const [w, h] = [host.clientWidth, host.clientHeight];
    renderer.setPixelRatio(Math.min(devicePixelRatio, sharp));
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    layout(w, h);
    camera.updateProjectionMatrix();
  };
  const stop = new AbortController();
  const sized = new ResizeObserver(() => { resize(); request(); });
  const seen = new IntersectionObserver(([e]) => {
    visible = e!.isIntersecting;
    if (visible) request(); else last = 0;
  });
  canvas.addEventListener('webglcontextlost', () => { visible = false; onLost(); }, { signal: stop.signal });
  resize();
  // 描く準備が済んでから始める
  void renderer.compileAsync(scene, camera).then(() => {
    if (stop.signal.aborted) return;
    sized.observe(host);
    seen.observe(host);
    requestAnimationFrame(onReady);
  });

  return {
    request,
    signal: stop.signal,
    dispose() {
      stop.abort();
      sized.disconnect();
      seen.disconnect();
      cancelAnimationFrame(waiting);
      discard(scene);
      reflection.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
    },
  };
}
