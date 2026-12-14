/** Hash-Routing, das funktioniert auf GitHub Pages ohne Server-Regeln. */
export type View = 'library' | 'new' | 'doc' | 'play' | 'settings';

const parse = (): { view: View; id: string } => {
  const [view, id] = location.hash.replace(/^#\/?/, '').split('/');
  const known: View[] = ['library', 'new', 'doc', 'play', 'settings'];
  return { view: known.includes(view as View) ? (view as View) : 'library', id: id ?? '' };
};

export const route = $state(parse());

addEventListener('hashchange', () => {
  Object.assign(route, parse());
  scrollTo(0, 0);
});

export const href = (view: View, id?: string) => `#/${view}${id ? `/${id}` : ''}`;
export const go = (view: View, id?: string) => {
  location.hash = href(view, id);
};
