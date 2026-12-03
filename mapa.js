'use strict';

let activeMap;
let mapMode='pixels';
let metropolitanFraming=true;
const layerNames = [
  ['basemap', 'OpenStreetMap en negativo'],
  ['parishes', 'Límites de parroquias'],
  ['zones', 'Límites de zonas'],
  ['labels', 'Nombres'],
  ['metro', 'Área metropolitana'],
  ['coast', 'Costa'],
];
const layerVisibility = new Map(layerNames.map(([key]) => [key,true]));

function municipalMapPanel(showCantonResults) {
  let canton;
  let initialScope = 'metro';
  const panel = node('section', '', 'map-section');
  const heading = node('h2', 'Mapa electoral');
  heading.tabIndex = -1;
  heading.className = 'visually-hidden';
  const controls = node('div', '', 'map-controls');
  controls.setAttribute('aria-label', 'Encuadre del mapa');
  const buttonCanton = node('button', 'Cantón');
  const buttonMetro = node('button', 'Ver los cinco cantones');
  for (const button of [buttonCanton, buttonMetro]) button.type = 'button';
  controls.append(buttonMetro, buttonCanton);
  const viewOptions=node('div','','map-view-options');
  const modeLabel=node('label','Mostrar');
  const mode=node('select');
  for (const [key,name] of [['pixels','Píxeles estimados'],['zones','Zonas electorales'],['none','Sin color']]) {
    const option=node('option',name);
    option.value=key;
    mode.append(option);
  }
  mode.value=mapMode;
  modeLabel.append(mode);
  const frameLabel=node('label','','frame-checkbox');
  const trim=node('input');
  trim.type='checkbox';
  trim.checked=metropolitanFraming;
  frameLabel.append(trim,document.createTextNode('Encuadrar dentro del área metropolitana'));
  viewOptions.append(modeLabel,frameLabel);
  const options = node('details', '', 'map-options');
  options.append(node('summary', 'Capas'));
  const checkboxes = node('div', '', 'map-options-list');
  options.append(checkboxes);
  const canvas = node('div', '', 'municipal-map');
  canvas.setAttribute('aria-label', 'Mapa electoral del Gran Guayaquil');
  canvas.setAttribute('role', 'region');
  const legend = node('div', '', 'map-key');
  for (const [label, style] of [['Cantón','limit'], ['Parroquia','parish'], ['Zona','zone'],
      ['Área metropolitana','metro'], ['Costa','coast']]) {
    legend.append(node('span', label, `map-key-${style}`));
  }
  const status = node('p', '', 'map-status');
  status.setAttribute('role', 'status');
  const method = node('p', '', 'hint');
  const toolbar = node('div', '', 'map-toolbar');
  toolbar.append(controls, viewOptions, options);
  panel.append(heading, toolbar, canvas, status, legend, method);
  let selectArea = () => {};

  function mount() {
    const data = window.municipalMap;
    if (!data || !window.L || !data.areas) {
      controls.hidden = true;
      viewOptions.hidden = true;
      options.hidden = true;
      canvas.classList.add('map-unavailable');
      canvas.textContent = 'El mapa no está disponible. Los resultados oficiales siguen en la página.';
      return;
    }
    const map = L.map(canvas, { minZoom: 8, maxZoom: 20, zoomSnap: .25, zoomDelta: .5,
      scrollWheelZoom: false, attributionControl: true, fadeAnimation: false });
    activeMap = map;
    map.attributionControl.setPrefix(false);
    map.createPane('voteRaster').style.zIndex='350';
    map.createPane('votePolygons').style.zIndex='360';
    const coverage = Object.entries(data.areas);
    let view = { scope: initialScope };
    let inspection=0;
    const authorities=new Map(cantons.map(entry=>[entry.id,
      {canton:entry,parishes:new Map(entry.parroquias.map(p=>[p.geoId,p])),
        zones:new Map(entry.parroquias.flatMap(p=>p.zonas.map(z=>[z.geoId,z]))),
        groupedUnits:new Set(entry.parroquias.filter(p=>p.agrupadas)
          .flatMap(p=>p.zonas.map(z=>z.geoId)))}]));
    const popup=L.popup({ maxWidth:290,minWidth:180,maxHeight:240,autoPanPadding:[16,16] });
    function inspect(position,area,owner,estimated=false) {
      inspection+=1;
      const card = resultCard(area,owner,estimated);
      const official = node('button',`Resultados de ${owner.nombre}`,'scope-map-button');
      official.type = 'button';
      official.addEventListener('click', () => {
        map.closePopup();
        showCantonResults(owner);
      });
      card.append(official);
      popup.setLatLng(position).setContent(card).openOn(map);
    }
    const base = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',
      { maxZoom: 20, maxNativeZoom: 19, attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' });
    const votes = L.imageOverlay(mapAsset('grilla_100m.png'), data.bounds,
      { pane: 'voteRaster', className: 'vote-grid', interactive: false,
        opacity: layerVisibility.get('basemap') ? .78 : 1 });
    const boundaries = (lines, color, weight, dashArray) => L.polyline(lines,
      { color, weight, dashArray, interactive: false, opacity: .9 });
    const parishLines=boundaries(coverage.flatMap(([,area]) => Object.values(area.parishes).flatMap(row => row.lines)), '#adb5df', 1.45);
    const zoneLines=boundaries(coverage.flatMap(([,area]) =>
      Object.values(area.zones).flatMap(row => row.polygons.flat())), '#84cbbb', 1.1, '5 3');
    const labels = L.layerGroup();
    const fill=L.layerGroup();
    const layers = { basemap: base, parishes: parishLines, zones: zoneLines, labels,
      metro: boundaries(data.metro, '#a3adba', 1, '2 4'),
      coast: boundaries(data.coast, '#749a90', 1) };
    const choices = new Map();
    for (const [key,name] of layerNames) {
      const label=node('label');
      const box=node('input');
      box.type='checkbox';
      box.checked=layerVisibility.get(key);
      label.append(box,document.createTextNode(name));
      checkboxes.append(label);
      choices.set(key,box);
      box.addEventListener('change', () => {
        layerVisibility.set(key,box.checked);
        if (box.checked) layers[key].addTo(map);
        else map.removeLayer(layers[key]);
        if (key==='basemap') votes.setOpacity(box.checked ? .78 : 1);
        if (key==='parishes'||key==='zones') showEmphasis();
        renderLabels();
      });
    }

    function renderLabels() {
      labels.clearLayers();
      if (!choices.get('labels').checked) return;
      const zoom=map.getZoom();
      const items=[];
      const showZones=zoom>=13;
      if (zoom>=11) {
        for (const [slug,area] of coverage) {
          const owner=authorities.get(slug);
          for (const [id,row] of Object.entries(area.parishes)) {
            const result=owner.parishes.get(id);
            if (showZones && result.agrupadas) continue;
            items.push({ ...row, position:trim.checked ? row.metroPosition || row.position : row.position,
              kind: 'parish', owner:owner.canton, result,
              priority: view.scope==='parish'&&slug===view.canton?.id&&id===view.id ? 0 : 2 });
          }
        }
      } else {
        for (const [name,y,x,id] of data.labels) {
          const owner=authorities.get(id).canton;
          items.push({ name, position:[y,x], kind:'canton',priority:2,owner,result:owner });
        }
      }
      if (showZones || view.scope==='zone') {
        for (const [slug,area] of coverage) {
          const owner=authorities.get(slug);
          for (const [id,row] of Object.entries(area.zones)) {
            const selected=view.scope==='zone'&&slug===view.canton?.id&&id===view.shape;
            const groupedParish=row.officialIds.some(zoneId=>owner.groupedUnits.has(zoneId)
              && area.zoneTargets[zoneId].status==='parish');
            const distinctZone=row.officialIds.some(zoneId=>area.zoneTargets[zoneId].status!=='parish');
            if (!selected && !distinctZone && !(showZones && groupedParish)) continue;
            items.push({ ...row, position:trim.checked ? row.metroPosition || row.position : row.position,
              kind:groupedParish ? 'parish' : 'zone', owner:owner.canton, result:zoneResult(row,owner.zones),
              priority:selected ? 0 : groupedParish ? 2 : 3 });
          }
        }
      }
      const used=[];
      const size=map.getSize();
      for (const item of items.sort((a,b) => a.priority-b.priority)) {
        const {x,y}=map.latLngToContainerPoint(item.position);
        const w=Math.min(120,4.2*item.name.length+7);
        if (x<w || x>size.x-w || y<12 || y>size.y-12) continue;
        if (used.some(p => Math.abs(p.x-x)<p.w+w && Math.abs(p.y-y)<24)) continue;
        used.push({x,y,w});
        const text=node('button',item.name,'map-label-button');
        text.type='button';
        text.setAttribute('aria-label',`Ver resultados de ${item.name}`);
        L.DomEvent.disableClickPropagation(text);
        text.addEventListener('click',()=>inspect(item.position,item.result,item.owner));
        L.tooltip({ permanent: true, direction: 'center', className: `map-town-label map-label-${item.kind}`,
          opacity: 1, interactive: true }).setLatLng(item.position).setContent(text).addTo(labels);
      }
    }

    let tilesFailed=false;
    base.on('tileerror', () => {
      if (tilesFailed) return;
      tilesFailed=true;
      method.textContent='No se pudo cargar el fondo de OpenStreetMap. La grilla y los límites siguen disponibles.';
    });
    votes.on('error', () => { method.textContent='No se pudo cargar la grilla de estimaciones.'; });

    function showEmphasis() {
      const key=view.scope==='parish' ? 'parishes' : 'zones';
      selectedLine.setLatLngs(choices.get(key).checked ? view.emphasis || [] : []);
    }

    function updateSurface() {
      if (mapMode==='pixels') votes.addTo(map);
      else map.removeLayer(votes);
      if (mapMode==='zones') {
        if (!fill.getLayers().length) paintZones();
        fill.addTo(map);
      } else map.removeLayer(fill);
    }

    function paintZones() {
      for (const [slug,area] of coverage) {
        const owner=authorities.get(slug);
        for (const region of Object.values(area.zones)) {
          const result=zoneResult(region,owner.zones);
          const { total,rows }=ranked(result,owner.canton.listas);
          if (!total) continue;
          L.polygon(region.polygons,{ pane:'votePolygons', color:rows[0].color, weight:0,
            fillColor:rows[0].color, fillOpacity:.58, bubblingMouseEvents:false })
            .on('click',event=>inspect(event.latlng,result,owner.canton)).addTo(fill);
        }
      }
    }

    function scopeNote() {
      if (mapMode==='zones') return 'El color de cada zona indica quién lidera en los resultados oficiales del CNE.';
      if (mapMode==='none') return 'Toca un nombre para consultar el resultado oficial.';
      return 'Cada celda de 100 m muestra la candidatura líder estimada con el Censo 2022. En Nobol, los votos se reparten por zona y sexo.';
    }

    selectArea=(scope,selected,scroll=false,owner=canton) => {
      inspection+=1;
      map.closePopup();
      view={scope,id:selected?.geoId,selected,canton:owner};
      const areaData=data.areas[owner.id];
      buttonCanton.textContent=canton.nombre;
      let bounds=scope==='metro' ? data.metroBounds : data.cantonFullBounds[owner.id];
      let metroBounds=scope==='metro' ? data.metroBounds : data.cantons[owner.id];
      let message=scope==='metro' ? 'Área metropolitana' : owner.nombre;
      let emphasis=[];
      if (scope==='parish') {
        const region=areaData.parishes[selected.geoId];
        if (region) { bounds=region.bounds; metroBounds=region.metroBounds; emphasis=region.lines; }
        message=selected.nombre;
      } else if (scope==='zone') {
        const target=areaData.zoneTargets[selected.geoId];
        const region=target?.shape ? areaData.zones[target.shape] : null;
        bounds=region?.bounds || target?.bounds || bounds;
        metroBounds=region ? region.metroBounds : target?.metroBounds;
        emphasis=region?.polygons.flat() || [];
        view.shape=target?.shape;
        message=selected.numero ? `${selected.numero} · ${selected.nombre}` : selected.nombre;
        const explanation={
          special: 'Unidad especial. Se muestra la parroquia de referencia.',
          grouped: 'Encuadre compartido con otras zonas del modelo.',
          missing: 'Se muestra la parroquia de referencia.',
          parish: 'Se muestra el límite parroquial.',
        };
        if (explanation[target?.status]) message+=`. ${explanation[target.status]}`;
      }
      if (trim.checked && scope!=='metro') {
        if (metroBounds) { bounds=metroBounds; message+=' · parte metropolitana'; }
        else message+=' · fuera del área metropolitana';
      }
      status.textContent=message;
      view.emphasis=emphasis;
      showEmphasis();
      buttonCanton.setAttribute('aria-pressed',String(scope==='canton' && owner.id===canton.id));
      buttonMetro.setAttribute('aria-pressed',String(scope==='metro'));
      if (!tilesFailed) {
        method.textContent=scopeNote();
      }
      map.fitBounds(bounds,{ padding:[25,25],maxZoom:scope==='zone' ? 17 : 15,animate:false });
      renderLabels();
      if (scroll) {
        heading.focus({preventScroll:true});
        panel.scrollIntoView({block:'start'});
      }
    };
    map.fitBounds(initialScope==='metro' ? data.metroBounds
      : trim.checked ? data.cantons[canton.id] : data.cantonFullBounds[canton.id],
    {padding:[25,25],maxZoom:15,animate:false});
    for (const key of ['basemap','coast','metro','parishes','zones','labels']) {
      if (layerVisibility.get(key)) layers[key].addTo(map);
    }
    boundaries(data.limits,'#f7fbff',1.5).addTo(map);
    const selectedLine=boundaries([], '#ffffff', 2.8).addTo(map);
    map.on('moveend resize',renderLabels);
    map.on('click', async event => {
      if (mapMode!=='pixels') return;
      const request=++inspection;
      popup.setLatLng(event.latlng).setContent(node('p','Consultando la celda…','map-popup')).openOn(map);
      try {
        const result=await pixelResult(event.latlng,data.pixelLookup);
        if (request!==inspection || activeMap!==map || !popup.isOpen()) return;
        if (result) inspect(event.latlng,result.area,result.canton,true);
        else popup.setContent(node('p','No hay estimaciones en esta celda.','map-popup'));
      } catch {
        if (request===inspection && activeMap===map && popup.isOpen()) {
          popup.setContent(node('p','No se pudo consultar la celda. Vuelve a intentarlo.','map-popup'));
        }
      }
    });
    trim.addEventListener('change',()=>{
      metropolitanFraming=trim.checked;
      selectArea(view.scope,view.selected,false,view.canton);
    });
    mode.addEventListener('change',()=>{
      mapMode=mode.value;
      inspection+=1;
      map.closePopup();
      updateSurface();
      if (!tilesFailed) method.textContent=scopeNote();
    });
    buttonCanton.addEventListener('click',() => selectArea('canton'));
    buttonMetro.addEventListener('click',() => selectArea('metro'));
    updateSurface();
    selectArea(initialScope);
  }
  function setCanton(selected, zoom) {
    canton=selected;
    buttonCanton.textContent=selected.nombre;
    if (zoom === undefined) {
      buttonCanton.setAttribute('aria-pressed','false');
      return;
    }
    initialScope=zoom ? 'canton' : 'metro';
    selectArea(initialScope);
  }
  return {panel,mount,setCanton,focus:(...args) => selectArea(...args)};
}
