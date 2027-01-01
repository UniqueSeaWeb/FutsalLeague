import { type CanvasTexture, LineSegments, type Material, Mesh, type PerspectiveCamera, Points, type Scene, Sprite, WebGLRenderer } from 'three';

export interface StageEvents { still: boolean; onReady: () => void; onLost: () => void }

export const ease = (t: number) => 1 - (1 - t) ** 3;
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/**
 * host いっぱいに3Dを描く。frame が true を返す間だけ描き続け、止まっている間と画面の外では描かない。
 * frame には前のコマからの時間（ミリ秒）と、描画がずっと遅い端末かどうかを渡す
 */
export function createStage(host: HTMLElement, scene: Scene, camera: PerspectiveCamera, { onReady, onLost, layout, frame }: Omit<StageEvents, 'still'> & {
  layout: (width: number, height: number) => void;
  frame: (ms: number, slow: boolean) => boolean;
}) {
  const renderer = new WebGLRenderer({ antialias: true, powerPreference: 'low-power' });
  const canvas = renderer.domElement;
  canvas.className = 'stage';
  canvas.setAttribute('aria-hidden', 'true');
  host.prepend(canvas);

  let waiting = 0;
  let visible = true;
  let last = 0;
  let slow = 0;
  const draw = (now: number) => {
    waiting = 0;
    const passed = last ? now - last : 0;
    slow = passed > 120 ? slow + 1 : 0;
    // 1コマ目の準備に時間がかかっても、動きを飛ばさない
    const more = frame(Math.min(passed, 50), slow > 4);
    renderer.render(scene, camera);
    last = more ? now : 0;
    if (more) request();
  };
  const request = () => { if (!waiting && visible) waiting = requestAnimationFrame(draw); };

  const resize = () => {
    const [w, h] = [host.clientWidth, host.clientHeight];
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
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
  renderer.compile(scene, camera);
  sized.observe(host);
  seen.observe(host);
  requestAnimationFrame(onReady);

  return {
    request,
    signal: stop.signal,
    dispose() {
      stop.abort();
      sized.disconnect();
      seen.disconnect();
      cancelAnimationFrame(waiting);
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
    },
  };
}
