export function createProjectedStyleCache() {
  const domProjectionCache = new Map<
    HTMLElement,
    { shown: boolean; x: number; y: number; }
  >();
  const applyProjectedStyle = (
    el: HTMLElement,
    shown: boolean,
    displayWhenShown: 'flex' | 'inline-flex',
    x: number,
    y: number,
    anchorTranslate: string,
  ) => {
    if (!shown) {
      const prev = domProjectionCache.get(el);
      if (prev && !prev.shown && el.style.display === 'none') return;
      domProjectionCache.set(el, { shown: false, x: 0, y: 0 });
      el.style.display = 'none';
      return;
    }
    const rx = Math.round(x);
    const ry = Math.round(y);
    const prev = domProjectionCache.get(el);
    if (
      prev &&
      prev.shown &&
      prev.x === rx &&
      prev.y === ry &&
      el.style.display === displayWhenShown
    ) {
      return;
    }
    domProjectionCache.set(el, { shown: true, x: rx, y: ry });
    if (el.style.display !== displayWhenShown) {
      el.style.display = displayWhenShown;
    }
    el.style.transform = `translate3d(${rx}px, ${ry}px, 0) ${anchorTranslate}`;
  };

  return { applyProjectedStyle, clear: () => domProjectionCache.clear() };
}
