// Teinte dominante de la pochette, lue une fois par titre sur 40 × 40 pixels.
const SIDE = 40;
const CACHE_LIMIT = 24;
const NEUTRAL = { hue: 0, saturation: 0 };
const cache = new Map();

function toHue([r, g, b]) {
  const high = Math.max(r, g, b) / 255;
  const low = Math.min(r, g, b) / 255;
  const delta = high - low;
  if (!delta) return NEUTRAL;
  const [red, green, blue] = [r / 255, g / 255, b / 255];
  const sector = high === red ? ((green - blue) / delta) % 6 : high === green ? (blue - red) / delta + 2 : (red - green) / delta + 4;
  return { hue: Math.round((sector * 60 + 360) % 360), saturation: Math.round(Math.min(85, 100 * delta / (1 - Math.abs(high + low - 1)))) };
}

function dominant(image) {
  const canvas = document.createElement('canvas');
  canvas.width = SIDE;
  canvas.height = SIDE;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  context.drawImage(image, 0, 0, SIDE, SIDE);
  const pixels = context.getImageData(0, 0, SIDE, SIDE).data;
  const bins = new Map();
  for (let i = 0; i < pixels.length; i += 4) {
    const [r, g, b] = pixels.subarray(i, i + 3);
    const high = Math.max(r, g, b);
    const low = Math.min(r, g, b);
    if (high < 35 || low > 235) continue;
    const key = (r >> 5) * 64 + (g >> 5) * 8 + (b >> 5);
    const bin = bins.get(key) ?? { weight: 0, sum: [0, 0, 0] };
    const weight = 0.1 + ((high - low) / 255) ** 2 * 4;
    bin.weight += weight;
    [r, g, b].forEach((value, channel) => { bin.sum[channel] += value * weight; });
    bins.set(key, bin);
  }
  const best = [...bins.values()].sort((a, b) => b.weight - a.weight)[0];
  return best ? toHue(best.sum.map((value) => value / best.weight)) : NEUTRAL;
}

export async function coverColor(url) {
  if (!url) return NEUTRAL;
  if (cache.has(url)) return cache.get(url);
  const image = new Image();
  image.crossOrigin = 'anonymous';
  image.src = url;
  try {
    await image.decode();
    cache.set(url, dominant(image));
  } catch {
    // Pochette illisible : la palette neutre reste, et le prochain passage réessaie.
    return NEUTRAL;
  }
  if (cache.size > CACHE_LIMIT) cache.delete(cache.keys().next().value);
  return cache.get(url);
}
