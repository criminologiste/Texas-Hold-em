let loading: Promise<void> | null = null;

export function loadCubismCore(): Promise<void> {
  if ('Live2DCubismCore' in window) return Promise.resolve();
  if (loading) return loading;
  loading = new Promise<void>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = '/live2d/live2dcubismcore.min.js';
    script.async = true;
    const timer = window.setTimeout(() => fail(), 20_000);
    function fail() {
      clearTimeout(timer); script.remove(); loading = null;
      reject(new Error('荷官运行库加载失败，请稍后重试'));
    }
    script.onload = () => { clearTimeout(timer); resolve(); };
    script.onerror = fail;
    document.head.appendChild(script);
  });
  return loading;
}
