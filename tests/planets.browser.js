import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium, firefox, webkit } from 'playwright';

/* Checks the globe and the sector map in a browser that has WebGL2, then takes
   WebGL away in each supported way and checks that the page still works. */
const base = process.env.PORTFOLIO_URL || 'http://127.0.0.1:4337';
const engineName = process.env.PORTFOLIO_BROWSER || 'chromium';
const engine = { chromium, firefox, webkit }[engineName];
assert.ok(engine, 'a supported browser engine must be selected');
const output = resolve(
  process.env.PORTFOLIO_EVIDENCE_DIR || `evidence/planets-${engineName}`
);
mkdirSync(output, { recursive: true });

const MORNING = new Date('2026-12-22T14:30:00Z');
const NIGHT = new Date('2026-12-23T01:30:00Z');
const results = { url: base, engine: engineName, checks: [], frames: {} };
/* Headless Chromium emulates WebGL unless it is given the Mac's own GPU. */
const metal = engineName === 'chromium' && process.platform === 'darwin';
const browser = await engine.launch({
  args: metal ? ['--use-angle=metal', '--enable-gpu'] : [],
});

/* Errors from every page this run opens. */
const everyProblem = [];
async function open({
  width = 1440,
  height = 900,
  theme = 'light',
  now = MORNING,
  init,
  ...context
} = {}) {
  const ctx = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: 2,
    ...context,
  });
  await ctx.clock.setFixedTime(now);
  await ctx.addInitScript((value) => {
    localStorage.setItem('analytics-consent', 'denied');
    localStorage.setItem('theme-v2', value);
  }, theme);
  if (init) await ctx.addInitScript(init);
  await ctx.route('https://dev.to/api/articles?**', (route) =>
    route.fulfill({ json: [] })
  );
  const page = await ctx.newPage();
  const problems = [];
  page.on('pageerror', (error) => {
    problems.push(error.message);
    everyProblem.push(error.message);
  });
  page.on('console', (message) => {
    if (/shader unavailable/i.test(message.text()))
      problems.push(message.text());
  });
  await page.goto(base, { waitUntil: 'networkidle' });
  return { ctx, page, problems };
}

const painted = (page) =>
  page.evaluate(() => ({
    sky: document.documentElement.dataset.sky ?? null,
    worlds: document.querySelector('.galaxy__map').dataset.worlds ?? null,
  }));
const BOTH = { sky: 'webgl', worlds: 'canvas' };
const NEITHER = { sky: null, worlds: null };
const SOFT = { sky: 'canvas', worlds: 'canvas' };
const leader = (page) =>
  page.locator('.hero__leader').evaluate((node) => node.style.cssText);
/** Where the hairline meets the city, in CSS pixels across the hero globe. */
const cityX = (page) =>
  page.locator('.hero__leader').evaluate((node) => {
    const [x] = node.style.translate.split(' ').map(parseFloat);
    const length = parseFloat(node.style.inlineSize) + 12;
    return x + Math.cos(parseFloat(node.style.rotate)) * length;
  });
const showing = (page, state) =>
  page.waitForFunction(({ sky, worlds }) => {
    const map = document.querySelector('.galaxy__map');
    return (
      (document.documentElement.dataset.sky ?? null) === sky &&
      (map.dataset.worlds ?? null) === worlds
    );
  }, state);
const pass = (name) => results.checks.push(name);
/** Average time between frames, in milliseconds. */
const frameTime = (page) =>
  page.evaluate(
    () =>
      new Promise((done) => {
        const times = [];
        const tick = (now) => {
          times.push(now);
          if (times.length < 91) requestAnimationFrame(tick);
          else done((times.at(-1) - times[0]) / 90);
        };
        requestAnimationFrame(tick);
      })
  );

async function showMap(page) {
  await page.locator('.galaxy__map').scrollIntoViewIfNeeded();
  await page.waitForTimeout(400);
  /* Every globe has ground once the middle of each orb is opaque. */
  await page.waitForFunction(() => {
    const canvas = document.querySelector('.galaxy__worlds');
    const box = canvas.getBoundingClientRect();
    const scale = canvas.width / box.width;
    const pen = canvas.getContext('2d');
    return [...document.querySelectorAll('.planet__orb')].every((orb) => {
      const rect = orb.getBoundingClientRect();
      const x = (rect.left - box.left + rect.width / 2) * scale;
      const y = (rect.top - box.top + rect.height / 2) * scale;
      return pen.getImageData(x, y, 1, 1).data[3] === 255;
    });
  });
}

/* The phone layout pins the scan panel over the rows, so scans are sent to
   the buttons directly. tests/browser.js covers real pointer clicks. */
async function scanFirst(page, count) {
  await page.locator('.planet').evaluateAll((planets, limit) => {
    planets.slice(0, limit).forEach((planet) => planet.click());
  }, count);
  await page.waitForTimeout(1200);
}

async function capture(theme, width) {
  const phone = width === 375;
  const { ctx, page, problems } = await open({
    width,
    height: phone ? 812 : 900,
    theme,
  });
  assert.deepEqual(await painted(page), BOTH, problems.join('\n'));
  await page.waitForTimeout(2200);
  const name = `${width}-${theme}`;
  await page.screenshot({ path: `${output}/hero-${name}.png` });
  const home = await page.locator('.hero__home').boundingBox();
  const header = await page.locator('.site-header').boundingBox();
  assert.ok(
    home.x >= 0 &&
      home.x + home.width <= width &&
      home.y >= header.y + header.height,
    `the home label is clear of the edges and header at ${width}`
  );
  const coords = await page
    .locator('.hero__coords:not(.hero__home)')
    .boundingBox();
  assert.ok(
    coords.y >= header.y + header.height &&
      (coords.y + coords.height <= home.y ||
        home.y + home.height <= coords.y ||
        coords.x + coords.width <= home.x),
    `the coordinates are clear of the header and home label at ${width}`
  );
  await showMap(page);
  await page
    .locator('.galaxy__map')
    .screenshot({ path: `${output}/map-${name}-dark-side.png` });
  await scanFirst(page, 11);
  const map = await page.locator('.galaxy__map').boundingBox();
  const panel = await page.locator('.galaxy__scan').boundingBox();
  if (!phone) {
    assert.ok(
      map.x + map.width <= panel.x,
      'the map stays beside the scan panel after a scan'
    );
  }
  await page
    .locator('.galaxy__map')
    .screenshot({ path: `${output}/map-${name}-scanned.png` });
  assert.deepEqual(problems, []);
  await ctx.close();
}

try {
  await Promise.all([
    capture('light', 1440),
    capture('light', 375),
    capture('dark', 1440),
    capture('dark', 375),
  ]);
  pass('both canvases paint in both themes at 1440 and 375');

  {
    const { ctx, page } = await open({ now: NIGHT });
    await page.waitForTimeout(2200);
    await page.screenshot({ path: `${output}/hero-1440-light-night.png` });

    const globe = await page.locator('#hero-planet').boundingBox();
    const x = globe.x + globe.width / 2;
    const y = globe.y + globe.height / 2;
    const before = await cityX(page);
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x - 120, y + 20, { steps: 8 });
    assert.equal(
      await page.locator('.hero__grab').getAttribute('data-held'),
      'true'
    );
    /* Idle sway moves the city by less than 25 px. */
    const deadline = Date.now() + 3000;
    let moved = 0;
    while (moved <= 50 && Date.now() < deadline) {
      await page.waitForTimeout(50);
      moved = before - (await cityX(page));
    }
    assert.ok(moved > 50, `dragging west turns the globe, moved ${moved}`);
    await page.screenshot({ path: `${output}/hero-1440-light-dragged.png` });
    await page.mouse.up();
    pass('the globe turns by hand and the city marker follows');

    /* Frame times only mean something next to the renderer that made them. */
    results.frames.renderer = await page.evaluate(() => {
      const gl = document.createElement('canvas').getContext('webgl2');
      const info = gl.getExtension('WEBGL_debug_renderer_info');
      return gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER);
    });
    results.frames.hero = await page.evaluate(
      () =>
        new Promise((done) => {
          const times = [];
          const tick = (now) => {
            times.push(now);
            if (times.length < 91) requestAnimationFrame(tick);
            else done((times.at(-1) - times[0]) / 90);
          };
          requestAnimationFrame(tick);
        })
    );
    await ctx.close();
  }

  {
    const { ctx, page } = await open({ theme: 'dark' });
    const lose = (selector, action) =>
      page.evaluate(
        ([target, method]) => {
          const canvas = document.querySelector(target);
          canvas.lossHandle ??= canvas
            .getContext('webgl2')
            .getExtension('WEBGL_lose_context');
          canvas.lossHandle[method]();
        },
        [selector, action]
      );
    await lose('#sky', 'loseContext');
    await showing(page, SOFT);
    await page.screenshot({ path: `${output}/hero-1440-dark-lost.png` });
    await lose('#sky', 'restoreContext');
    await showing(page, BOTH);
    assert.equal(await page.locator('.hero__soft').count(), 0);
    pass('a lost context hands over to the 2D globe, a restored one repaints');
    await ctx.close();
  }

  {
    const { ctx, page } = await open({
      init: () => {
        const original = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function (type, ...rest) {
          return type.startsWith('webgl')
            ? null
            : original.call(this, type, ...rest);
        };
      },
    });
    assert.deepEqual(await painted(page), SOFT);
    await page.waitForTimeout(1500);
    const start = await cityX(page);
    results.frames.withoutWebgl = await frameTime(page);
    const spun = (await cityX(page)) - start;
    assert.ok(spun > 5, `the globe spins without WebGL, moved ${spun}`);
    await page.screenshot({ path: `${output}/hero-1440-light-no-webgl.png` });
    await showMap(page);
    const map = () => page.locator('.galaxy__worlds').screenshot();
    const early = await map();
    results.frames.map = await frameTime(page);
    assert.ok(!early.equals(await map()), 'the worlds turn without WebGL');
    assert.equal(
      await page.locator('.planet__orb--ringed').count(),
      0,
      'no world has a ring'
    );
    await scanFirst(page, 2);
    await page
      .locator('.galaxy__map')
      .screenshot({ path: `${output}/map-1440-light-no-webgl.png` });
    assert.equal(
      await page.locator('.planet[data-scanned="true"]').count(),
      2,
      'the map still scans without WebGL'
    );
    pass('the page works without WebGL2');
    await ctx.close();
  }

  {
    const { ctx, page } = await open({ reducedMotion: 'reduce' });
    assert.deepEqual(await painted(page), BOTH);
    await page.waitForTimeout(800);
    const first = await leader(page);
    await page.screenshot({ path: `${output}/hero-1440-light-reduced.png` });
    const clip = await page.locator('#hero-planet').boundingBox();
    clip.width = Math.min(clip.width, 1440 - clip.x);
    clip.height = Math.min(clip.height, 900 - clip.y);
    const globe = (moment) =>
      page.screenshot({ clip, path: `${output}/still-${moment}.png` });
    const still = await globe('first');
    await page.waitForTimeout(700);
    assert.equal(await leader(page), first);
    assert.ok(
      still.equals(await globe('later')),
      'the scene holds still under reduced motion'
    );
    await showMap(page);
    const worlds = page.locator('.galaxy__worlds');
    const resting = await worlds.screenshot();
    await page.waitForTimeout(500);
    assert.ok(
      resting.equals(await worlds.screenshot()),
      'the map holds still under reduced motion'
    );
    await scanFirst(page, 1);
    assert.equal(await page.locator('.planet[data-scanned="true"]').count(), 1);
    pass('reduced motion shows one finished still frame');
    await ctx.close();
  }

  {
    const { ctx, page } = await open({ forcedColors: 'active' });
    const forced = await page.evaluate(
      () => matchMedia('(forced-colors: active)').matches
    );
    if (forced) {
      assert.deepEqual(await painted(page), NEITHER);
      pass('forced colours keep the CSS planets');
    } else {
      results.checks.push('forced colours: NOT TESTED, engine lacks emulation');
    }
    await ctx.close();
  }
  assert.deepEqual(everyProblem, []);
  pass('no page raised an error');
} finally {
  await browser.close();
  writeFileSync(`${output}/results.json`, JSON.stringify(results, null, 2));
}
// eslint-disable-next-line no-console
console.log(JSON.stringify(results, null, 2));
