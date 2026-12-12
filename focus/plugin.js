const EYE = '<svg viewBox="0 0 24 24"><path d="M12 5c5 0 8.6 4.2 9.8 6.1a1.7 1.7 0 0 1 0 1.8C20.6 14.8 17 19 12 19s-8.6-4.2-9.8-6.1a1.7 1.7 0 0 1 0-1.8C3.4 9.2 7 5 12 5Zm0 2c-3.7 0-6.6 3-7.8 5c1.2 2 4.1 5 7.8 5s6.6-3 7.8-5c-1.2-2-4.1-5-7.8-5Zm0 2a3 3 0 1 1 0 6a3 3 0 0 1 0-6Z"/></svg>';

export function activate(spotirust) {
  const { storage, ui } = spotirust;
  let on = storage.get('on', false);
  let button = null;

  function paint() {
    document.documentElement.classList.toggle('focus-mode', on);
    button?.classList.toggle('is-focus', on);
  }

  function toggle() {
    on = !on;
    storage.set('on', on);
    paint();
    ui.toast(on ? 'Mode focus' : 'Mode focus coupé');
  }

  ui.style(`
    .focus-mode [data-slot="sidebar"], .focus-mode [data-slot="side-panel"], .focus-mode .side-handle { display: none !important; }
    .focus-mode .shell { grid-template-columns: 1fr !important; }
    .focus-mode [data-slot="main"] { grid-column: 1 / -1 !important; }
    .plugin-button.is-focus { color: var(--accent); }
  `);
  const remove = ui.addButton({ label: 'Mode focus (Alt+F)', svg: EYE, onClick: toggle });
  button = document.querySelector('.plugin-button[data-plugin="focus"]');
  const onKey = (event) => {
    if (event.altKey && event.code === 'KeyF' && !event.target.closest?.('input, textarea')) {
      event.preventDefault();
      toggle();
    }
  };
  document.addEventListener('keydown', onKey);
  paint();
  spotirust.onDispose(() => {
    document.removeEventListener('keydown', onKey);
    document.documentElement.classList.remove('focus-mode');
    remove();
  });
}
