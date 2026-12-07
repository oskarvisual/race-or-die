/**
 * A minimal canvas mock for the flow test.
 *
 * jsdom does not implement the canvas API, and Phaser needs it to work
 * out what the browser can do. The mock implements just enough of it for
 * Phaser's feature detection, and the game is rendered with Phaser's
 * `HEADLESS` renderer, so nothing is ever actually drawn.
 */

class MockContext2D {
  fillStyle = '#000000';
  strokeStyle = '#000000';
  globalAlpha = 1;
  globalCompositeOperation = 'source-over';
  lineWidth = 1;
  font = '10px sans-serif';
  textAlign = 'left';
  textBaseline = 'alphabetic';
  canvas: { width: number; height: number };

  constructor(canvas: { width: number; height: number }) {
    this.canvas = canvas;
  }

  save(): void {}
  restore(): void {}
  scale(): void {}
  rotate(): void {}
  translate(): void {}
  transform(): void {}
  setTransform(): void {}
  resetTransform(): void {}
  clearRect(): void {}
  fillRect(): void {}
  strokeRect(): void {}
  beginPath(): void {}
  closePath(): void {}
  moveTo(): void {}
  lineTo(): void {}
  arc(): void {}
  arcTo(): void {}
  bezierCurveTo(): void {}
  quadraticCurveTo(): void {}
  fill(): void {}
  stroke(): void {}
  clip(): void {}
  fillText(): void {}
  strokeText(): void {}
  measureText(text: string) {
    return { width: text.length * 6 };
  }
  createLinearGradient() {
    return { addColorStop() {} };
  }
  createRadialGradient() {
    return { addColorStop() {} };
  }
  createPattern() {
    return null;
  }
  getImageData(_x: number, _y: number, w: number, h: number) {
    return {
      data: new Uint8ClampedArray(w * h * 4),
      width: w,
      height: h,
      colorSpace: 'srgb' as const,
    };
  }
  putImageData(): void {}
  drawImage(): void {}
  setLineDash(): void {}
  getLineDash(): number[] {
    return [];
  }
}

class MockImageData {
  data: Uint8ClampedArray;
  width: number;
  height: number;
  colorSpace = 'srgb' as const;

  constructor(data: Uint8ClampedArray, width: number, height: number) {
    this.data = data;
    this.width = width;
    this.height = height;
  }
}

/**
 * Install the canvas mock on the window.
 */
export function installCanvasMock(): void {
  const proto = globalThis.HTMLCanvasElement?.prototype;
  if (!proto) {
    return;
  }
  proto.getContext = function getContext(this: HTMLCanvasElement, kind: string) {
    if (kind === 'webgl' || kind === 'experimental-webgl') {
      return null;
    }
    return new MockContext2D({ width: this.width, height: this.height });
  } as unknown as HTMLCanvasElement['getContext'];

  proto.toDataURL = function toDataURL() {
    return 'data:image/png;base64,';
  };

  (globalThis as unknown as { ImageData: unknown }).ImageData = MockImageData;
}
