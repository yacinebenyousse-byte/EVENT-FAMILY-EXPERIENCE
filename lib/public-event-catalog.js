// Pure, presentation-only serializer for public EVENT FAMILY EXPERIENCE event cards.
// Does not query the database, enable sales, or reveal admin/private booking data.
const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const assetPattern = /^\/assets\/(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_.-]{1,120}$/;
const parisCalendar = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit',
});

export function getParisCalendarDay(now = new Date()) {
  const date = now instanceof Date ? now : new Date(now);
  if (!Number.isFinite(date.getTime())) throw new TypeError('Invalid date');
  const parts = Object.fromEntries(parisCalendar.formatToParts(date).map(({ type, value }) => [type, value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

function safeAssetPath(value) {
  return typeof value === 'string' && assetPattern.test(value)
    && !value.split('/').some(part => part === '.' || part === '..') ? value : null;
}

export function buildPublicEventCatalog(events, { now = new Date() } = {}) {
  if (!Array.isArray(events)) throw new TypeError('Events must be an array');
  const today = getParisCalendarDay(now);
  return events.filter(event => event && event.status === 'published'
      && typeof event.slug === 'string' && slugPattern.test(event.slug)
      && event.slug.length <= 80)
    .map(event => {
      const startDate = typeof event.start_date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(event.start_date) ? event.start_date : null;
      const endDate = typeof event.end_date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(event.end_date) ? event.end_date : null;
      if (!startDate || !endDate || startDate > endDate) return null;
      const stage = today < startDate ? 'upcoming' : today > endDate ? 'past' : 'ongoing';
      const region = typeof event.venue_region === 'string' ? event.venue_region.trim().slice(0, 120) : '';
      return {
        slug: event.slug,
        href: `/evenements/${event.slug}`,
        name: String(event.name || '').trim().slice(0, 120),
        summary: String(event.description || '').trim().slice(0, 260),
        startDate,
        endDate,
        stage,
        venueLabel: event.venue_confirmed === true || event.venue_confirmed === 1
          ? (typeof event.venue_name === 'string' && event.venue_name.trim() ? event.venue_name.trim().slice(0, 160) : (region || 'Lieu à préciser'))
          : (region ? `${region} · lieu exact à confirmer` : 'Lieu à confirmer'),
        posterPath: safeAssetPath(event.poster_path),
      };
    }).filter(Boolean)
    .sort((a, b) => a.startDate.localeCompare(b.startDate) || a.slug.localeCompare(b.slug));
}
