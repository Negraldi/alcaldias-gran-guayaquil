'use strict';

let pixelAssets;

function mapAsset(filename) {
  const version = window.municipalMap?.assetVersion;
  return version ? `${filename}?corte=${encodeURIComponent(version)}` : filename;
}

function loadPixelAssets() {
  if (!pixelAssets) {
    const image = new Image();
    image.src = mapAsset('indice_pixeles.png');
    pixelAssets = Promise.all([
      image.decode(),
      fetch(mapAsset('votos_pixeles.bin')).then(response => {
        if (!response.ok) throw new Error('Pixel scores unavailable');
        return response.arrayBuffer();
      }),
    ]).then(([,buffer]) => {
      const canvas = document.createElement('canvas');
      canvas.width = image.width;
      canvas.height = image.height;
      const context = canvas.getContext('2d',{willReadFrequently:true});
      context.drawImage(image,0,0);
      return { context, width: canvas.width, height: canvas.height, records: new DataView(buffer) };
    }).catch(error => {
      pixelAssets=undefined;
      throw error;
    });
  }
  return pixelAssets;
}

async function pixelResult(latlng, lookup) {
  const projected=L.CRS.EPSG3857.project(latlng);
  const [west,north,dx,dy]=lookup.projected;
  const col=Math.floor((projected.x-west)/dx);
  const row=Math.floor((north-projected.y)/dy);
  const { context,width,height,records }=await loadPixelAssets();
  if (col<0 || row<0 || col>=width || row>=height) return null;
  const [r,g,b]=context.getImageData(col,row,1,1).data;
  const id=r+(g<<8)+(b<<16);
  if (!id) return null;
  if (records.byteLength!==4*lookup.stride*lookup.records || id>lookup.records) {
    throw new Error('Inconsistent pixel data');
  }
  const start=(id-1)*lookup.stride*4;
  const owner=lookup.cantons[records.getFloat32(start,true)];
  if (!owner) throw new Error('Unknown pixel election');
  const votes=Object.fromEntries(owner.codes.map((code,i)=>[code,records.getFloat32(start+4*(i+1),true)]));
  const canton=cantons.find(c=>c.id===owner.id);
  return { area: { nombre: `Celda de 100 m · ${canton.nombre}`, votos: votes }, canton };
}

function zoneResult(region, areas) {
  const units=region.officialIds.map(id=>areas.get(id));
  if (units.length===1) {
    const unit=units[0];
    return unit.zonaCodigo==='0' ? {...unit,nombre:region.name} : unit;
  }
  const votes={};
  const acts=[0,0];
  for (const unit of units) {
    acts[0]+=unit.actas[0];
    acts[1]+=unit.actas[1];
    for (const [code,value] of Object.entries(unit.votos)) votes[code]=(votes[code]||0)+value;
  }
  return { nombre:region.name,votos:votes,actas:acts,agrupadas:units.length };
}

function resultCard(area, canton, estimated=false) {
  const panel=node('div','','map-popup');
  panel.append(node('h3',area.nombre),node('p',estimated ? 'Votos válidos estimados' : 'Votos válidos oficiales · CNE','context'));
  if (estimated) {
    const total=ranked(area,canton.listas).total;
    panel.append(node('p',`${number.format(total)} votos estimados en esta celda`,'counts'));
  } else {
    panel.append(node('p',countText(area,ranked(area,canton.listas).total),'counts'));
    if (area.agrupadas) {
      panel.append(node('p',`Suma de ${area.agrupadas} unidades oficiales.`,'context'));
    }
  }
  panel.append(results(area,canton.listas,estimated));
  return panel;
}
