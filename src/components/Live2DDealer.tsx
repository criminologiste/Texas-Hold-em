import { useEffect, useRef, useState, type CSSProperties, type PointerEvent } from 'react';
import Cubism2Model from '../vendor/live2d-widget/cubism2/index.js';
import { loadCubismCore } from '../lib/cubism-core';
import type { DealerController } from '../lib/cubism4-dealer';

export type Live2DDealerId = 'vert' | 'noir' | 'maid' | 'blanc' | 'histoire' | 'nepgear' | 'neptune' | 'vert-classic' | 'noir-santa' | 'vert-summer' | 'atago' | 'belfast' | 'st-louis' | 'dunkerque' | 'richelieu' | 'jean-bart';

export const LIVE2D_DEALERS: Array<{ id: Live2DDealerId; name: string; path: string; accent: string; centerY: number; width: number; engine?: 'cubism4'; fit?: number; offsetY?: number; style?: string }> = [
  { id: 'dunkerque', name: '敦刻尔克', path: '/live2d/models/AzurLane/dunkeerke_2/index.model3.json', accent: '#e6c4ba', centerY: 0, width: 0, engine: 'cubism4', fit: 1.3, offsetY: 0, style: '新到 · 温柔海风' },
  { id: 'richelieu', name: '黎塞留', path: '/live2d/models/AzurLane/lisailiu_3/index.model3.json', accent: '#efb9b7', centerY: 0, width: 0, engine: 'cubism4', fit: 2.3, offsetY: -.6, style: '新到 · 庭院和服' },
  { id: 'jean-bart', name: '让·巴尔', path: '/live2d/models/AzurLane/rangbaer_3/index.model3.json', accent: '#c5b9e8', centerY: 0, width: 0, engine: 'cubism4', fit: 3, offsetY: -.55, style: '新到 · 海风吊床' },
  { id: 'vert', name: '维尔', path: '/live2d/models/HyperdimensionNeptunia/vert_normal/index.json', accent: '#73d9c7', centerY: -0.62, width: 3.35 },
  { id: 'noir', name: '诺瓦', path: '/live2d/models/HyperdimensionNeptunia/noir/index.json', accent: '#e38baf', centerY: -0.66, width: 3.35 },
  { id: 'maid', name: '妮普', path: '/live2d/models/HyperdimensionNeptunia/nepmaid/index.json', accent: '#b9a5ed', centerY: -0.5, width: 3.45 },
  { id: 'blanc', name: '布兰', path: '/live2d/models/HyperdimensionNeptunia/blanc_normal/index.json', accent: '#b9d6f2', centerY: -0.58, width: 3.3 },
  { id: 'histoire', name: '伊丝特瓦尔', path: '/live2d/models/HyperdimensionNeptunia/histoire/index.json', accent: '#f1d68a', centerY: -0.72, width: 3.3 },
  { id: 'nepgear', name: '涅普姬雅', path: '/live2d/models/HyperdimensionNeptunia/nepgear/index.json', accent: '#d3a8ef', centerY: -0.64, width: 3.3 },
  { id: 'neptune', name: '涅普缇努', path: '/live2d/models/HyperdimensionNeptunia/neptune_classic/index.json', accent: '#c6b3f1', centerY: -0.45, width: 3.15 },
  { id: 'vert-classic', name: '维尔 · 典雅', path: '/live2d/models/HyperdimensionNeptunia/vert_classic/index.json', accent: '#9fd9bc', centerY: -0.7, width: 3.25 },
  { id: 'noir-santa', name: '诺瓦 · 冬日', path: '/live2d/models/HyperdimensionNeptunia/noir_santa/index.json', accent: '#eec0c0', centerY: -0.85, width: 3.2 },
  { id: 'vert-summer', name: '维尔 · 夏日', path: '/live2d/models/HyperdimensionNeptunia/vert_swimwear/index.json', accent: '#c0e9bf', centerY: -0.7, width: 3.25, style: '清凉泳装' },
  { id: 'atago', name: '爱宕 · 盛夏', path: '/live2d/models/AzurLane/aidang_2/index.model3.json', accent: '#b8def1', centerY: 0, width: 0, engine: 'cubism4', fit: 1.5, offsetY: .025, style: '海风泳装' },
  { id: 'belfast', name: '贝尔法斯特 · 华服', path: '/live2d/models/AzurLane/beierfasite_2/index.model3.json', accent: '#c7dbf4', centerY: 0, width: 0, engine: 'cubism4', fit: 1.85, offsetY: -.2, style: '优雅旗袍' },
  { id: 'st-louis', name: '圣路易斯 · 旗袍', path: '/live2d/models/AzurLane/shengluyisi_2/index.model3.json', accent: '#a9c8ec', centerY: 0, width: 0, engine: 'cubism4', fit: 1.5, offsetY: -.05, style: '蓝调旗袍' },
];

class PokerLive2DModel extends Cubism2Model {
  override initL2dCanvas(canvasId: string) {
    this.canvas = document.getElementById(canvasId)!;
  }
}

export function Live2DDealer({ dealerId, showcase = false }: { dealerId: Live2DDealerId; showcase?: boolean }) {
  const modelRef = useRef<DealerController | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [attempt, setAttempt] = useState(0);
  const dealer = LIVE2D_DEALERS.find((candidate) => candidate.id === dealerId) ?? LIVE2D_DEALERS[0];

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();
    let model: DealerController | null = null;
    setStatus('loading');
    void (async () => {
      try {
        if (dealer.engine === 'cubism4') {
          await loadCubismCore();
          if (cancelled) return;
          const { createCubism4Dealer } = await import('../lib/cubism4-dealer');
          if (cancelled || !canvasRef.current) return;
          model = await createCubism4Dealer(canvasRef.current, dealer.path, showcase ? 1 : dealer.fit ?? 1, showcase ? 0 : dealer.offsetY ?? 0, controller.signal);
          if (cancelled) { model.destroy(); return; }
          modelRef.current = model;
          setStatus('ready');
          return;
        }
        if (!('Live2D' in window)) throw new Error('Live2D runtime unavailable');
        const response = await fetch(dealer.path, { signal: controller.signal });
        if (!response.ok) throw new Error(`Live2D model ${response.status}`);
        const source = await response.json() as Record<string, unknown>;
        if (cancelled) return;
        const legacyModel = new PokerLive2DModel();
        model = legacyModel;
        modelRef.current = model;
        const modelSetting = {
          ...source,
          expressions: [],
          layout: { center_x: 0, center_y: dealer.centerY, width: dealer.width },
          motions: {
            idle: [0, 1, 2].map((index) => ({
              file: `motions/../../general/mtn/idle_0${index}.mtn`,
              fade_in: 1_500,
              fade_out: 1_500,
            })),
          },
        };
        await legacyModel.init('live2d', dealer.path, modelSetting);
        if (!legacyModel.gl) throw new Error('WebGL2 unavailable');
        if (!cancelled) setStatus('ready');
      } catch (error) {
        if (cancelled) return;
        console.error('Live2D dealer failed to load', error);
        if (!cancelled) setStatus('error');
      }
    })();
    return () => {
      cancelled = true;
      controller.abort();
      model?.destroy();
      if (modelRef.current === model) modelRef.current = null;
    };
  }, [dealer, attempt, showcase]);

  function follow(event: PointerEvent<HTMLCanvasElement>) {
    modelRef.current?.followPointer(event.nativeEvent);
  }

  return (
    <div className={`live2d-dealer ${status}`} style={{ '--live2d-accent': dealer.accent } as CSSProperties}>
      <canvas key={`${dealer.id}-${attempt}-${showcase}`} ref={canvasRef} id="live2d" width="420" height="560" onPointerMove={follow} onPointerLeave={() => modelRef.current?.lookFront()} aria-label={`${dealer.name} Live2D 荷官`} />
      {status === 'loading' && <span>荷官入场中</span>}
      {status === 'error' && <button className="dealer-retry" onClick={() => setAttempt((value) => value + 1)}>重新邀请</button>}
    </div>
  );
}
