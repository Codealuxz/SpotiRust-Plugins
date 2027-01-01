// L'écran de veille lui-même : une scène à la fois, un fondu entre deux scènes, tout l'écran, et le premier geste ramène à l'app.
const PALETTES = [
  ['braise', 'Braise', ['#0b0706', '#4a1411', '#c2371f', '#f59a3c', '#ffe9c2']],
  ['aube', 'Aube', ['#0a1222', '#24426b', '#d0685e', '#f7ab7d', '#fdebd3']],
  ['glacier', 'Glacier', ['#04080f', '#10304f', '#2f78b7', '#93cbee', '#f3fafe']],
  ['lagon', 'Lagon', ['#03090c', '#0c3a47', '#1c94a3', '#e7c48b', '#fff5e0']],
  ['lune', 'Lune', ['#080808', '#2a2826', '#8c857a', '#d9d0c0', '#fffaf0']],
].map(([id, name, colors]) => ({ id, name, css: colors, colors: colors.map((hex) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255)) }));

const HIDE_MS = 3200;
const FADE_MS = 900;
const LEAVE_MS = 260;
const SWIPE_PX = 50;
// Un frôlement de table ne compte pas : il faut un vrai déplacement, et pas dans l'instant qui suit l'ouverture.
const MOVE_PX = 8;
const STILL_MS = 600;
const CALM_MS = 800;
// Au-delà, l'animation de plein écran du système est finie à coup sûr.
const TRANSITION_MS = 3000;
const PHONE_DETAIL = 0.4;
const ARROWS = { ArrowRight: ['go', 1], ArrowLeft: ['go', -1], ArrowDown: ['recolor', 1], ArrowUp: ['recolor', -1] };
// Seules, ces touches ne veulent rien dire (capture d'écran, volume, raccourci en cours).
const SILENT = /^(Shift|Control|Alt|Meta|CapsLock|Fn|Dead|Audio|Media|Brightness)/;
// Rendu au plus à deux pixels par point ; au-delà la différence ne se voit pas et la carte graphique chauffe.
const MAX_DENSITY = 2;
const MAX_PIXELS = 3.7e6;
const SLOW_FRAME_MS = 24;
const SAMPLE_FRAMES = 45;
const LOWEST_QUALITY = 0.4;
const CHEVRON = 'm13.586 12l-4.95-4.95c-.574-.654-.22-1.707.707-1.707c.278 0 .503.114.707.293l5.657 5.657c.179.204.293.429.293.707s-.114.503-.293.707l-5.657 5.657a.999.999 0 0 1-1.414-1.414Z';
const SVG = 'http://www.w3.org/2000/svg';

function drawing(path, turn = 0) {
  const svg = document.createElementNS(SVG, 'svg');
  for (const [name, value] of Object.entries({ viewBox: '0 0 24 24', width: 22, height: 22, fill: 'currentColor', 'aria-hidden': 'true' })) svg.setAttribute(name, value);
  const shape = document.createElementNS(SVG, 'path');
  shape.setAttribute('d', path);
  if (turn) shape.setAttribute('transform', `rotate(${turn} 12 12)`);
  svg.append(shape);
  return svg;
}

// La fenêtre passe en plein écran par la commande de l'app, celle des paroles en grand : contrairement à requestFullscreen,
// elle marche sans clic, donc aussi quand la veille s'ouvre toute seule. Rend de quoi revenir à la taille d'avant.
let forget = () => {};
function fillScreen() {
  forget();
  if (innerHeight >= screen.height) return () => {};
  const ask = (on) => window.ipc.postMessage(JSON.stringify({ type: 'fullscreen', on }));
  const before = [innerWidth, innerHeight];
  let grown = false;
  let leaving = false;
  const undo = () => {
    forget();
    ask(false);
  };
  // Sans changement de taille, la fenêtre était déjà en plein écran : on l'y laisse.
  function watch() {
    if (innerWidth === before[0] && innerHeight === before[1]) return;
    grown = true;
    if (leaving) undo();
  }
  forget = () => removeEventListener('resize', watch);
  addEventListener('resize', watch);
  ask(true);
  return () => {
    leaving = true;
    if (grown) undo();
    else setTimeout(() => removeEventListener('resize', watch), TRANSITION_MS);
  };
}

export function createSaver(spotirust, { scenes, createKit, prefs, save, phone, onClose }) {
  const { player, ui } = spotirust;
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0.5 : 1;
  const broken = new Set();
  const quality = new Map();
  const settled = new Set();
  let current = null;
  let leaving = null;
  let index = Math.max(0, scenes.findIndex((scene) => scene.id === prefs.scene));
  let frame = 0;
  let last = 0;
  let shownAt = 0;
  let hideTimer = 0;
  let closed = false;
  const stops = [];

  const button = (label, content, onClick, className = '') => ui.el('button', { class: `veille-bouton ${className}`, attrs: { type: 'button', 'aria-label': label, title: label }, on: { click: onClick } }, [content]);
  const stage = ui.el('div', { class: 'veille-scene', attrs: { 'aria-hidden': 'true' } });
  const clock = ui.el('time', { class: 'veille-heure' });
  const track = ui.el('p', { class: 'veille-titre' });
  const name = ui.el('strong');
  const rank = ui.el('span', { class: 'veille-rang' });
  const swatch = ui.el('span', { class: 'veille-nuancier', attrs: { 'aria-hidden': 'true' } });
  const colorName = ui.el('span');
  const node = ui.el('section', { class: 'veille', attrs: { role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Écran de veille', tabindex: '-1', 'data-plugin': spotirust.id } }, [
    stage,
    ui.el('div', { class: 'veille-infos' }, [clock, track]),
    ...(phone ? [
      button('Fermer', ui.icon('close', 22), () => close(), 'veille-fermer'),
      ui.el('div', { class: 'veille-barre' }, [
        button('Scène précédente', drawing(CHEVRON, 180), () => go(-1)),
        ui.el('div', { class: 'veille-nom', attrs: { 'aria-live': 'polite' } }, [name, rank]),
        button('Scène suivante', drawing(CHEVRON), () => go(1)),
        ui.el('button', { class: 'veille-couleur', attrs: { type: 'button', 'aria-label': 'Changer les couleurs' }, on: { click: () => recolor(1) } }, [swatch, colorName]),
      ]),
    ] : [
      ui.el('div', { class: 'veille-legende', attrs: { 'aria-live': 'polite' } }, [
        ui.el('p', {}, [name, rank]),
        ui.el('p', {}, [swatch, colorName]),
        ui.el('p', { class: 'veille-aide', text: '← →  scène     ↑ ↓  couleurs' }),
      ]),
    ]),
  ]);

  const paletteOf = (scene) => PALETTES.find((palette) => palette.id === prefs.colors[scene.id]) ?? PALETTES.find((palette) => palette.id === scene.palette);

  function describe() {
    const scene = scenes[index];
    const palette = paletteOf(scene);
    name.textContent = scene.name;
    rank.textContent = `${index + 1} / ${scenes.length}`;
    colorName.textContent = palette.name;
    swatch.replaceChildren(...palette.css.slice(1).map((color) => {
      const chip = ui.el('i');
      chip.style.background = color;
      return chip;
    }));
  }

  function fit(run) {
    const width = Math.max(1, stage.clientWidth);
    const height = Math.max(1, stage.clientHeight);
    const density = Math.min(devicePixelRatio || 1, MAX_DENSITY, Math.sqrt(MAX_PIXELS / (width * height)));
    const scale = density * run.scene.scale * (quality.get(run.scene.id) ?? 1);
    const size = [Math.max(2, Math.round(width * scale)), Math.max(2, Math.round(height * scale))];
    if (run.canvas.width === size[0] && run.canvas.height === size[1]) return;
    [run.canvas.width, run.canvas.height] = size;
    run.view.resize?.(...size);
  }

  function start(scene) {
    const canvas = ui.el('canvas');
    stage.append(canvas);
    const run = { scene, canvas, kit: null, view: null, time: 0, frames: 0, spent: 0 };
    try {
      run.kit = createKit(canvas, { detail: phone ? PHONE_DETAIL : 1 });
      run.view = scene.build(run.kit);
      paint(run);
      fit(run);
      run.view.frame(0, 1 / 60);
    } catch (error) {
      stop(run);
      throw error;
    }
    return run;
  }

  const paint = (run) => run.kit.setPalette(paletteOf(run.scene).colors);

  function stop(run) {
    if (!run) return;
    clearTimeout(run.timer);
    run.kit?.dispose();
    run.canvas.remove();
  }

  function show(step) {
    for (let tries = 0; tries < scenes.length; tries++) {
      const scene = scenes[index];
      if (!broken.has(scene.id)) {
        try {
          const next = start(scene);
          stop(leaving);
          leaving = current;
          current = next;
          const old = leaving;
          if (old) {
            old.canvas.classList.add('is-partie');
            old.timer = setTimeout(() => {
              stop(old);
              if (leaving === old) leaving = null;
            }, FADE_MS);
          }
          shownAt = performance.now();
          prefs.scene = scene.id;
          save();
          describe();
          return;
        } catch (error) {
          broken.add(scene.id);
          spotirust.log(`scène ${scene.id} indisponible :`, error?.message ?? String(error));
        }
      }
      index = (index + step + scenes.length) % scenes.length;
    }
    ui.toast('L’écran de veille n’a pas pu démarrer sur cet appareil.');
    close();
  }

  function go(step) {
    index = (index + step + scenes.length) % scenes.length;
    show(step);
    reveal();
  }

  function recolor(step) {
    if (!current) return;
    const scene = scenes[index];
    const at = PALETTES.indexOf(paletteOf(scene));
    prefs.colors[scene.id] = PALETTES[(at + step + PALETTES.length) % PALETTES.length].id;
    save();
    paint(current);
    describe();
    reveal();
  }

  // Trop lent : la scène est calculée plus petit. Si rien n'y gagne, c'est l'écran qui est bridé (économie d'énergie) : on rend la netteté.
  function measure(run, spent) {
    if (document.hidden || spent > 250) return;
    run.frames += 1;
    run.spent += spent;
    if (run.frames < SAMPLE_FRAMES) return;
    const average = run.spent / run.frames;
    run.frames = 0;
    run.spent = 0;
    const { id } = run.scene;
    if (settled.has(id)) return;
    const now = quality.get(id) ?? 1;
    if (run.before && average > run.before.average * 0.92) {
      quality.set(id, run.before.quality);
      settled.add(id);
    } else if (average > SLOW_FRAME_MS && now > LOWEST_QUALITY) {
      run.before = { average, quality: now };
      quality.set(id, Math.max(LOWEST_QUALITY, now * 0.8));
    } else {
      run.before = null;
      return;
    }
    fit(run);
  }

  function loop(now) {
    frame = requestAnimationFrame(loop);
    const spent = now - (last || now);
    last = now;
    const dt = Math.min(0.05, spent / 1000) * calm;
    if (current) {
      current.time += dt;
      current.view.frame(current.time, dt);
      measure(current, spent);
    }
    if (prefs.every && now - shownAt > prefs.every * 1000) {
      index = (index + 1) % scenes.length;
      show(1);
    }
  }

  function reveal() {
    clearTimeout(hideTimer);
    node.classList.remove('is-nue');
    hideTimer = setTimeout(() => node.classList.add('is-nue'), HIDE_MS);
  }

  function tellTime() {
    const now = new Date();
    clock.textContent = now.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
    clock.dateTime = now.toISOString();
  }

  function tellTrack(state) {
    const artists = (state.track?.artists ?? []).map((artist) => artist.name).join(', ');
    track.textContent = [state.track?.name, artists].filter(Boolean).join(' · ');
  }

  const acts = { go, recolor };
  // Les flèches restent dans la veille ; toute autre touche ramène à l'app, sans y déclencher son raccourci.
  function onKey(event) {
    if (SILENT.test(event.key)) return;
    if (event.metaKey || event.ctrlKey || event.altKey) {
      close();
      return;
    }
    event.stopImmediatePropagation();
    event.preventDefault();
    if (event.repeat) return;
    const [act, step] = ARROWS[event.key] ?? [];
    if (act) acts[act](step);
    else close();
  }

  // Compté une fois la première scène à l'écran : sa préparation peut prendre une bonne partie du délai.
  let openedAt = Infinity;
  const calmed = () => performance.now() - openedAt > CALM_MS;
  let rest = null;
  // Position sur l'écran et non dans la page : le passage en plein écran déplace la page sous un curseur immobile.
  function onMove(event) {
    if (event.pointerType === 'touch') return;
    const now = performance.now();
    const far = rest ? Math.hypot(event.screenX - rest.x, event.screenY - rest.y) : 0;
    if (rest && calmed() && far >= MOVE_PX) close();
    else if (!rest || !calmed() || now - rest.at > STILL_MS) rest = { x: event.screenX, y: event.screenY, at: now };
  }
  const onPress = (event) => {
    event.preventDefault();
    if (calmed()) close();
  };

  let pointer = null;
  function onTouch(event) { pointer = event.target.closest('button') ? null : [event.clientX, event.clientY]; }
  function onRelease(event) {
    if (!pointer) return;
    const across = event.clientX - pointer[0];
    const down = event.clientY - pointer[1];
    pointer = null;
    if (Math.abs(across) > SWIPE_PX && Math.abs(across) > Math.abs(down)) go(across < 0 ? 1 : -1);
    else reveal();
  }

  function onFullscreen() {
    // Le système peut quitter le plein écran sans prévenir la page autrement : on ferme avec lui.
    if (!document.fullscreenElement) close();
  }

  // `sudden` : le plugin est retiré, rien ne doit rester derrière lui.
  function close({ sudden = false } = {}) {
    if (closed) return;
    closed = true;
    cancelAnimationFrame(frame);
    clearTimeout(hideTimer);
    stops.forEach((end) => end());
    const clear = () => {
      node.remove();
      stop(leaving);
      stop(current);
      current = null;
    };
    node.classList.add('is-finie');
    if (sudden) clear();
    else setTimeout(clear, LEAVE_MS);
    onClose();
  }

  const hidden = [...document.body.children].filter((element) => !element.inert);
  const focused = document.activeElement;
  document.body.append(node);
  hidden.forEach((element) => { element.inert = true; });
  stops.push(() => {
    hidden.forEach((element) => { element.inert = false; });
    focused?.focus?.({ preventScroll: true });
  });
  node.classList.toggle('sans-infos', !prefs.infos);
  node.focus({ preventScroll: true });

  const listen = (type, listener) => {
    addEventListener(type, listener, { capture: true, passive: false });
    stops.push(() => removeEventListener(type, listener, { capture: true }));
  };
  listen('keydown', onKey);
  if (phone) {
    node.addEventListener('pointerdown', onTouch);
    node.addEventListener('pointerup', onRelease);
  } else {
    listen('pointermove', onMove);
    listen('pointerdown', onPress);
    listen('wheel', onPress);
  }
  const observer = new ResizeObserver(() => { if (current) fit(current); });
  observer.observe(stage);
  stops.push(() => observer.disconnect());
  const minute = setInterval(tellTime, 1000);
  stops.push(() => clearInterval(minute));
  tellTime();
  stops.push(player.onChange(tellTrack));
  tellTrack(player.state());

  if (!phone && window.ipc?.postMessage) stops.push(fillScreen());
  else node.requestFullscreen?.()
    .then(() => {
      if (closed) {
        document.exitFullscreen?.().catch(() => {});
        return;
      }
      document.addEventListener('fullscreenchange', onFullscreen);
      stops.push(() => {
        document.removeEventListener('fullscreenchange', onFullscreen);
        if (document.fullscreenElement) document.exitFullscreen().catch((error) => spotirust.log('plein écran :', error.message));
      });
    })
    // Refusé sans clic par le navigateur : la veille remplit alors la fenêtre de l'app.
    .catch(() => {});

  show(1);
  openedAt = performance.now();
  if (!closed) {
    reveal();
    frame = requestAnimationFrame(loop);
  }
  return { close };
}
