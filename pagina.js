'use strict';

const number = new Intl.NumberFormat('es-EC');
const percent = new Intl.NumberFormat('es-EC', { minimumFractionDigits: 1, maximumFractionDigits: 1, style: 'percent' });
const cantons = window.electionResults || [];
const navigation = document.getElementById('cantones');
const content = document.getElementById('content');
const status = document.getElementById('status');
const drawer = document.getElementById('resultados');
const mapPanel = municipalMapPanel(showCantonResults);

function node(tag, text = '', className = '') {
  const element = document.createElement(tag);
  if (text) element.textContent = text;
  if (className) element.className = className;
  return element;
}

function ranked(area, lists) {
  const total = Object.values(area.votos).reduce((a, b) => a + b, 0);
  const rows = Object.entries(area.votos).map(([code, votes]) => ({
    ...lists[code], votes, fraction: total ? votes / total : 0,
  })).sort((a, b) => b.votes - a.votes || a.nombre.localeCompare(b.nombre, 'es'));
  return { total, rows };
}

function dot(color) {
  const element = node('span', '', 'dot');
  element.style.setProperty('--tint', color);
  element.setAttribute('aria-hidden', 'true');
  return element;
}

function countText(area, total) {
  const [done, expected] = area.actas;
  return `${number.format(total)} votos válidos · ${number.format(done)} de ${number.format(expected)} actas procesadas`;
}

function results(area, lists, estimated = false) {
  const { rows } = ranked(area, lists);
  const list = node('ol', '', 'ranking');
  list.setAttribute('aria-label', `Candidaturas de ${area.nombre}`);
  for (const row of rows) {
    const li = node('li');
    const candidate = node('div', '', 'candidate');
    candidate.append(dot(row.color), node('strong', row.nombre), node('span', `Lista ${row.lista}`, 'list-code'));
    const score = node('div', percent.format(row.fraction), 'vote-share');
    const count=estimated && row.votes>0 && row.votes<.001 ? '< 0,001' : number.format(row.votes);
    score.append(node('span', `${count} votos`, 'vote-count'));
    const track = node('span', '', 'share-track');
    track.setAttribute('aria-hidden', 'true');
    const fill = node('span');
    fill.style.setProperty('--share', `${100 * row.fraction}%`);
    fill.style.setProperty('--tint', row.color);
    track.append(fill);
    li.append(candidate, score, track);
    list.append(li);
  }
  return list;
}

function description(area, lists, label, metadata, type) {
  const { total, rows } = ranked(area, lists);
  const summary = node('summary', '', `${type}-summary`);
  const identity = node('span');
  identity.append(node('strong', label), node('span', metadata, `${type}-meta`));
  const lead = node('span', '', 'leader');
  if (total) {
    lead.append(dot(rows[0].color),
      document.createTextNode(`${rows[0].nombre} · ${percent.format(rows[0].fraction)}`));
  } else {
    lead.textContent = 'Sin votos válidos';
  }
  summary.append(identity, lead);
  return summary;
}

function mapAction(item, body, focus, scope, area) {
  const button = node('button', 'Ver en mapa', 'scope-map-button');
  button.type = 'button';
  button.addEventListener('click', () => focus(scope, area, true));
  item.addEventListener('toggle', () => {
    if (item.open) focus(scope, area);
  });
  body.append(button);
}

function zonePanel(zone, lists, center, focus) {
  const item = node('details');
  const label = zone.numero ? `${zone.numero} · ${zone.nombre}` : zone.nombre;
  const context = [center && zone.parroquia !== zone.nombre ? zone.parroquia : '', zone.circunscripcion]
    .filter(Boolean).join(' · ');
  item.append(description(zone, lists, label, context, 'zone'));
  const body = node('div', '', 'zone-body');
  mapAction(item, body, focus, 'zone', zone);
  body.append(node('p', countText(zone, ranked(zone, lists).total), 'counts'), results(zone, lists));
  item.append(body);
  return item;
}

function parishPanel(parish, lists, focus) {
  const item = node('details');
  const ordinary = parish.zonas.filter(zone => !zone.especial);
  const special = parish.zonas.filter(zone => zone.especial);
  const zoneCount = ordinary.filter(zone => zone.numero).length;
  const scope = parish.agrupadas ? `${parish.agrupadas} parroquias agrupadas`
    : zoneCount ? `${zoneCount} ${zoneCount === 1 ? 'zona' : 'zonas'}` : 'Sin subdivisión electoral';
  const voteText = `${number.format(ranked(parish, lists).total)} votos válidos`;
  item.append(description(parish, lists, parish.nombre, `${scope} · ${voteText}`, 'parish'));
  const body = node('div', '', 'parish-body');
  mapAction(item, body, focus, 'parish', parish);
  body.append(node('p', countText(parish, ranked(parish, lists).total), 'hint'), results(parish, lists));
  const noSubdivision = ordinary.length === 1 && !ordinary[0].numero && !parish.agrupadas;
  if (ordinary.length && !noSubdivision) {
    body.append(node('h3', 'Zonas electorales', 'zones-heading'));
    for (const zone of ordinary) body.append(zonePanel(zone, lists, Boolean(parish.agrupadas), focus));
  }
  if (special.length) {
    body.append(node('p', 'Unidades especiales del CNE', 'special-heading'));
    for (const zone of special) body.append(zonePanel(zone, lists, Boolean(parish.agrupadas), focus));
  }
  item.append(body);
  return item;
}

function selectCanton() {
  const id = window.location.hash.slice(1).split('/')[0];
  const canton = cantons.find(item => item.id === id) || cantons[0];
  if (!canton) {
    status.textContent = 'No se pudieron cargar los resultados electorales.';
    return;
  }
  renderCantonResults(canton);
  status.hidden = true;
  mapPanel.setCanton(canton, id === canton.id);
  return canton;
}

function renderCantonResults(canton) {
  for (const link of navigation.querySelectorAll('a')) {
    if (link.hash === `#${canton.id}`) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  const layout = node('div', '', 'result-layout');
  const summary = node('section', '', 'overview');
  summary.append(node('p', 'Resultado cantonal', 'scope'), node('h2', canton.nombre),
    node('p', countText(canton, ranked(canton, canton.listas).total), 'counts'),
    node('p', `Corte del ${canton.corte}`, 'cut'), results(canton, canton.listas));
  const parishes = node('section', '', 'parish-list');
  parishes.append(node('h2', 'Parroquias electorales'),
    node('p', 'Abre una parroquia para ver sus candidaturas y zonas.', 'hint'));
  for (const parish of canton.parroquias) {
    parishes.append(parishPanel(parish, canton.listas, mapPanel.focus));
  }
  layout.append(summary, parishes);
  content.replaceChildren(layout);
  drawer.hidden = false;
}

function showCantonResults(canton) {
  mapPanel.setCanton(canton);
  renderCantonResults(canton);
  drawer.open = true;
  const heading = content.querySelector('h2');
  heading.tabIndex = -1;
  heading.focus({ preventScroll: true });
  drawer.scrollIntoView({ block: 'start' });
}

for (const canton of cantons) {
  const link = node('a', canton.nombre);
  link.href = `#${canton.id}`;
  link.addEventListener('click', () => {
    if (window.location.hash === link.hash) selectCanton();
  });
  navigation.append(link);
}
window.addEventListener('hashchange', event => {
  const hash = new URL(event.newURL).hash;
  if (hash === '#mapa' || hash === '#resultados') return;
  selectCanton();
});
const initialCanton = selectCanton();
if (initialCanton) {
  document.getElementById('mapa').append(mapPanel.panel);
  mapPanel.mount();
}
