import { Application, Container, ShaderSystem, utils } from 'pixi.js';
import { install } from '@pixi/unsafe-eval';
import { Live2DModel, MotionPreloadStrategy } from 'pixi-live2d-display/cubism4';

// Use the interpreter for uniforms so JavaScript eval remains disallowed by CSP.
install({ ShaderSystem });
utils.skipHello();

export interface DealerController {
  destroy(): void;
  followPointer(event: PointerEvent): void;
  lookFront(): void;
}

let loadQueue = Promise.resolve();

export async function createCubism4Dealer(canvas: HTMLCanvasElement, path: string, fit: number, offsetY: number, signal: AbortSignal): Promise<DealerController> {
  // Fetch through AbortController before constructing the model. Cancelling a
  // slow connection must not leave partially created models or decoded textures.
  const controller = new AbortController();
  const cancel = () => controller.abort();
  signal.addEventListener('abort', cancel, { once: true });
  const deadline = window.setTimeout(cancel, 60_000);
  try {
    if (signal.aborted) throw new DOMException('Cancelled', 'AbortError');
    const response = await fetch(path, { signal: controller.signal });
    if (!response.ok) throw new Error('荷官配置加载失败');
    const config = await response.json();
    const refs = config.FileReferences;
    const files: string[] = [refs.Moc, ...refs.Textures, refs.Physics, ...Object.values(refs.Motions ?? {}).flatMap((motions) => (motions as Array<{ File: string }>).map((motion) => motion.File))].filter(Boolean);
    await Promise.all(files.map(async (file) => {
      const resource = await fetch(new URL(file, new URL(path, location.href)), { signal: controller.signal });
      if (!resource.ok) throw new Error('荷官资源加载失败');
      await resource.arrayBuffer();
    }));
  } finally { window.clearTimeout(deadline); signal.removeEventListener('abort', cancel); controller.abort(); }

  const previous = loadQueue;
  let release!: () => void;
  loadQueue = new Promise<void>((resolve) => { release = resolve; });
  await previous;
  try {
    if (signal.aborted) throw new DOMException('Cancelled', 'AbortError');
    return await renderDealer(canvas, path, fit, offsetY, signal);
  } finally { release(); }
}

async function renderDealer(canvas: HTMLCanvasElement, path: string, fit: number, offsetY: number, signal: AbortSignal): Promise<DealerController> {
  const app = new Application({ view: canvas, width: 420, height: 560, resolution: 1, backgroundAlpha: 0, antialias: true, preserveDrawingBuffer: true, autoStart: false, sharedTicker: false });
  app.ticker.maxFPS = 30;
  let destroyed = false;
  let model: Live2DModel | undefined;
  let settled = false;
  let timer: number | undefined;
  let abort = () => {};
  const disposeModel = () => {
    if (!settled || !model || model.destroyed) return;
    if (model.internalModel) model.destroy({ texture: true, baseTexture: true });
    else Container.prototype.destroy.call(model, { children: true });
  };
  const destroy = () => {
    if (destroyed) return;
    destroyed = true;
    window.clearTimeout(timer);
    signal.removeEventListener('abort', abort);
    app.stop();
    if (model && !model.destroyed) {
      app.stage.removeChild(model);
      model.emit('destroy');
      disposeModel();
    }
    app.destroy(false, { children: true });
  };
  try {
    await new Promise<void>((resolve, reject) => {
      abort = () => { destroy(); };
      if (signal.aborted) { destroy(); reject(new DOMException('Dealer load cancelled', 'AbortError')); return; }
      signal.addEventListener('abort', abort, { once: true });
      timer = window.setTimeout(() => { destroy(); reject(new Error('荷官加载超时，请重试')); }, 60_000);
      model = Live2DModel.fromSync(path, { autoInteract: false, autoUpdate: false, motionPreload: MotionPreloadStrategy.IDLE, onLoad: () => { settled = true; if (destroyed) disposeModel(); resolve(); }, onError: (error) => { settled = true; if (destroyed) disposeModel(); reject(error); } });
    });
    window.clearTimeout(timer);
    if (signal.aborted || destroyed || !model) throw new DOMException('Dealer load cancelled', 'AbortError');
    model.anchor.set(.5, 0);
    model.scale.set(Math.min(420 / model.width, 560 / model.height) * fit);
    model.position.set(210, offsetY * 560);
    app.stage.addChild(model);
    const activeModel = model;
    app.ticker.add(() => activeModel.update(app.ticker.deltaMS));
    activeModel.update(0);
    app.render();
    app.start();
    return {
      destroy,
      followPointer(event) {
        if (destroyed) return;
        const rect = canvas.getBoundingClientRect();
        const rotated = canvas.closest('.manual-landscape') && matchMedia('(orientation: portrait)').matches;
        const x = rotated ? (event.clientY - rect.top) / rect.height : (event.clientX - rect.left) / rect.width;
        const y = rotated ? (rect.right - event.clientX) / rect.width : (event.clientY - rect.top) / rect.height;
        activeModel.focus(x * 420, y * 560);
      },
      lookFront() { if (!destroyed) activeModel.internalModel.focusController.focus(0, 0); },
    };
  } catch (error) { destroy(); throw error; }
}
