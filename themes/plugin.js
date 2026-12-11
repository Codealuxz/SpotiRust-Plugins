// Un thème remplace les variables de couleur de SpotiRust. En !important, il passe devant l'accent tiré des pochettes.
const THEMES = {
  encre: { name: 'Encre', bg: '#0a0b0d', panel: '#131519', raised: '#1b1e23', line: '#262a30', text: '#f2f3f5', muted: '#8a9099', faint: '#585e66', accent: '#7cc4ff' },
  papier: { name: 'Papier', bg: '#f3efe6', panel: '#fbf8f2', raised: '#ece6da', line: '#ddd5c6', text: '#1d1b17', muted: '#6b655b', faint: '#9a9387', accent: '#c2410c', ink: '#fbf8f2' },
  terminal: { name: 'Terminal', bg: '#050805', panel: '#0b110b', raised: '#121a12', line: '#1c2a1c', text: '#b8f5b0', muted: '#5f9a59', faint: '#3d6239', accent: '#39ff14', font: 'ui-monospace, "SF Mono", Menlo, monospace' },
  ocean: { name: 'Océan', bg: '#071018', panel: '#0d1a26', raised: '#132433', line: '#1c3245', text: '#e3f1fb', muted: '#7d9bb3', faint: '#4d6a80', accent: '#2dd4bf' },
  braise: { name: 'Braise', bg: '#120a08', panel: '#1c110d', raised: '#261814', line: '#35221b', text: '#f8ebe4', muted: '#ab8d80', faint: '#735a50', accent: '#ff6b35' },
  foret: { name: 'Forêt', bg: '#0b0f0b', panel: '#131a13', raised: '#1b241b', line: '#263226', text: '#e8f0e4', muted: '#8ea38a', faint: '#5c6e59', accent: '#a3e635' },
};

function css(theme) {
  const variables = ['bg', 'panel', 'raised', 'line', 'text', 'muted', 'faint', 'accent'].map((key) => `--${key}: ${theme[key]} !important;`).join(' ');
  const ink = theme.ink ? `--accent-ink: ${theme.ink} !important;` : '';
  const font = theme.font ? `--body: ${theme.font} !important; font-family: ${theme.font} !important;` : '';
  return `:root { ${variables} ${ink} ${font} color-scheme: ${theme === THEMES.papier ? 'light' : 'dark'}; }`;
}

export function activate(spotirust) {
  const { storage, ui } = spotirust;
  let removeStyle = null;
  let current = storage.get('theme', 'encre');

  function apply(id) {
    current = THEMES[id] ? id : 'encre';
    storage.set('theme', current);
    removeStyle?.();
    removeStyle = ui.style(css(THEMES[current]));
  }

  apply(current);

  ui.addSettingsPage({
    title: 'Thèmes',
    intro: 'Une ambiance complète pour toute l’interface. Coupe le plugin pour revenir aux couleurs de SpotiRust.',
    render(page) {
      const cards = Object.entries(THEMES).map(([id, theme]) => {
        const swatch = ui.el('span', { class: 'theme-swatch' }, ['bg', 'raised', 'text', 'accent'].map((key) => {
          const dot = ui.el('i');
          dot.style.background = theme[key];
          return dot;
        }));
        const card = ui.el('button', { class: 'theme-card', attrs: { type: 'button', 'aria-pressed': String(id === current) }, on: { click: () => {
          apply(id);
          for (const other of page.querySelectorAll('.theme-card')) other.setAttribute('aria-pressed', String(other === card));
        } } }, [swatch, ui.el('span', { text: theme.name })]);
        card.style.background = theme.panel;
        card.style.color = theme.text;
        return card;
      });
      page.append(ui.el('div', { class: 'theme-grid' }, cards));
    },
  });

  ui.style(`
    .theme-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(170px, 1fr)); gap: 12px; }
    .theme-card { display: grid; gap: 14px; padding: 18px; border-radius: 20px; text-align: left; font-weight: 700; box-shadow: inset 0 0 0 1px rgba(127,127,127,.25); transition: transform 220ms var(--spring), box-shadow 200ms var(--ease); }
    .theme-card:hover { transform: translateY(-2px); }
    .theme-card:active { transform: scale(0.97); }
    .theme-card[aria-pressed="true"] { box-shadow: inset 0 0 0 2px var(--accent); }
    .theme-swatch { display: flex; gap: 6px; }
    .theme-swatch i { width: 22px; height: 22px; border-radius: 50%; box-shadow: inset 0 0 0 1px rgba(127,127,127,.35); }
  `);
  spotirust.onDispose(() => removeStyle?.());
}
