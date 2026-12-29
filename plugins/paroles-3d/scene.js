// Plein écran du téléphone : la scène se pose par-dessus « Lecture en cours », à la verticale comme en paysage.
const HIDE_MS = 3500;
const OPENED = 'spotirust-scene';
const AUTO = 'spotirust-scene-auto';

// Le bureau a une barre de titre, pas le téléphone.
export const onPhone = (ui) => !ui.slots.includes('titlebar');

function autoSwitch({ ui }, title, isOn, setOn) {
  const knob = ui.el('span', { class: 'switch', attrs: { 'aria-hidden': 'true' } });
  const node = ui.el('button', { class: 'setting setting-toggle', attrs: { type: 'button', role: 'switch' }, on: { click: () => setOn(!isOn()) } }, [
    ui.el('span', { class: 'setting-text' }, [
      ui.el('span', { class: 'setting-label', text: 'Ouvrir en mode paysage' }),
      ui.el('span', { class: 'setting-detail', text: `${title} s’affiche dès que tu couches le téléphone pendant la lecture.` }),
    ]), knob]);
  const show = () => {
    knob.classList.toggle('is-on', isOn());
    node.setAttribute('aria-checked', String(isOn()));
  };
  show();
  return { node, show };
}

/** `mount(stage)` dessine dans la scène et rend de quoi l'arrêter ; `tools()` fournit les réglages affichés avec les commandes. */
export function createScene(spotirust, { title, svg, mount, tools = () => null }) {
  const { player, storage, ui } = spotirust;
  const lecteur = document.querySelector('.np');
  if (!lecteur) throw new Error('écran de lecture introuvable');
  const id = spotirust.id;
  const switches = new Set();
  let scene = null;
  let staged = false;

  const isAuto = () => Boolean(storage.get('paysage', false));
  function setAuto(on) {
    storage.set('paysage', on);
    switches.forEach((control) => control.show());
    // Une seule scène peut s'ouvrir toute seule.
    if (on) document.dispatchEvent(new CustomEvent(AUTO, { detail: id }));
  }

  function close() {
    if (!scene) return;
    const { node, stop, sheet, timer, stopState } = scene;
    scene = null;
    clearTimeout(timer.id);
    stopState();
    stop?.();
    if (sheet) sheet.inert = false;
    node.remove();
  }

  function open() {
    if (scene) return;
    document.dispatchEvent(new CustomEvent(OPENED, { detail: id }));
    const button = (name, label, onClick, className = '') => ui.el('button', { class: `scene-bouton ${className}`, attrs: { type: 'button', 'aria-label': label }, on: { click: onClick } }, [ui.icon(name, name === 'play' ? 30 : 26)]);
    const stage = ui.el('div', { class: 'scene-image' });
    const name = ui.el('span', { class: 'scene-titre' });
    const play = button('play', 'Lecture', () => player.toggle(), 'scene-lecture');
    const node = ui.el('section', { class: 'scene', attrs: { 'aria-label': title, 'data-plugin': id } }, [
      stage,
      ui.el('div', { class: 'scene-haut' }, [name, button('close', `Fermer ${title}`, close)]),
      ui.el('div', { class: 'scene-bas' }, [
        ui.el('div', { class: 'scene-commandes' }, [button('prev', 'Titre précédent', () => player.previous()), play, button('next', 'Titre suivant', () => player.next())]),
        tools(),
      ]),
    ]);

    const timer = { id: 0 };
    const showControls = (on) => {
      clearTimeout(timer.id);
      node.classList.toggle('is-nue', !on);
      if (on) timer.id = setTimeout(() => showControls(false), HIDE_MS);
    };
    node.addEventListener('click', (event) => {
      showControls(Boolean(event.target.closest('button')) || node.classList.contains('is-nue'));
    });

    let shownPaused = null;
    const sync = (state) => {
      name.textContent = [state.track?.name, (state.track?.artists ?? []).map((artist) => artist.name).join(', ')].filter(Boolean).join(' · ');
      if (state.paused === shownPaused) return;
      shownPaused = state.paused;
      play.replaceChildren(ui.icon(state.paused ? 'play' : 'pause', 30));
      play.setAttribute('aria-label', state.paused ? 'Lecture' : 'Pause');
    };
    sync(player.state());

    const sheet = lecteur.querySelector('.np-sheet');
    if (sheet) sheet.inert = true;
    lecteur.append(node);
    scene = { node, sheet, timer, staged: lecteur.classList.contains('np-stage'), stopState: player.onChange(sync), stop: null };
    scene.stop = mount(stage);
    showControls(true);
  }

  // Bouton du lecteur à la verticale ; couché, l'app cache cette rangée quand il y a des paroles.
  ui.addButton({ label: title, svg, onClick: open });

  let choices = lecteur.querySelector(':scope > .scene-choix');
  if (!choices) {
    choices = ui.el('div', { class: 'scene-choix' });
    lecteur.append(choices);
  }
  const holder = ui.el('div');
  const glyph = new DOMParser().parseFromString(svg.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" fill="currentColor"'), 'image/svg+xml').documentElement;
  const landscape = ui.el('button', { class: 'scene-bouton', attrs: { type: 'button', 'aria-label': title }, on: { click: open } }, [document.importNode(glyph, true)]);
  holder.append(landscape);
  choices.append(holder);

  // Les classes du lecteur disent s'il est ouvert et couché.
  function follow() {
    const isOpen = lecteur.classList.contains('is-open');
    const now = isOpen && lecteur.classList.contains('np-stage');
    if (scene && (!isOpen || (scene.staged && !now))) close();
    if (now && !staged && isAuto() && player.state().track) open();
    staged = now;
  }
  const observer = new MutationObserver(follow);
  observer.observe(lecteur, { attributes: true, attributeFilter: ['class'] });
  follow();

  const onOther = ({ detail }) => { if (detail !== id) close(); };
  const onAuto = ({ detail }) => { if (detail !== id && isAuto()) setAuto(false); };
  document.addEventListener(OPENED, onOther);
  document.addEventListener(AUTO, onAuto);

  spotirust.onDispose(() => {
    observer.disconnect();
    document.removeEventListener(OPENED, onOther);
    document.removeEventListener(AUTO, onAuto);
    close();
    holder.remove();
    if (!choices.childElementCount) choices.remove();
  });

  ui.addSettingsPage({
    title,
    replacesControls: true,
    render(page) {
      const control = autoSwitch(spotirust, title, isAuto, setAuto);
      switches.add(control);
      page.append(control.node, ui.el('p', { class: 'settings-hint', text: `Sinon, le bouton ${title} t’attend dans « Lecture en cours », à la verticale comme en paysage.` }));
      return () => switches.delete(control);
    },
  });
}
