import type { LightPoint } from '@/types/lightPoint';

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** The popup shows the city's lamp ID and one action: report this lamp. */
export function buildLightPointPopupHtml(
  point: LightPoint,
  labels: { inventory: string; choose: string }
): string {
  return `
    <div class="lightPointPopup">
      <p class="lightPointPopupRow"><span class="lightPointPopupLabel">${escapeHtml(labels.inventory)}:</span> ${escapeHtml(point.inventory_number)}</p>
      <button class="lightPointPopupButton" type="button" data-select-light-point="${point.id}">${escapeHtml(labels.choose)}</button>
    </div>
  `;
}
