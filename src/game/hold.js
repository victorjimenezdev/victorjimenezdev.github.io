/* What both globe renderers share on the page: the hairline to the city and
   the disc that turns the globe by hand. */

/** Draws the hairline that ties the "Home base" label to the city. */
export function createLeader(planet) {
  const label = planet?.querySelector('.hero__home');
  const line = planet?.querySelector('.hero__leader');
  if (!label || !line) return () => {};
  return (box, city, shown) => {
    const toX = box.width / 2 + city[0] * box.radius;
    const toY = box.height / 2 - city[1] * box.radius;
    const middle = label.offsetTop + label.offsetHeight / 2;
    const beside = toX < label.offsetLeft;
    const x = beside
      ? label.offsetLeft - 8
      : label.offsetLeft + label.offsetWidth / 2;
    const y = beside ? middle : middle + Math.sign(toY - middle) * 12;
    const length = Math.max(0, Math.hypot(toX - x, toY - y) - 12);
    line.style.translate = `${x}px ${y}px`;
    line.style.rotate = `${Math.atan2(toY - y, toX - x)}rad`;
    line.style.inlineSize = `${length}px`;
    /* Both fade while the city is round the back. */
    const facing = shown * Math.min(1, Math.max(0, city[2] * 4));
    line.style.opacity = String(facing);
    label.style.opacity = String(0.35 + 0.65 * facing);
  };
}

/**
 * Lets the visitor spin the globe. Vertical swipes still scroll the page: only
 * the disc itself claims horizontal movement (see touch-action in the CSS).
 * An aborted signal lets go of the disc for good.
 */
export function setupHold({
  handle,
  pose,
  globeBox,
  reducedMotion,
  onTurn,
  signal,
}) {
  const listen = (type, react) =>
    handle.addEventListener(type, react, { signal });
  let last = null;
  const mark = (event) => ({
    id: event.pointerId,
    x: event.clientX,
    y: event.clientY,
    at: event.timeStamp,
  });
  const letGo = (event) => {
    if (event.pointerId !== last?.id) return;
    last = null;
    delete handle.dataset.held;
    pose.release(performance.now(), !reducedMotion());
  };

  listen('pointerdown', (event) => {
    if (last || event.button !== 0 || event.ctrlKey) return;
    last = mark(event);
    handle.setPointerCapture(event.pointerId);
    handle.dataset.held = 'true';
    pose.grab();
  });
  listen('pointermove', (event) => {
    const box = globeBox();
    if (event.pointerId !== last?.id || !box) return;
    pose.turn(
      (event.clientX - last.x) / box.radius,
      ((event.clientY - last.y) / box.radius) * 0.6,
      (event.timeStamp - last.at) / 1000
    );
    last = mark(event);
    onTurn();
  });
  listen('pointerup', letGo);
  listen('pointercancel', letGo);
  listen('lostpointercapture', letGo);
}
