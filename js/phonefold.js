// Phones (≤ 700 px, map-dashboard-ui folding-box pattern): the settings box of the Explorer and
// Mechanisms tabs folds so the result (summary, plot) comes first. Folded, it still shows the
// site and the time of interest; the button opens the rest. The choice is kept in this browser.
// On wider screens the button is hidden by CSS and the box is always open.

const KEY = 'tides.phonefold';

function load() {
  try {
    return JSON.parse(localStorage.getItem(KEY) || '{}') || {};
  } catch {
    return {};
  }
}

function save(state) {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    /* private mode */
  }
}

export function wirePhoneFolds() {
  const state = load();
  for (const page of ['explorer', 'mech']) {
    const box = document.querySelector(`#page-${page} .controls`);
    if (!box || box.querySelector('.phone-fold')) continue;
    box.querySelector('.control-row')?.classList.add('phone-keep');
    box.querySelector('.moments-grid')?.classList.add('phone-keep');
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'phone-fold';
    const set = (folded) => {
      box.classList.toggle('folded', folded);
      btn.textContent = folded ? 'More settings ▸' : 'Fewer settings ▾';
      btn.setAttribute('aria-expanded', String(!folded));
    };
    set(state[page] !== false);
    btn.addEventListener('click', () => {
      const folded = !box.classList.contains('folded');
      set(folded);
      state[page] = folded;
      save(state);
    });
    box.append(btn);
  }
}
