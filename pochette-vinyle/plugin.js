export function activate(spotirust) {
  const paint = (state) => document.documentElement.classList.toggle('vinyle-joue', Boolean(state.track) && !state.paused);
  document.documentElement.classList.add('vinyle');
  spotirust.player.onChange(paint);
  paint(spotirust.player.state());
  spotirust.onDispose(() => document.documentElement.classList.remove('vinyle', 'vinyle-joue'));
}
