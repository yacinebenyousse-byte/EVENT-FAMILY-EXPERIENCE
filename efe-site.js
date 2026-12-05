const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const assetPattern = /^\/assets\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_.-]{1,120}$/;
const datePattern = /^\d{4}-\d{2}-\d{2}$/;
const publicStages = new Set(['upcoming', 'ongoing', 'past']);

export function selectPublicEventCards(events, mode = 'all') {
  if (!Array.isArray(events)) return [];
  return events.filter(event =>
    event && typeof event === 'object'
    && typeof event.slug === 'string'
    && event.slug.length <= 80
    && slugPattern.test(event.slug)
    && publicStages.has(event.stage)
    && typeof event.name === 'string'
    && event.name.trim().length > 0
    && datePattern.test(event.startDate || '')
    && datePattern.test(event.endDate || '')
  ).filter(event =>
    mode === 'future' ? event.stage !== 'past' :
    mode === 'past' ? event.stage === 'past' : true
  ).map(event => ({
    name: event.name.trim().slice(0, 120),
    slug: event.slug,
    href: `/evenements/${event.slug}`,
    stage: event.stage,
    startDate: event.startDate,
    endDate: event.endDate,
    summary: typeof event.summary === 'string' ? event.summary.trim().slice(0, 260) : '',
    venueLabel: typeof event.venueLabel === 'string' ? event.venueLabel.trim().slice(0, 180) : 'Lieu à confirmer',
    posterPath: typeof event.posterPath === 'string'
      && assetPattern.test(event.posterPath)
      && !event.posterPath.split('/').includes('..')
      ? event.posterPath : null,
  }));
}

const stageLabels = { upcoming: 'À venir', ongoing: 'En cours', past: 'Événement passé' };
const formatDate = value => new Intl.DateTimeFormat('fr-FR', {
  day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Paris',
}).format(new Date(`${value}T12:00:00Z`));

function element(tag, className = '', value = '') {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (value) node.textContent = value;
  return node;
}

function eventCard(event) {
  const article = element('article', 'event-tile');
  const poster = element('div', 'event-tile-poster');
  if (event.posterPath) {
    const image = element('img');
    image.src = event.posterPath;
    image.alt = '';
    image.loading = 'lazy';
    poster.append(image);
  } else {
    const knownVisuals = new Set(['the-red-carpet-experience', 'midnight-masquerade', 'eclat-d-ete', 'les-jardins-secrets', 'silver-gala']);
    if (knownVisuals.has(event.slug)) poster.classList.add('event-poster-' + event.slug);
    poster.append(element('span', 'event-poster-kicker', 'PHOTOGRAPHIE D’AMBIANCE · CONCEPT'));
    poster.append(element('strong', 'event-poster-name', event.name));
    poster.append(element('span', 'event-poster-ornament', '✦'));
  }

  const content = element('div', 'event-tile-content');
  content.append(element('span', 'event-stage', stageLabels[event.stage]));
  content.append(element('h3', '', event.name));
  const when = event.startDate === event.endDate ? formatDate(event.startDate)
    : `${formatDate(event.startDate)} — ${formatDate(event.endDate)}`;
  content.append(element('p', 'event-tile-date', when));
  content.append(element('p', 'event-tile-venue', event.venueLabel));
  if (event.summary) content.append(element('p', '', event.summary));
  const action = element('a', 'event-tile-action', 'Découvrir l’expérience ↗');
  action.href = event.href;
  action.setAttribute('aria-label', `Découvrir ${event.name}`);
  content.append(action);
  article.append(poster, content);
  return article;
}

function renderEvents(root, events, { limit = Infinity, emptyText = '' } = {}) {
  if (!root) return;
  root.replaceChildren();
  const shown = events.slice(0, limit);
  if (!shown.length) {
    root.append(element('p', 'catalog-status', emptyText || 'Aucun événement publié pour le moment.'));
    return;
  }
  root.append(...shown.map(eventCard));
}

async function startEfeSite() {
  const page = document.body?.dataset.efePage;
  if (!['home', 'catalog'].includes(page)) return;
  const year = document.querySelector('#efeYear');
  if (year) year.textContent = String(new Date().getFullYear());
  const homeRoot = document.querySelector('#efeHomeEvents');
  const upcomingRoot = document.querySelector('#efeUpcomingEvents');
  const pastRoot = document.querySelector('#efePastEvents');
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    let response;
    try {
      response = await fetch('/api/events', { cache: 'no-store', signal: controller.signal, credentials: 'same-origin' });
    } finally { clearTimeout(timeout); }
    if (response.headers.get('x-efe-demo') === 'true') {
      document.body.classList.add('efe-demo-mode');
      const banner = element('div', 'demo-banner', 'CALENDRIER DÉMONSTRATIF 2027 — CONCEPTS FICTIFS HORS RED CARPET — AUCUNE VENTE');
      document.body.insertBefore(banner, document.body.firstChild);
    }
    if (!response.ok) throw new Error('Public event catalog unavailable');
    const cards = selectPublicEventCards(await response.json());
    const future = cards.filter(item => item.stage !== 'past');
    const past = cards.filter(item => item.stage === 'past');
    renderEvents(homeRoot, future, { limit: 6, emptyText: 'Notre programme d’expériences sera annoncé ici après publication officielle.' });
    renderEvents(upcomingRoot, future, { emptyText: 'Aucun événement à venir n’est publié pour le moment.' });
    renderEvents(pastRoot, past, { emptyText: 'Les archives des événements publiés apparaîtront ici.' });
  } catch {
    const unavailable = 'Le catalogue des événements n’est pas encore accessible. Revenez prochainement.';
    renderEvents(homeRoot, [], { emptyText: unavailable });
    renderEvents(upcomingRoot, [], { emptyText: unavailable });
    renderEvents(pastRoot, [], { emptyText: unavailable });
  }
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', startEfeSite);
  else startEfeSite();
}
