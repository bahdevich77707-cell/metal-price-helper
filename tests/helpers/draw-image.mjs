/* Картинки для тестов распознавания таблиц: белый лист RGBA (как ImageData), линии рамки и «чернила» текста.
   Чужих сканов в репозитории нет — таблицы рисуются здесь. */

export function blank(width, height) {
  const data = new Uint8ClampedArray(width * height * 4).fill(255);
  return { width, height, data };
}

function dot(img, x, y, lum = 20) {
  if (x < 0 || y < 0 || x >= img.width || y >= img.height) return;
  const i = (y * img.width + x) * 4;
  img.data[i] = img.data[i + 1] = img.data[i + 2] = lum;
}

/** Закрашенный прямоугольник (линия рамки или «слово») */
export function fill(img, x, y, w, h, lum = 20) {
  for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) dot(img, xx, yy, lum);
  return img;
}

export const hline = (img, x1, x2, y, t = 2, lum = 20) => fill(img, x1, y, x2 - x1 + t, t, lum);
export const vline = (img, x, y1, y2, t = 2, lum = 20) => fill(img, x, y1, t, y2 - y1 + t, lum);

/** «Текст» в клетке: несколько штрихов высотой с букву */
export function word(img, x, y, w = 80, h = 22) {
  for (let k = 0; k < w; k += 9) fill(img, x + k, y, 5, h);
  return img;
}

/**
 * Сетка: строки по ys (горизонтальные линии), колонки по xs (вертикальные линии).
 * merged — номера полос (между ys[i] и ys[i+1]), где внутренних вертикальных линий нет (объединённая клетка).
 */
export function grid(img, xs, ys, merged = [], { lum = 20, t = 2, outer = true } = {}) {
  for (const y of ys) hline(img, xs[0], xs[xs.length - 1], y, t, lum);
  for (let b = 0; b + 1 < ys.length; b++) {
    xs.forEach((x, i) => {
      const inner = i > 0 && i < xs.length - 1;
      if (inner && merged.includes(b)) return;
      if (!inner && !outer) return; // скриншот обрезал рамку таблицы слева и справа
      vline(img, x, ys[b], ys[b + 1], t, lum);
    });
  }
  return img;
}
