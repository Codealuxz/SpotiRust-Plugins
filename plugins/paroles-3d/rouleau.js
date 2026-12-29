// Le rouleau : des mots, ou de courts groupes de mots, posés sur un cylindre et tirés vers leur place.
// Remplissage du mot chanté, petits mots réduits et ressort sans rebond : idées reprises de Dot-Play (github.com/ansh-logics/Dot-Play, MIT).
const POOL = 11;
const REACH = 4;
const STEP_ANGLE = 0.49;
const HORIZON = 1.48;
const FADE_DISTANCE = 3.4;
const NEXT_LINE_OPACITY = 0.4;
const FADE_RATE = 9;
const MAX_STEP_S = 0.05;
const IDLE_MS = 200;
const JUMP_MS = 1200;
// Un silence plus court garde le dernier mot en place ; ensuite le suivant vient attendre au centre.
const REST_MS = 600;
const SPRING_MIN = 11;
const SPRING_MAX = 22;
const SPRING_PER_CHANGE = 5;
const POP = 0.1;
const POP_TAU_S = 0.07;
const SMALL_WORD = 0.74;
const RADIUS_PER_FONT = 2.7;
const LETTER_WIDTH = 0.54;
const ROW_LETTERS = [9, 18];
const FILLERS = new Set('le la les l un une des du de d et ou où à au aux en on je tu il elle me te se ce ne y que qui ma ta sa mon ton son the a an and or but i to of in on at it is my me you we so oh be do up no if yeah ooh ah uh na'.split(' '));
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const isFiller = (text) => FILLERS.has(text.toLowerCase().replace(/[^\p{L}]/gu, ''));

// Coupe une ligne en rangées de longueurs proches, jamais au milieu d'un mot.
export function rowsOf(words, limit) {
  const total = words.reduce((sum, word) => sum + word.text.length + 1, -1);
  let left = Math.ceil(total / limit);
  let remaining = total;
  const rows = [[]];
  let length = 0;
  for (const word of words) {
    const size = word.text.length + 1;
    const target = remaining / left;
    if (length && (length + size - 1 > limit || (left > 1 && length + size / 2 > target))) {
      remaining -= length;
      left = Math.max(1, left - 1);
      length = 0;
      rows.push([]);
    }
    rows.at(-1).push(word);
    length += size;
  }
  return rows;
}

export class Rouleau {
  constructor(stage, { el, read, position, isPaused, symbolFor, onWord = null, settings, onEmpty }) {
    Object.assign(this, { stage, el, read, position, isPaused, symbolFor, onWord, settings, onEmpty });
    this.reduced = matchMedia('(prefers-reduced-motion: reduce)');
    this.cards = Array.from({ length: POOL }, () => {
      const fill = el('span', { class: 'p3d-jauge' });
      const text = el('span', { class: 'p3d-texte' });
      const symbol = el('span', { class: 'p3d-symbole' });
      const node = el('div', { class: 'p3d-mot' }, [el('span', { class: 'p3d-encre' }, [fill, text]), symbol]);
      node.hidden = true;
      const card = { node, fill, text, symbol, unit: null, at: 0, speed: 0, target: 0, alpha: 0, light: 1 };
      if (onWord) node.addEventListener('click', () => card.unit && onWord(card.unit.words[0]));
      stage.append(node);
      return card;
    });
    this.words = null;
    this.units = [];
    this.drift = 0;
    this.held = 0;
    this.omega = SPRING_MIN;
    this.centre = null;
    this.snap = true;
    this.resize();
    this.run = this.run.bind(this);
    this.run(performance.now());
  }

  stop() {
    this.stopped = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.idleId);
  }

  resize() {
    const { clientWidth: width, clientHeight: height } = this.stage;
    if (!width || !height) return;
    this.width = width;
    this.fontSize = clamp(Math.min(width * 0.13, height * 0.17), 44, 126);
    this.radius = Math.min(height * 0.4, this.fontSize * RADIUS_PER_FONT);
    this.refresh();
  }

  // Un réglage, une taille ou un titre a changé : tout est reposé sans mouvement.
  refresh() {
    this.cards.forEach((card) => { card.unit = null; });
    this.byWord = null;
    this.snap = true;
  }

  // Le rythme des mots est souvent inventé par l'app : dans ce cas, des groupes de mots se lisent mieux.
  cut(byWord) {
    if (byWord === this.byWord) return;
    this.byWord = byWord;
    const limit = clamp(Math.floor(this.width * 0.84 / (this.fontSize * LETTER_WIDTH)), ...ROW_LETTERS);
    const lines = new Map();
    for (const word of this.words) {
      if (!lines.has(word.line)) lines.set(word.line, []);
      lines.get(word.line).push(word);
    }
    const groups = byWord ? this.words.map((word) => [word]) : [...lines.values()].flatMap((line) => rowsOf(line, limit));
    this.units = groups.map((words, index) => ({ words, index, line: words[0].line }));
    this.unitOf = new Map(this.units.flatMap((unit) => unit.words.map((word) => [word, unit])));
    this.cards.forEach((card) => { card.unit = null; });
    this.centre = null;
    this.snap = true;
  }

  run(now) {
    if (this.stopped) return;
    const dt = Math.min(MAX_STEP_S, (now - (this.last ?? now)) / 1000);
    this.last = now;
    const moving = !document.hidden && this.step(now, dt);
    if (moving) this.frameId = requestAnimationFrame(this.run);
    else this.idleId = setTimeout(() => { this.last = undefined; this.run(performance.now()); }, IDLE_MS);
  }

  step(now, dt) {
    const state = this.read();
    if (state.words !== this.words) {
      this.words = state.words;
      this.line = undefined;
      this.refresh();
    }
    this.onEmpty(!state.words.length, state.loading);
    if (!state.words.length || !this.width) {
      this.cards.forEach((card) => { card.node.hidden = true; });
      return false;
    }
    const position = this.position();
    const jumped = this.lastPosition !== undefined && (position < this.lastPosition - 150 || position - this.lastPosition > JUMP_MS + (now - this.lastRead) * 3);
    if (jumped) this.snap = true;
    this.lastPosition = position;
    this.lastRead = now;

    // Le découpage ne change qu'entre deux lignes, jamais sous les yeux.
    const line = (state.current ?? this.words[state.next])?.line;
    const { split } = this.settings;
    if (this.byWord === null || (split === 'auto' && line !== this.line)) this.cut(split === 'auto' ? state.timed === true : split === 'mots');
    this.line = line;

    const paused = this.isPaused();
    if (!paused && !this.reduced.matches) this.drift += dt;
    this.place(state, now, jumped);
    if (this.sung && !paused) this.held += dt;
    const settling = this.paint(dt, state);
    return !paused || settling;
  }

  place({ current, next }, now, jumped) {
    const sung = current ? this.unitOf.get(current) : null;
    if (sung) this.restAt = null;
    else this.restAt ??= jumped || this.centre === null ? -Infinity : now;
    const waiting = this.unitOf.get(this.words[Math.min(next, this.words.length - 1)]);
    const centre = sung?.index ?? (now - this.restAt < REST_MS ? this.centre : waiting.index);
    if (centre !== this.centre) {
      // Un débit rapide tend le ressort : la rangée arrive avant que la suivante ne parte.
      this.omega = clamp(SPRING_PER_CHANGE * 1000 / Math.max(1, now - (this.changedAt ?? 0)), SPRING_MIN, SPRING_MAX);
      this.changedAt = now;
      this.centre = centre;
    }
    if (sung !== this.sung) this.held = 0;
    this.sung = sung;

    const visible = this.units.slice(Math.max(0, centre - REACH), centre + REACH + 1);
    const free = new Set(this.cards.filter((card) => !visible.includes(card.unit)));
    for (const unit of visible) {
      const offset = unit.index - centre;
      let card = this.cards.find((candidate) => candidate.unit === unit);
      if (!card) {
        card = free.values().next().value;
        free.delete(card);
        this.fillCard(card, unit);
        Object.assign(card, { at: offset + Math.sign(offset || 1), speed: 0, alpha: 0 });
      }
      if (this.snap) Object.assign(card, { at: offset, speed: 0 });
      card.target = offset;
      card.light = unit.line > this.units[centre].line ? NEXT_LINE_OPACITY : 1;
      const isSung = unit === sung;
      if (isSung !== card.isSung) {
        card.isSung = isSung;
        card.node.classList.toggle('is-chante', isSung);
      }
      card.node.classList.toggle('is-avenir', !isSung && unit.words[0].index >= next);
    }
    for (const card of free) {
      card.unit = null;
      card.node.hidden = true;
    }
    this.snap = false;
  }

  fillCard(card, unit) {
    const { node, text, symbol } = card;
    card.unit = unit;
    card.isSung = undefined;
    node.hidden = false;
    card.spans = unit.words.map((word) => this.el('span', { class: 'p3d-partie', text: word.text }));
    text.replaceChildren(...card.spans.flatMap((span, index) => (index ? [' ', span] : [span])));
    const drawing = this.settings.symbols ? unit.words.map((word) => this.symbolFor(word.text)).find(Boolean) : null;
    symbol.replaceChildren(...(drawing ? [drawing] : []));
    const wanted = this.fontSize * (this.byWord && isFiller(unit.words[0].text) ? SMALL_WORD : 1);
    // Une rangée trop large rétrécit au lieu de sortir de l'écran.
    node.style.fontSize = `${wanted}px`;
    const wide = node.offsetWidth;
    const room = this.width * 0.84;
    if (wide > room) node.style.fontSize = `${Math.max(12, wanted * room / wide)}px`;
    const inkWidth = card.fill.parentNode.offsetWidth;
    card.stops = card.spans.map((span) => [span.offsetLeft / inkWidth, (span.offsetLeft + span.offsetWidth) / inkWidth]);
  }

  // Ressort critique, en solution exacte : stable à toute cadence d'affichage, sans dépassement.
  spring(card, dt) {
    const gap = card.at - card.target;
    const slope = card.speed + this.omega * gap;
    const decay = Math.exp(-this.omega * dt);
    card.at = card.target + (gap + slope * dt) * decay;
    card.speed = (card.speed - this.omega * slope * dt) * decay;
  }

  paint(dt, { current, progress }) {
    const { mode, relief } = this.settings;
    const still = this.reduced.matches;
    const { drift } = this;
    const sway = still ? 0 : Math.sin(drift * 0.72) * 4 * relief;
    const roll = still ? 0 : Math.sin(drift * 0.5) * 1.6 * relief;
    // Plus de relief courbe le rouleau sans écarter les rangées, qui sortiraient de l'écran.
    const roller = this.radius * Math.sin(STEP_ANGLE) / Math.sin(STEP_ANGLE * relief);
    let settling = false;
    for (const card of this.cards) {
      if (!card.unit) continue;
      if (still) card.at = card.target;
      else this.spring(card, dt);
      card.alpha = still ? card.light : card.alpha + (card.light - card.alpha) * (1 - Math.exp(-FADE_RATE * dt));
      if (Math.abs(card.target - card.at) > 0.002 || Math.abs(card.light - card.alpha) > 0.01) settling = true;
      if (card.isSung) this.paintProgress(card, current, progress);

      const d = card.at;
      const distance = Math.abs(d);
      const raw = d * STEP_ANGLE * relief;
      const { style } = card.node;
      const opacity = card.alpha * Math.max(0, 1 - (distance / FADE_DISTANCE) ** 1.45) * clamp((HORIZON - Math.abs(raw)) / 0.35, 0, 1);
      style.opacity = opacity.toFixed(3);
      style.visibility = opacity > 0.004 ? 'visible' : 'hidden';
      if (opacity <= 0.004) continue;
      const angle = clamp(raw, -HORIZON, HORIZON);
      const pop = card.isSung && !still ? POP * Math.exp(-this.held / POP_TAU_S) : 0;
      const x = mode === 'incline' ? d * 15 : Math.sin(angle) * sway * 0.45;
      const y = Math.sin(angle) * roller;
      const z = (Math.cos(angle) - 1) * roller * 1.35 * relief;
      const scale = Math.max(0.24, 1 - distance * 0.105) * (1 + pop);
      const tilt = mode === 'doux' ? -d * 7 : -angle * 180 / Math.PI;
      const yaw = mode === 'incline' ? -27 + sway : sway;
      style.transform = `translate(-50%, -50%) translate3d(${x}px, ${y}px, ${z}px) rotateZ(${roll}deg) rotateY(${yaw}deg) rotateX(${tilt}deg) scale(${scale})`;
      style.zIndex = String(100 - Math.round(distance * 10));
    }
    return settling;
  }

  paintProgress(card, current, progress) {
    const at = card.unit.words.indexOf(current);
    const [from, to] = card.stops[at];
    const isFirst = at === 0;
    const isLast = at === card.stops.length - 1;
    const start = isFirst ? 0 : from;
    card.fill.style.transform = `scaleX(${start + ((isLast ? 1 : to) - start) * progress})`;
    card.spans.forEach((span, index) => span.classList.toggle('is-a-venir', index > at));
  }
}
