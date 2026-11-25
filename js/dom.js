export const $ = (selector, root = document) => root.querySelector(selector);
export const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ESCAPES[c]);

export const icon = (name, extra = '') => `<svg class="icon ${extra}" aria-hidden="true"><use href="#i-${name}"/></svg>`;

export const info = text => `<span class="info" tabindex="0" role="note" aria-label="${esc(text)}" data-tip="${esc(text)}">${icon('info')}</span>`;

let toastTimer = 0;
export function toast(message, action) {
  const el = $('#toast');
  const hide = () => el.classList.remove('show');
  el.innerHTML = `<span>${esc(message)}</span>${action ? `<button type="button" class="btn link">${esc(action.label)}</button>` : ''}`;
  if (action) {
    $('button', el).addEventListener('click', () => { hide(); action.run(); }, { once: true });
  }
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(hide, action ? 6000 : 2600);
}

export function showTip(html, x, y, anchor) {
  const tip = $('#tip');
  tip.innerHTML = html;
  tip.classList.add('show');
  const box = tip.getBoundingClientRect();
  let left = anchor ? x - box.width / 2 : x + 14;
  let top = anchor ? y + 8 : y + 16;
  if (top + box.height > innerHeight - 6) top = anchor ? anchor.top - box.height - 8 : y - box.height - 10;
  left = Math.min(Math.max(6, left), innerWidth - box.width - 6);
  tip.style.left = `${left}px`;
  tip.style.top = `${Math.max(6, top)}px`;
}

export function hideTip() {
  $('#tip').classList.remove('show');
}

export function initTooltips() {
  const tipTarget = event => event.target.closest?.('[data-tip]');
  const showFor = el => {
    const box = el.getBoundingClientRect();
    showTip(esc(el.dataset.tip), box.left + box.width / 2, box.bottom, box);
  };
  document.addEventListener('pointerover', event => {
    const el = tipTarget(event);
    if (el && event.pointerType !== 'touch') showFor(el);
  });
  document.addEventListener('pointerout', event => {
    const el = tipTarget(event);
    if (el && !el.contains(event.relatedTarget)) hideTip();
  });
  document.addEventListener('pointerdown', event => {
    const el = event.target.closest?.('.info[data-tip]');
    if (el && event.pointerType === 'touch') showFor(el);
    else hideTip();
  });
  document.addEventListener('focusin', event => {
    const el = tipTarget(event);
    if (el?.matches(':focus-visible')) showFor(el);
  });
  document.addEventListener('focusout', hideTip);
  document.addEventListener('scroll', hideTip, true);
}

export function anchorPopover(popover, anchor) {
  const box = anchor.getBoundingClientRect();
  const menu = popover.getBoundingClientRect();
  const left = Math.min(Math.max(8, box.right - menu.width), innerWidth - menu.width - 8);
  const below = box.bottom + 6;
  const top = below + menu.height <= innerHeight - 8 ? below : Math.max(8, box.top - menu.height - 6);
  popover.style.left = `${left}px`;
  popover.style.top = `${top}px`;
}

export function initMenu(button, popover) {
  popover.addEventListener('beforetoggle', event => {
    if (event.newState === 'open') popover.style.visibility = 'hidden';
  });
  popover.addEventListener('toggle', event => {
    button.setAttribute('aria-expanded', String(event.newState === 'open'));
    if (event.newState !== 'open') return;
    anchorPopover(popover, button);
    popover.style.visibility = '';
  });
}
