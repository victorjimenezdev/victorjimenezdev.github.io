/* The continents, drawn once as a flat map that the globe's terrain is built
   from. Coastlines are Natural Earth data (public domain) in TopoJSON form. */

import world from 'world-atlas/land-110m.json';

const WIDTH = 2048;
const HEIGHT = WIDTH / 2;

/** Undoes the TopoJSON packing: each point is stored as a step from the last. */
function unpack({ arcs, transform }) {
  const [scaleX, scaleY] = transform.scale;
  const [originX, originY] = transform.translate;
  return arcs.map((arc) => {
    let x = 0;
    let y = 0;
    return arc.map(([dx, dy]) => {
      x += dx;
      y += dy;
      return [x * scaleX + originX, y * scaleY + originY];
    });
  });
}

/** Makes a ring continuous where it crosses the 180th meridian. */
function unwrap(ring) {
  let turn = 0;
  const points = ring.map(([lon, lat], i) => {
    const jump = i ? lon - ring[i - 1][0] : 0;
    if (Math.abs(jump) > 180) turn -= Math.sign(jump) * 360;
    return [lon + turn, lat];
  });
  /* Antarctica runs all the way round, so it closes along the pole. */
  const first = points[0][0];
  const last = points.at(-1)[0];
  if (Math.abs(last - first) > 180) points.push([last, -90], [first, -90]);
  return points;
}

/** Draws land white on black: longitude across, north at the top. */
export function drawLand() {
  const canvas = document.createElement('canvas');
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const pen = canvas.getContext('2d');
  pen.fillStyle = 'black';
  pen.fillRect(0, 0, WIDTH, HEIGHT);

  const arcs = unpack(world);
  const polygons = world.objects.land.geometries.flatMap(({ arcs: shape }) =>
    shape.flat()
  );
  pen.beginPath();
  for (const ring of polygons) {
    const points = unwrap(
      ring.flatMap((index) =>
        /* A negative index means the same line walked backwards. */
        index < 0 ? [...arcs[~index]].reverse() : arcs[index]
      )
    );
    /* Copies on both sides fill in whatever crosses the map's edge. */
    for (const shift of [-360, 0, 360]) {
      points.forEach(([lon, lat], i) => {
        const x = ((lon + shift + 180) / 360) * WIDTH;
        const y = ((90 - lat) / 180) * HEIGHT;
        if (i) pen.lineTo(x, y);
        else pen.moveTo(x, y);
      });
      pen.closePath();
    }
  }
  pen.fillStyle = 'white';
  pen.fill('evenodd');
  return canvas;
}
