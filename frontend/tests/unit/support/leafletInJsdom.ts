import { fireEvent } from '@testing-library/react';
import { vi } from 'vitest';

/** What Leaflet needs and jsdom lacks. Import this file before anything that imports Leaflet. */
Object.defineProperty(SVGSVGElement.prototype, 'createSVGRect', { configurable: true, value: () => ({}) });
Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 800 });
Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get: () => 600 });

let resizeCallbacks: Array<() => void> = [];
vi.stubGlobal(
  'ResizeObserver',
  class {
    constructor(private readonly callback: () => void) {
      resizeCallbacks.push(callback);
    }
    observe() {}
    disconnect() {
      resizeCallbacks = resizeCallbacks.filter((callback) => callback !== this.callback);
    }
  },
);

export function resizeMap(width: number, height: number) {
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => width });
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get: () => height });
  resizeCallbacks.forEach((callback) => callback());
}

export const tiles = () => [...document.querySelectorAll<HTMLImageElement>('img.leaflet-tile')];

/** The answers of the tile server to every tile now on the map. */
export function answerTiles(answer: (index: number) => 'load' | 'error') {
  tiles().forEach((tile, index) => (answer(index) === 'load' ? fireEvent.load(tile) : fireEvent.error(tile)));
}
