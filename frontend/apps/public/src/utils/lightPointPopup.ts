import type { LightPoint } from '@/types/lightPoint';

export interface LampLabels {
  inventory: string;
  choose: string;
}

function element<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, ...children: Array<Node | string>) {
  const node = document.createElement(tag);
  node.className = className;
  node.append(...children);
  return node;
}

/** The popup shows the city's lamp ID and one action: report this lamp. */
export function createLightPointPopup(point: LightPoint, labels: LampLabels, onSelect: () => void): HTMLElement {
  const button = element('button', 'lightPointPopupButton', labels.choose);
  button.type = 'button';
  button.addEventListener('click', onSelect);
  return element(
    'div',
    'lightPointPopup',
    element(
      'p',
      'lightPointPopupRow',
      element('span', 'lightPointPopupLabel', `${labels.inventory}:`),
      ` ${point.inventory_number}`,
    ),
    button,
  );
}
