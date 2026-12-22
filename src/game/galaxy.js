/* The galaxy map turns the 11 professional sectors into planets. Scanning a
   planet logs its projects; the totals stay exactly the documented ones. The
   map is an enhancement: the same facts are in the mission cards below and in
   the noscript fallback. */

import { startSectorMap } from './sector-map.js';

/* Three orbit rings. Angles are spread so labels on neighbouring planets do
   not collide at desktop sizes. */
const RINGS = [
  { rx: 21, ry: 19, angles: [210, 330, 110] },
  { rx: 33, ry: 31, angles: [270, 26, 150, 71] },
  { rx: 43, ry: 41, angles: [345, 190, 235, 124] },
];

/* Every planet uses the palette orange (OKLCH hue of #e87b28). */
export const HUES = new Array(11).fill(52);

/**
 * @param {object} options
 * @param {Array<{id: string, title: string, description: string, projectCount: number}>} options.sectors
 * @param {number} options.total
 * @param {{isLight: () => boolean, isPhosphor: () => boolean, reducedMotion: () => boolean}} options.scene
 * @param {(sectorId: string) => void} options.onScan
 * @param {(scanned: number) => void} options.onProgress
 * @param {(sectorId: string) => void} [options.onJump]
 * @returns {{scan: (sectorId: string) => void} | null}
 */
export function setupGalaxy({
  sectors,
  total,
  scene,
  onScan,
  onProgress,
  onJump,
}) {
  const root = document.getElementById('galaxy');
  const list = document.getElementById('galaxy-planets');
  const body = document.getElementById('galaxy-scan-body');
  const found = document.getElementById('galaxy-found');
  const meter = document.getElementById('galaxy-meter');
  const live = document.getElementById('galaxy-live');
  if (!root || !list || !body) return null;

  const scanned = new Set();
  const slots = RINGS.flatMap((ring) =>
    ring.angles.map((angle) => ({ ...ring, angle }))
  );
  const maxCount = Math.max(...sectors.map((s) => s.projectCount));

  const buttons = sectors.map((sector, index) => {
    const slot = slots[index % slots.length];
    const radians = (slot.angle * Math.PI) / 180;
    const li = document.createElement('li');
    li.className = 'planet-slot';
    const x = 50 + Math.cos(radians) * slot.rx;
    li.style.setProperty('--x', `${x}%`);
    /* Labels near the map's side edges grow inward instead of clipping. */
    if (x < 20) li.dataset.edge = 'start';
    else if (x > 80) li.dataset.edge = 'end';
    li.style.setProperty('--y', `${50 + Math.sin(radians) * slot.ry}%`);

    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'planet';
    button.dataset.sector = sector.id;
    button.setAttribute('aria-pressed', 'false');
    button.style.setProperty('--hue', String(HUES[index % HUES.length]));
    button.style.setProperty(
      '--size',
      String(0.55 + 0.45 * Math.sqrt(sector.projectCount / maxCount))
    );
    li.style.setProperty('--delay', `${index * -0.7}s`);

    const orb = document.createElement('span');
    orb.className = 'planet__orb';
    orb.setAttribute('aria-hidden', 'true');

    const label = document.createElement('span');
    label.className = 'planet__label';
    label.textContent = sector.title;

    const count = document.createElement('span');
    count.className = 'planet__count';
    count.textContent = String(sector.projectCount);
    const unit = document.createElement('span');
    unit.className = 'visually-hidden';
    unit.textContent = ` projects`;
    count.appendChild(unit);

    button.append(orb, label, count);
    li.appendChild(button);
    list.appendChild(li);
    return button;
  });

  function renderScan(sector, hue) {
    const fragment = document.createDocumentFragment();
    const title = document.createElement('p');
    title.className = 'galaxy__scan-title';
    title.textContent = sector.title;
    const stat = document.createElement('p');
    stat.className = 'galaxy__scan-stat';
    const number = document.createElement('span');
    number.textContent = String(sector.projectCount);
    stat.append(number, ' projects delivered with project teams');
    const desc = document.createElement('p');
    desc.className = 'galaxy__scan-desc';
    desc.textContent = sector.description;
    const jump = document.createElement('button');
    jump.type = 'button';
    jump.className = 'btn btn--ghost btn--small galaxy__jump';
    jump.dataset.sector = sector.id;
    jump.textContent = 'Jump to sector card';
    fragment.append(title, stat, desc, jump);
    body.style.setProperty('--hue', String(hue));
    body.replaceChildren(fragment);
  }

  function scan(button) {
    const sector = sectors.find((s) => s.id === button.dataset.sector);
    if (!sector) return;
    const hue = button.style.getPropertyValue('--hue');

    /* Applied synchronously, not inside a view transition: the transition
       overlay would swallow rapid clicks on the next planets. The readout
       animates in with CSS instead. */
    buttons.forEach((b) =>
      b.setAttribute('aria-pressed', String(b === button))
    );
    button.dataset.scanned = 'true';
    renderScan(sector, hue);

    const isNew = !scanned.has(sector.id);
    scanned.add(sector.id);
    const logged = sectors
      .filter((s) => scanned.has(s.id))
      .reduce((sum, s) => sum + s.projectCount, 0);
    found.textContent = `${logged} / ${total} projects`;
    meter.style.setProperty('--progress', String(logged / total));
    live.textContent = `Scanned ${sector.title}: ${sector.projectCount} projects. ${logged} of ${total} projects discovered.`;
    onScan(sector.id, isNew);
    onProgress(scanned.size, logged);
  }

  list.addEventListener('click', (event) => {
    const button = event.target.closest('.planet');
    if (button) scan(button);
  });

  /* Arrow keys move between planets, like a level-select screen. */
  list.addEventListener('keydown', (event) => {
    const index = buttons.indexOf(document.activeElement);
    if (index === -1) return;
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[
      event.key
    ];
    if (!step) return;
    event.preventDefault();
    buttons[(index + step + buttons.length) % buttons.length].focus();
  });

  /* One-click tour: scans the next sector that has not been logged yet,
     then keeps cycling once every sector is on the map. */
  const next = document.createElement('button');
  next.type = 'button';
  next.className = 'btn btn--primary btn--small galaxy__next';
  next.id = 'galaxy-next';
  next.textContent = 'Scan next sector';
  root.querySelector('.galaxy__progress')?.before(next);

  next.addEventListener('click', () => {
    const pressed = buttons.findIndex(
      (b) => b.getAttribute('aria-pressed') === 'true'
    );
    const order = buttons
      .map((_, i) => buttons[(pressed + 1 + i) % buttons.length])
      .filter(Boolean);
    const target =
      order.find((b) => !scanned.has(b.dataset.sector)) || order[0];
    scan(target);
  });

  body.addEventListener('click', (event) => {
    const jump = event.target.closest('.galaxy__jump');
    if (jump) onJump?.(jump.dataset.sector);
  });

  root.hidden = false;

  startSectorMap({
    map: root.querySelector('.galaxy__map'),
    core: root.querySelector('.galaxy__core'),
    buttons,
    projects: sectors.map((sector) => sector.projectCount),
    ...scene,
  });

  return {
    /** Scans a sector by id without a pointer event (no analytics click). */
    scan(sectorId) {
      const button = buttons.find((b) => b.dataset.sector === sectorId);
      if (button) scan(button);
    },
  };
}
