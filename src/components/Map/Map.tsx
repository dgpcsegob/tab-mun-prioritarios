import React, { useEffect, useRef, useState, useCallback } from 'react';
import maplibregl, { LngLat, LngLatLike, Map as MaplibreMap, GeoJSONSource } from 'maplibre-gl';
import { Protocol } from 'pmtiles';
import type { Feature, Point, Geometry, Polygon } from 'geojson';
import 'maplibre-gl/dist/maplibre-gl.css';

type MapProps = {
  layersVisibility: { [layerId:string]: boolean };
  onZoomChange?: (zoom: number) => void;
};

interface RouteData {
  id: number;
  startPoint: LngLat;
  endPoint: LngLat;
  geometry: Geometry;
  distance: string;
  duration: string;
}

const get3DIcon = (isOn: boolean) => {
  const color = isOn ? '#007cbf' : '#6c757d';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"></path><polyline points="3.27 6.96 12 12.01 20.73 6.96"></polyline><line x1="12" y1="22.08" x2="12" y2="12"></line></svg>`;
  return `data:image/svg+xml;base64,${btoa(svg)}`;
};

const Map: React.FC<MapProps> = ({ layersVisibility, onZoomChange }) => {
  const mapRef = useRef<MaplibreMap | null>(null);
  const minimapRef = useRef<MaplibreMap | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const minimapContainerRef = useRef<HTMLDivElement | null>(null);
  const dividerRef = useRef<HTMLDivElement | null>(null);

  const animationFrameId = useRef<number | null>(null);
  const blinkAnimationId = useRef<number | null>(null);
  const routeIdCounter = useRef(0);

  const popupRef = useRef(new maplibregl.Popup({
    closeButton: false,
    closeOnClick: false,
    className: 'ml-popup',
    offset: 8
  }));

  const layerHandlersRef = useRef<Record<string, { mouseenter: any; mousemove: any; mouseleave: any } >>({});
  const lastPointRef = useRef<{ x: number; y: number } | null>(null);
  const lastLngLatRef = useRef<maplibregl.LngLat | null>(null);
  const lastHoverIdRef = useRef<string | number | null>(null);

  const [displayBearing, setDisplayBearing] = useState(0);
  const displayBearingRef = useRef(0);
  const compassAnimId = useRef<number | null>(null);

  const apiKey = 'QAha5pFBxf4hGa8Jk5zv';
  const baseStyleUrl = 'https://www.mapabase.atdt.gob.mx/style.json';
  const base3DStyleUrl = `https://api.maptiler.com/maps/outdoor-v2/style.json?key=${apiKey}`;
  const satelliteStyleUrl = `https://api.maptiler.com/maps/satellite/style.json?key=${apiKey}`;
  const minimapStyleUrl = `https://api.maptiler.com/maps/dataviz-light/style.json?key=${apiKey}`;

  const [isSatellite, setIsSatellite] = useState(false);
  const [isMeasuring, setIsMeasuring] = useState(false);
  const [isMeasuringLine, setIsMeasuringLine] = useState(false);
  const [is3D, setIs3D] = useState(false);
  const [splitScreen, setSplitScreen] = useState(false);
  const [splitPosition, setSplitPosition] = useState(50);
  const [isResizing, setIsResizing] = useState(false);

  const [currentPoints, setCurrentPoints] = useState<LngLatLike[]>([]);
  const [currentLinePoints, setCurrentLinePoints] = useState<LngLatLike[]>([]);
  const [routesData, setRoutesData] = useState<RouteData[]>([]);
  const [linesData, setLinesData] = useState<RouteData[]>([]);
  const [mapView, setMapView] = useState<number>(0);

  const isMeasuringRef = useRef(isMeasuring);
  const isMeasuringLineRef = useRef(isMeasuringLine);
  isMeasuringRef.current = isMeasuring;
  isMeasuringLineRef.current = isMeasuringLine;

  const clearCurrentPoints = useCallback(() => {
    const map = mapRef.current;
    if (!map) return;
    const layers = [
      'start-point-current', 'start-point-current-pulse',
      'end-point-current', 'end-point-current-pulse',
      'start-point-line-current', 'start-point-line-current-pulse',
      'end-point-line-current', 'end-point-line-current-pulse'
    ];
    const sources = [
      'start-point-current', 'end-point-current',
      'start-point-line-current', 'end-point-line-current'
    ];
    layers.forEach(id => { if (map.getLayer(id)) map.removeLayer(id); });
    sources.forEach(id => { if (map.getSource(id)) map.removeSource(id); });
  }, []);

  const drawSingleRouteOnMap = useCallback((map: MaplibreMap, route: RouteData) => {
    const { id, startPoint, endPoint, geometry } = route;
    if (map.getSource(`route-source-${id}`)) return;

    map.addSource(`route-source-${id}`, {
      type: 'geojson',
      data: { type: 'Feature', geometry, properties: {} }
    });

    map.addLayer({
      id: `route-layer-${id}`,
      type: 'line',
      source: `route-source-${id}`,
      layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: { 'line-color': '#007cbf', 'line-width': 5, 'line-opacity': 0.8 },
    });

    map.addSource(`start-point-${id}`, {
      type: 'geojson',
      data: { type: 'Point', coordinates: [startPoint.lng, startPoint.lat] }
    });
    map.addLayer({
      id: `start-point-${id}`,
      type: 'circle',
      source: `start-point-${id}`,
      paint: {
        'circle-radius': 6, 'circle-color': '#007cbf',
        'circle-stroke-width': 2, 'circle-stroke-color': '#ffffff'
      }
    });

    map.addSource(`end-point-${id}`, {
      type: 'geojson',
      data: { type: 'Point', coordinates: [endPoint.lng, endPoint.lat] }
    });
    map.addLayer({
      id: `end-point-${id}`,
      type: 'circle',
      source: `end-point-${id}`,
      paint: {
        'circle-radius': 6, 'circle-color': '#007cbf',
        'circle-stroke-width': 2, 'circle-stroke-color': '#ffffff'
      }
    });
  }, []);

  const drawSingleLineOnMap = useCallback((map: MaplibreMap, line: RouteData) => {
    const { id, startPoint, endPoint } = line;
    if (map.getSource(`line-source-${id}`)) return;

    const lineGeometry = {
      type: 'LineString' as const,
      coordinates: [[startPoint.lng, startPoint.lat], [endPoint.lng, endPoint.lat]]
    };

    map.addSource(`line-source-${id}`, {
      type: 'geojson',
      data: { type: 'Feature', geometry: lineGeometry, properties: {} }
    });
    map.addLayer({
      id: `line-layer-${id}`,
      type: 'line',
      source: `line-source-${id}`,
      layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: {
        'line-color': '#ff6b35', 'line-width': 4,
        'line-opacity': 0.8, 'line-dasharray': [2, 2]
      },
    });

    map.addSource(`start-line-point-${id}`, {
      type: 'geojson',
      data: { type: 'Point', coordinates: [startPoint.lng, startPoint.lat] }
    });
    map.addLayer({
      id: `start-line-point-${id}`,
      type: 'circle',
      source: `start-line-point-${id}`,
      paint: {
        'circle-radius': 6, 'circle-color': '#ff6b35',
        'circle-stroke-width': 2, 'circle-stroke-color': '#ffffff'
      }
    });

    map.addSource(`end-line-point-${id}`, {
      type: 'geojson',
      data: { type: 'Point', coordinates: [endPoint.lng, endPoint.lat] }
    });
    map.addLayer({
      id: `end-line-point-${id}`,
      type: 'circle',
      source: `end-line-point-${id}`,
      paint: {
        'circle-radius': 6, 'circle-color': '#ff6b35',
        'circle-stroke-width': 2, 'circle-stroke-color': '#ffffff'
      }
    });
  }, []);

  const clearAllRoutes = useCallback(() => {
    const map = mapRef.current;
    if (!map) return;

    routesData.forEach(route => {
      const { id } = route;
      if (map.getLayer(`route-layer-${id}`)) map.removeLayer(`route-layer-${id}`);
      if (map.getSource(`route-source-${id}`)) map.removeSource(`route-source-${id}`);
      if (map.getLayer(`start-point-${id}`)) map.removeLayer(`start-point-${id}`);
      if (map.getSource(`start-point-${id}`)) map.removeSource(`start-point-${id}`);
      if (map.getLayer(`end-point-${id}`)) map.removeLayer(`end-point-${id}`);
      if (map.getSource(`end-point-${id}`)) map.removeSource(`end-point-${id}`);
    });

    linesData.forEach(line => {
      const { id } = line;
      if (map.getLayer(`line-layer-${id}`)) map.removeLayer(`line-layer-${id}`);
      if (map.getSource(`line-source-${id}`)) map.removeSource(`line-source-${id}`);
      if (map.getLayer(`start-line-point-${id}`)) map.removeLayer(`start-line-point-${id}`);
      if (map.getSource(`start-line-point-${id}`)) map.removeSource(`start-line-point-${id}`);
      if (map.getLayer(`end-line-point-${id}`)) map.removeLayer(`end-line-point-${id}`);
      if (map.getSource(`end-line-point-${id}`)) map.removeSource(`end-line-point-${id}`);
    });

    setRoutesData([]);
    setLinesData([]);
    clearCurrentPoints();
  }, [routesData, linesData, clearCurrentPoints]);

  const attachAllTooltipEvents = useCallback((map: MaplibreMap) => {
    if (!popupRef.current) {
      popupRef.current = new maplibregl.Popup({
        closeButton: false,
        closeOnClick: false,
        className: 'ml-popup',
        offset: 8
      });
    }
    const popup = popupRef.current;

    let hoveringFeature = false;
    let rafId: number | null = null;

    const schedulePopupMove = () => {
      if (rafId != null) return;
      rafId = requestAnimationFrame(() => {
        rafId = null;
        if (hoveringFeature && lastLngLatRef.current) {
          popup.setLngLat(lastLngLatRef.current);
        }
      });
    };

    Object.entries(layerHandlersRef.current).forEach(([layerId, h]) => {
      map.off('mouseenter', layerId, h.mouseenter);
      map.off('mousemove',  layerId, h.mousemove);
      map.off('mouseleave', layerId, h.mouseleave);
    });
    layerHandlersRef.current = {};

const ensureLayerHover = (
  layerId: string,
  htmlBuilder: (props: any) => string,
  idGetter?: (f: any) => string | number
) => {
  const onEnter = (e: maplibregl.MapMouseEvent & { features?: any[] }) => {
    if (!e.features?.length) return;
    map.getCanvas().style.cursor = 'pointer';

    const feat = e.features[0];
    const props = feat.properties ?? {};
    const id = idGetter
      ? idGetter(feat)
      : (feat.id ?? props._ID ?? props.id ?? `${props._NOM_REGION ?? ''}-${props.NOMGEO ?? ''}`);

    // Siempre actualizamos el HTML: puede cambiar la selección u otras props
    popup.setHTML(htmlBuilder(props));
    lastHoverIdRef.current = id;

    lastPointRef.current = { x: e.point.x, y: e.point.y };
    lastLngLatRef.current = e.lngLat;

    // Añadir el popup de forma fiable (no depender de _container)
    try {
      popup.addTo(map);
    } catch (err) {
      console.warn('No se pudo añadir popup con addTo(map):', err);
    }
    popup.setLngLat(e.lngLat);

    hoveringFeature = true;
    schedulePopupMove();
  };

  const onMove = (e: maplibregl.MapMouseEvent & { features?: any[] }) => {
    if (!e.features?.length) return;
    const feat = e.features[0];
    const props = feat.properties ?? {};
    const id = idGetter
      ? idGetter(feat)
      : (feat.id ?? props._ID ?? props.id ?? `${props._NOM_REGION ?? ''}-${props.NOMGEO ?? ''}`);

    // Si el id cambia O las props cambian, actualizamos el HTML.
    // Para simplicidad y seguridad actualizamos siempre: (puedes optimizar comparando props)
    popup.setHTML(htmlBuilder(props));
    lastHoverIdRef.current = id;

    lastPointRef.current = { x: e.point.x, y: e.point.y };
    lastLngLatRef.current = e.lngLat;

    try { popup.addTo(map); } catch (err) {}
    schedulePopupMove();
  };

  const onLeave = () => {
    map.getCanvas().style.cursor = '';
    lastHoverIdRef.current = null;
    lastPointRef.current = null;
    lastLngLatRef.current = null;
    hoveringFeature = false;
    popup.remove();
  };

  map.on('mouseenter', layerId, onEnter);
  map.on('mousemove',  layerId, onMove);
  map.on('mouseleave', layerId, onLeave);

  layerHandlersRef.current[layerId] = { mouseenter: onEnter, mousemove: onMove, mouseleave: onLeave };
};

    const onMapMoveZoom = () => {
      if (!hoveringFeature) return;
      schedulePopupMove();
    };
    map.off('move', onMapMoveZoom);
    map.off('zoom', onMapMoveZoom);
    map.on('move', onMapMoveZoom);
    map.on('zoom', onMapMoveZoom);

    const canvasEl = map.getCanvas();
    const onCanvasLeave = () => {
      hoveringFeature = false;
      popup.remove();
    };
    canvasEl.removeEventListener('mouseleave', onCanvasLeave);
    canvasEl.addEventListener('mouseleave', onCanvasLeave);

    ['munspriori'].forEach(layerId => {
      ensureLayerHover(layerId, (props) =>
        `<div style="text-align:left;">
           <strong>MUNICIPIO:</strong> ${props.NOMGEO ?? 'N/A'}
         </div>`
      );
    });

    ensureLayerHover('PresidenciasMunicipales', (props) =>
      `<strong>Entidad:</strong> ${props.NOM_ENT ?? props.entidad ?? ''}<br/>
       <strong>Municipio:</strong> ${props.NOM_MUN ?? props.municipio ?? ''}<br/>
       <strong>Dirección:</strong> ${props.direccion ?? ''}`
    );

    ensureLayerHover('colspriori', (props) =>
      `<strong>Entidad:</strong> ${props.NOM_ENT ?? ''}<br/>
       <strong>Municipio:</strong> ${props.NOM_MUN ?? ''}<br/>
       <strong>Localidad:</strong> ${props.NOM_LOC ?? ''}<br/>
       <strong>Colonia:</strong> ${props.Nombre_col ?? ''}</br>
       <strong>Tipo:</strong> ${props.CLASIF ?? ''}<br/>
       <strong>Marginación:</strong> ${props.GM_2020 ?? ''}`
    );

    ensureLayerHover('agebspriori', (props) =>
      `<strong>AGEB:</strong> ${props.CVEGEO ?? ''}<br/>
       <strong>Entidad:</strong> ${props.ENT_NOMGEO ?? ''}<br/>
       <strong>Municipio:</strong> ${props.MUN_NOMGEO ?? ''}<br/>
       <strong>Ámbito:</strong> ${props.AMBITO ?? ''}<br/>
       <strong>Colonias:</strong> ${props.colonias_referencia ?? ''}<br/>
       <strong>Homicidios:</strong> ${props.Homicidios ?? ''}<br/>`
    );

    ['centroidesMun', 'centroidesMun-pulse'].forEach(layerId => {
      if (map.getLayer(layerId)) {
        ensureLayerHover(layerId, (props) =>
          `<strong>MUNICIPIO:</strong> ${props.NOMGEO ?? ''}`
        );
      }
    });
  }, []);

  const addRouteToMap = useCallback(async (points: LngLatLike[]) => {
    const map = mapRef.current;
    if (!map) return;
    const [startPoint, endPoint] = points.map(p => LngLat.convert(p));
    const startCoords = `${startPoint.lng},${startPoint.lat}`;
    const endCoords = `${endPoint.lng},${endPoint.lat}`;
    const url = `https://router.project-osrm.org/route/v1/driving/${startCoords};${endCoords}?overview=full&geometries=geojson`;
    try {
      const response = await fetch(url);
      const data = await response.json();
      if (data.code !== 'Ok' || data.routes.length === 0) throw new Error('No se pudo encontrar una ruta.');
      const route = data.routes[0];
      const distance = (route.distance / 1000).toFixed(2);
      const totalSeconds = route.duration;
      const hours = Math.floor(totalSeconds / 3600);
      const minutes = Math.round((totalSeconds % 3600) / 60);
      const durationParts: string[] = [];
      if (hours > 0) durationParts.push(`${hours} hora${hours > 1 ? 's' : ''}`);
      if (minutes > 0 || durationParts.length === 0) durationParts.push(`${minutes} min`);
      const duration = durationParts.join(' ');
      const newRouteData: RouteData = {
        id: routeIdCounter.current++,
        startPoint, endPoint,
        geometry: route.geometry,
        distance, duration,
      };
      drawSingleRouteOnMap(map, newRouteData);
      setRoutesData(prev => [...prev, newRouteData]);
    } catch (error) {
      console.error('Error al obtener la ruta:', error);
      alert('No se pudo calcular la ruta. Por favor, inténtelo de nuevo.');
    } finally {
      clearCurrentPoints();
      setCurrentPoints([]);
    }
  }, [clearCurrentPoints, drawSingleRouteOnMap]);

  const addLineToMap = useCallback((points: LngLatLike[]) => {
    const map = mapRef.current;
    if (!map) return;
    const [startPoint, endPoint] = points.map(p => LngLat.convert(p));

    const calculateDistance = (lat1: number, lon1: number, lat2: number, lon2: number) => {
      const R = 6371;
      const dLat = (lat2 - lat1) * Math.PI / 180;
      const dLon = (lon2 - lon1) * Math.PI / 180;
      const a = Math.sin(dLat/2) * Math.sin(dLat/2) +
                Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
                Math.sin(dLon/2) * Math.sin(dLon/2);
      const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
      return R * c;
    };

    const distanceKm = calculateDistance(startPoint.lat, startPoint.lng, endPoint.lat, endPoint.lng);
    const distance = distanceKm.toFixed(2);

    const newLineData: RouteData = {
      id: routeIdCounter.current++,
      startPoint,
      endPoint,
      geometry: {
        type: 'LineString',
        coordinates: [[startPoint.lng, startPoint.lat], [endPoint.lng, endPoint.lat]]
      },
      distance,
      duration: 'Línea recta',
    };

    drawSingleLineOnMap(map, newLineData);
    setLinesData(prev => [...prev, newLineData]);
    clearCurrentPoints();
    setCurrentLinePoints([]);
  }, [clearCurrentPoints, drawSingleLineOnMap]);

const addVectorLayers = (map: maplibregl.Map) => {

    if (!map.getSource('centroidesMun')) {
    map.addSource('centroidesMun', {
      type: 'vector',
      url: 'pmtiles://data/centroides_mun.pmtiles'
    });
  }
  if (!map.getLayer('centroidesMun-pulse')) {
    map.addLayer({
      id: 'centroidesMun-pulse',
      type: 'circle',
      source: 'centroidesMun',
      'source-layer': 'centroides_mun_tile',
      maxzoom: 8,
      paint: {
        'circle-radius': 15,
        'circle-color': '#9b2247',
        'circle-opacity': 0.0
      }
    });
  }

   if (!map.getSource('munspriori')) {
    map.addSource('munspriori', { 
      type: 'vector', 
      url: 'pmtiles://data/municipios_prioritarios.pmtiles' 
    });
  }
  if (!map.getLayer('munspriori')) {
    map.addLayer({
      id: 'munspriori',
      type: 'fill',
      source: 'munspriori',
      'source-layer': 'municipios_prioritarios_tile',
      paint: { 
        'fill-color': 'rgba(155, 34, 71, 0.5)',
        'fill-outline-color': '#ffffff' 
      }
    });
  }

  if (!map.getSource('colspriori')) {
    map.addSource('colspriori', { 
      type: 'vector', 
      url: 'pmtiles://data/colonias_prioritarias.pmtiles' 
    });
  }
  if (!map.getLayer('colspriori')) {
    map.addLayer({
      id: 'colspriori',
      type: 'fill',
      source: 'colspriori',
      'source-layer': 'colonias_prioritarias_tile',
      paint: { 
        'fill-color': 'rgba(231, 210, 149, 0.4)',
        'fill-outline-color': '#611232', 'fill-opacity': 0.9,
      }
    });
  }

  if (!map.getLayer('colspriori-border')) {
  map.addLayer({
    id: 'colspriori-border',
    type: 'line',
    source: 'colspriori',
    'source-layer': 'colonias_prioritarias_tile',
    paint: {
      'line-color': '#611232',
      'line-width': 2.6,
      'line-opacity': 0.9
    }
  });
}

   if (!map.getSource('agebspriori')) {
    map.addSource('agebspriori', { 
      type: 'vector', 
      url: 'pmtiles://data/agebs_prioritarios.pmtiles' 
    });
  }
  if (!map.getLayer('agebspriori')) {
    map.addLayer({
      id: 'agebspriori',
      type: 'fill',
      source: 'agebspriori',
      'source-layer': 'agebs_prioritarios_tile',
      paint: { 
        'fill-color': 'rgba(30, 91, 79, 0.9)',
        'fill-outline-color': '#ffffff' 
      }
    });
  }

 if (!map.getSource('PresidenciasMunicipales')) {
    map.addSource('PresidenciasMunicipales', { 
      type: 'vector', 
      url: 'pmtiles://data/PresidenciasMunicipales.pmtiles' 
    });
  }
  if (!map.getLayer('PresidenciasMunicipales')) {
    map.addLayer({
      id: 'PresidenciasMunicipales',
      type: 'circle',
      source: 'PresidenciasMunicipales',
      'source-layer': 'PresidenciasMunicipales_tile',
      paint: { 
        'circle-radius': 3.5, 
        'circle-color': '#f16514ff',
        'circle-stroke-color': '#ffffff', 
        'circle-stroke-width': 0.7
      }
    });
  }


};



const setupColoniasClickZoom = useCallback((map: maplibregl.Map) => {
  // Agregar cursor pointer al pasar sobre colonias
  map.on('mouseenter', 'colspriori', () => {
    map.getCanvas().style.cursor = 'pointer';
  });

  map.on('mouseleave', 'colspriori', () => {
    map.getCanvas().style.cursor = '';
  });

  // Click en colonia para hacer zoom
  map.on('click', 'colspriori', (e) => {
    if (!e.features || e.features.length === 0) return;

    // Obtener el centro del click
    const coordinates = e.lngLat;

    // Hacer zoom hacia el nivel de AGEBs (zoom 12)
    map.flyTo({
      center: coordinates,
      zoom: 12,
      duration: 1500,
      essential: true,
      easing: (t) => t * (2 - t) // ease out
    });
  });
}, []);


const setupMunicipalityClickZoom = useCallback((map: maplibregl.Map) => {
  // Agregar cursor pointer al pasar sobre municipios
  map.on('mouseenter', 'munspriori', () => {
    map.getCanvas().style.cursor = 'pointer';
  });

  map.on('mouseleave', 'munspriori', () => {
    map.getCanvas().style.cursor = '';
  });

  // Click en municipio para hacer zoom
  map.on('click', 'munspriori', (e) => {
    if (!e.features || e.features.length === 0) return;

    // Obtener el centro del click
    const coordinates = e.lngLat;

    // Hacer zoom hacia el nivel de colonias (zoom 10)
    map.flyTo({
      center: coordinates,
      zoom: 10,
      duration: 1500,
      essential: true,
      easing: (t) => t * (2 - t) // ease out
    });
  });
}, []);

const updateLayerVisibility = useCallback((map: maplibregl.Map) => {
  Object.entries(layersVisibility).forEach(([id, visible]) => {
    const vis = visible ? 'visible' : 'none';
    try {
      if (map.getLayer(id)) { 
        map.setLayoutProperty(id, 'visibility', vis); 
      }
    } catch {}

    // 🔗 Sincronizar borde con colspriori
    if (id === 'colspriori') {
      if (map.getLayer('colspriori-border')) {
        map.setLayoutProperty('colspriori-border', 'visibility', vis);
      }
    }

    if (id === 'munspriori') {
      ['centroidesMun', 'centroidesMun-pulse', 'colspriori', 'agebspriori'].forEach(cid => {
        if (map.getLayer(cid)) { 
          map.setLayoutProperty(cid, 'visibility', vis); 
        }
      });
    }
  });
}, [layersVisibility]);

  const applyOrRemove3DEffects = (map: any, is3DActive: boolean, isSatelliteActive: boolean) => {
    if (is3DActive) {
      try {
        if (!map.getSource('terrain-rgb')) {
          map.addSource('terrain-rgb', {
            type: 'raster-dem',
            url: `https://api.maptiler.com/tiles/terrain-rgb-v2/tiles.json?key=${apiKey}`,
            tileSize: 256
          });
        }

        const exaggeration = isSatelliteActive ? 1.2 : 1.5;
        const targetPitch = isSatelliteActive ? 60 : 70;
        const sunIntensity = isSatelliteActive ? 3 : 5;

        map.setTerrain({ source: 'terrain-rgb', exaggeration });
        if (!map.getLayer('sky')) {
          map.addLayer({
            id: 'sky',
            type: 'sky',
            paint: {
              'sky-type': 'atmosphere',
              'sky-atmosphere-sun': [0.0, 0.0],
              'sky-atmosphere-sun-intensity': sunIntensity,
            }
          } as any);
        }

        const currentPitch = map.getPitch();
        if (currentPitch < 5) {
          map.easeTo({
            pitch: targetPitch,
            bearing: map.getBearing(),
            duration: 1500,
            easing: (t: number) => t * (2 - t)
          });
        }
      } catch (error) {
        console.warn('Error aplicando efectos 3D:', error);
      }
    } else {
      try {
        const currentPitch = map.getPitch();
        if (currentPitch > 0) {
          map.easeTo({
            pitch: 0,
            duration: 1200,
            easing: (t: number) => t * (2 - t)
          }).once('moveend', () => {
            if (map.getLayer('sky')) map.removeLayer('sky');
            if (map.getTerrain()) map.setTerrain(null);
          });
        } else {
          if (map.getLayer('sky')) map.removeLayer('sky');
          if (map.getTerrain()) map.setTerrain(null);
        }
      } catch (error) {
        console.warn('Error quitando efectos 3D:', error);
      }
    }
  };

  const toggle3D = () => {
    const map = mapRef.current;
    if (!map) return;

    const currentCenter = map.getCenter();
    const currentZoom = map.getZoom();
    const currentBearing = map.getBearing();
    const currentIsSatellite = isSatellite;
    const newIs3D = !is3D;

    if (map.getTerrain()) map.setTerrain(null);
    if (map.getLayer('sky')) map.removeLayer('sky');

    setIs3D(newIs3D);

    let newStyleUrl: string;
    if (currentIsSatellite) {
      newStyleUrl = satelliteStyleUrl;
    } else {
      newStyleUrl = newIs3D ? base3DStyleUrl : baseStyleUrl;
    }

    const needsStyleChange = !currentIsSatellite;

    if (needsStyleChange) {
      map.setStyle(newStyleUrl, { diff: false });

      map.once('styledata', () => {
        addVectorLayers(map);

        if (newIs3D && !map.getSource('terrain-rgb')) {
          map.addSource('terrain-rgb', {
            type: 'raster-dem',
            url: `https://api.maptiler.com/tiles/terrain-rgb-v2/tiles.json?key=${apiKey}`,
            tileSize: 256
          });
        }

        updateLayerVisibility(map);
        routesData.forEach(route => drawSingleRouteOnMap(map, route));
        linesData.forEach(line => drawSingleLineOnMap(map, line));
        attachAllTooltipEvents(map);
        setupColoniasClickZoom(map);

        setupMunicipalityClickZoom(map);

        if (blinkAnimationId.current) cancelAnimationFrame(blinkAnimationId.current);
        const animateComindPulse = (timestamp: number) => {
          const pulseProgress = (Math.sin(timestamp / 1200) + 1) / 2;
          const baseRadius = 8, maxRadius = 12;
          const currentRadius = baseRadius + (maxRadius - baseRadius) * pulseProgress;
          const baseHaloRadius = 12, maxHaloRadius = 18;
          const currentHaloRadius = baseHaloRadius + (maxHaloRadius - baseHaloRadius) * pulseProgress;
          const haloOpacity = 0.1 + 0.15 * pulseProgress;
          const pulseRadius = 15 * (Math.abs(Math.sin(timestamp / 500)) + 0.5);
          const pulseOpacity = 1 - (pulseRadius / 25);

          if (map.getLayer('centroidesMun-pulse')) {
            map.setPaintProperty('centroidesMun-pulse', 'circle-radius', pulseRadius);
            map.setPaintProperty('centroidesMun-pulse', 'circle-opacity', pulseOpacity * 0.5);
          }
          blinkAnimationId.current = requestAnimationFrame(animateComindPulse);
        };
        animateComindPulse(0);

        map.jumpTo({
          center: currentCenter,
          zoom: currentZoom,
          bearing: currentBearing,
          pitch: 0
        });

        setTimeout(() => {
          applyOrRemove3DEffects(map, newIs3D, currentIsSatellite);
        }, 200);
      });
    } else {
      setTimeout(() => {
        applyOrRemove3DEffects(map, newIs3D, currentIsSatellite);
      }, 100);
    }
  };

  const toggleMeasurement = () => {
    const wasMeasuring = isMeasuring;
    setIsMeasuring(!wasMeasuring);
    setIsMeasuringLine(false);
    if (wasMeasuring) clearAllRoutes();
    setCurrentPoints([]);
    setCurrentLinePoints([]);
  };

  const toggleLineMeasurement = () => {
    const wasMeasuringLine = isMeasuringLine;
    setIsMeasuringLine(!wasMeasuringLine);
    setIsMeasuring(false);
    if (wasMeasuringLine) clearAllRoutes();
    setCurrentPoints([]);
    setCurrentLinePoints([]);
  };

  const toggleSplitScreen = () => {
    // Si estamos en un iframe, enviar mensaje a la ventana padre para desactivar
    if (window.self !== window.top) {
      window.parent.postMessage({ type: 'TOGGLE_SPLIT_SCREEN' }, '*');
      return;
    }
    
    setSplitScreen(prev => !prev);
    if (!splitScreen) {
      setSplitPosition(50);
    }
  };

  const resetNorth = () => {
    const map = mapRef.current;
    if (!map) return;
    map.easeTo({
      bearing: 0,
      pitch: is3D ? map.getPitch() : 0,
      duration: 1000,
      easing: (t: number) => t * (2 - t)
    });
  };

  const toggleSatellite = () => {
    const map = mapRef.current;
    if (!map) return;

    const currentCenter = map.getCenter();
    const currentZoom = map.getZoom();
    const currentBearing = map.getBearing();
    const was3D = is3D;
    const newIsSatellite = !isSatellite;

    if (map.getTerrain()) map.setTerrain(null);
    if (map.getLayer('sky')) map.removeLayer('sky');

    setIsSatellite(newIsSatellite);

    let newStyleUrl: string;
    if (was3D) {
      newStyleUrl = newIsSatellite ? satelliteStyleUrl : base3DStyleUrl;
    } else {
      newStyleUrl = newIsSatellite ? satelliteStyleUrl : baseStyleUrl;
    }

    map.setStyle(newStyleUrl, { diff: false });

    map.once('styledata', () => {
      addVectorLayers(map);
      updateLayerVisibility(map);
      routesData.forEach(route => drawSingleRouteOnMap(map, route));
      linesData.forEach(line => drawSingleLineOnMap(map, line));
      attachAllTooltipEvents(map);
      setupColoniasClickZoom(map);
      setupMunicipalityClickZoom(map);

      if (blinkAnimationId.current) cancelAnimationFrame(blinkAnimationId.current);
      const animateComindPulse = (timestamp: number) => {
        const pulseProgress = (Math.sin(timestamp / 1200) + 1) / 2;
        const baseRadius = 8, maxRadius = 12;
        const currentRadius = baseRadius + (maxRadius - baseRadius) * pulseProgress;
        const baseHaloRadius = 12, maxHaloRadius = 18;
        const currentHaloRadius = baseHaloRadius + (maxHaloRadius - baseHaloRadius) * pulseProgress;
        const haloOpacity = 0.1 + 0.15 * pulseProgress;
        const pulseRadius = 15 * (Math.abs(Math.sin(timestamp / 500)) + 0.5);
        const pulseOpacity = 1 - (pulseRadius / 25);

        if (map.getLayer('centroidesMun-pulse')) {
          map.setPaintProperty('centroidesMun-pulse', 'circle-radius', pulseRadius);
          map.setPaintProperty('centroidesMun-pulse', 'circle-opacity', pulseOpacity * 0.5);
        }

        blinkAnimationId.current = requestAnimationFrame(animateComindPulse);
      };
      animateComindPulse(0);

      map.jumpTo({
        center: currentCenter,
        zoom: currentZoom,
        bearing: currentBearing,
        pitch: 0
      });

      if (was3D) {
        if (!map.getSource('terrain-rgb')) {
          map.addSource('terrain-rgb', {
            type: 'raster-dem',
            url: `https://api.maptiler.com/tiles/terrain-rgb-v2/tiles.json?key=${apiKey}`,
            tileSize: 256
          });
        }

        const exaggeration = newIsSatellite ? 1.2 : 1.5;
        const sunIntensity = newIsSatellite ? 3 : 5;
        const targetPitch = newIsSatellite ? 60 : 70;

        map.setTerrain({ source: 'terrain-rgb', exaggeration });
        if (!map.getLayer('sky')) {
          map.addLayer({
            id: 'sky',
            type: 'sky',
            paint: {
              'sky-type': 'atmosphere',
              'sky-atmosphere-sun': [0, 0],
              'sky-atmosphere-sun-intensity': sunIntensity
            }
          } as any);
        }

        setTimeout(() => {
          if (map.getPitch() < 5) {
            map.easeTo({
              pitch: targetPitch,
              bearing: currentBearing,
              duration: 1500,
              easing: (t: number) => t * (2 - t)
            });
          }
        }, 200);
      }
    });
  };

  const animateCompass = useCallback(() => {
    const map = mapRef.current;
    if (!map) {
      compassAnimId.current = requestAnimationFrame(animateCompass);
      return;
    }
    const target = map.getBearing();
    const current = displayBearingRef.current;
    const diff = ((target - current + 540) % 360) - 180;
    const next = current + diff * 0.15;
    displayBearingRef.current = next;
    setDisplayBearing(next);
    compassAnimId.current = requestAnimationFrame(animateCompass);
  }, []);

  const handleMouseDownResize = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsResizing(true);
  }, []);

  useEffect(() => {
    if (!isResizing) return;

    const handleMouseMove = (e: MouseEvent) => {
      e.preventDefault();
      const newPosition = (e.clientX / window.innerWidth) * 100;
      if (newPosition >= 20 && newPosition <= 80) {
        setSplitPosition(newPosition);
      }
    };

    const handleMouseUp = () => {
      setIsResizing(false);
    };

    document.addEventListener('mousemove', handleMouseMove);
    document.addEventListener('mouseup', handleMouseUp);
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';

    return () => {
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleMouseUp);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    };
  }, [isResizing]);

  // Escuchar mensajes del iframe para desactivar split screen
  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      if (event.data.type === 'TOGGLE_SPLIT_SCREEN') {
        setSplitScreen(false);
      }
    };

    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, []);

  useEffect(() => {
    if (mapRef.current) return;
    const container = containerRef.current;
    if (!container) return;

    const protocol = new Protocol();
    maplibregl.addProtocol('pmtiles', protocol.tile);
    const mexicoBounds: [LngLatLike, LngLatLike] = [[-120, 14], [-84, 33.5]];

    const map = new maplibregl.Map({
      container,
      style: baseStyleUrl,
      center: [-101.14765, 23.33676],
      zoom: 4,
      pitch: 0,
      bearing: 0,
      attributionControl: false,
      maxBounds: mexicoBounds,
      maxPitch: 85
    });
    mapRef.current = map;

    map.on('load', () => {
      map.addControl(
        new maplibregl.AttributionControl({
          customAttribution: 'Secretaría de Gobernación',
          compact: true
        }),
        'bottom-right'
      );

      if (map.getPitch() > 0) map.setPitch(0);

      addVectorLayers(map);

      const allToggleableLayers = [
        'munspriori', 'agebspriori','colspriori', 'PresidenciasMunicipales'
      ];
      allToggleableLayers.forEach(layerId => {
        if (map.getLayer(layerId)) { map.setLayoutProperty(layerId, 'visibility', 'none');
        }
      });

      const asambleasRegionalesLayers = ['munspriori', 'agebspriori','colspriori'];
      asambleasRegionalesLayers.forEach(layerId => {
        if (map.getLayer(layerId)) { map.setLayoutProperty(layerId, 'visibility', 'visible');
        }
      });

      const updatePopupPositions = () => setMapView(v => v + 1);
      map.on('move', updatePopupPositions);
      map.on('zoom', updatePopupPositions);

      const animatePulse = (timestamp: number) => {
        const radius = 15 * (Math.abs(Math.sin(timestamp / 500)) + 0.5);
        const opacity = 1 - (radius / 25);

        ['start-point-current-pulse', 'end-point-current-pulse'].forEach(layerId => {
          if (map.getLayer(layerId)) {
            map.setPaintProperty(layerId, 'circle-radius', radius);
            map.setPaintProperty(layerId, 'circle-opacity', opacity);
          }
        });

        ['start-point-line-current-pulse', 'end-point-line-current-pulse'].forEach(layerId => {
          if (map.getLayer(layerId)) {
            map.setPaintProperty(layerId, 'circle-radius', radius);
            map.setPaintProperty(layerId, 'circle-opacity', opacity);
          }
        });

        animationFrameId.current = requestAnimationFrame(animatePulse);
      };
      animatePulse(0);

      const animateComindPulse = (timestamp: number) => {
        const pulseProgress = (Math.sin(timestamp / 1200) + 1) / 2;
        const baseRadius = 8;
        const maxRadius = 12;
        const currentRadius = baseRadius + (maxRadius - baseRadius) * pulseProgress;

        const baseHaloRadius = 12;
        const maxHaloRadius = 18;
        const currentHaloRadius = baseHaloRadius + (maxHaloRadius - baseHaloRadius) * pulseProgress;

        const haloOpacity = 0.1 + 0.15 * pulseProgress;

        const pulseRadius = 15 * (Math.abs(Math.sin(timestamp / 500)) + 0.5);
        const pulseOpacity = 1 - (pulseRadius / 25);

        if (map.getLayer('centroidesMun-pulse')) {
          map.setPaintProperty('centroidesMun-pulse', 'circle-radius', pulseRadius);
          map.setPaintProperty('centroidesMun-pulse', 'circle-opacity', pulseOpacity * 0.5);
        }

        blinkAnimationId.current = requestAnimationFrame(animateComindPulse);
      };
      animateComindPulse(0);

      const handleZoom = () => {
  if (onZoomChange) {
    onZoomChange(map.getZoom());
  }
};
map.on('zoom', handleZoom);
// Emitir zoom inicial
if (onZoomChange) {
  onZoomChange(map.getZoom());
}

      const minimap = new maplibregl.Map({
        container: minimapContainerRef.current as HTMLDivElement,
        style: minimapStyleUrl,
        center: map.getCenter(),
        zoom: map.getZoom() - 3,
        interactive: false,
        attributionControl: false
      });
      minimapRef.current = minimap;

      minimap.on('load', () => {
        minimap.addSource('viewport-bounds', {
          type: 'geojson',
          data: { type: 'Feature', geometry: { type: 'Polygon', coordinates: [] }, properties: {} }
        });
        minimap.addLayer({
          id: 'viewport-bounds-fill',
          type: 'fill',
          source: 'viewport-bounds',
          paint: { 'fill-color': '#9b2247', 'fill-opacity': 0.2 }
        });
        minimap.addLayer({
          id: 'viewport-bounds-outline',
          type: 'line',
          source: 'viewport-bounds',
          paint: { 'line-color': '#9b2247', 'line-width': 2 }
        });
      });

      const syncMaps = () => {
        if (!minimapRef.current) return;
        const mainBounds = map.getBounds();
        const boundsPolygon: Feature<Polygon> = {
          type: 'Feature',
          geometry: {
            type: 'Polygon',
            coordinates: [[
              mainBounds.getSouthWest().toArray(),
              mainBounds.getNorthWest().toArray(),
              mainBounds.getNorthEast().toArray(),
              mainBounds.getSouthEast().toArray(),
              mainBounds.getSouthWest().toArray()
            ]]
          },
          properties: {}
        };
        const source = minimapRef.current.getSource('viewport-bounds') as GeoJSONSource;
        if (source) { source.setData(boundsPolygon); }

        const mainZoom = map.getZoom();
        const minimapZoom = Math.max(0, mainZoom - 3);
        minimapRef.current.setCenter(map.getCenter());
        minimapRef.current.setZoom(minimapZoom);
      };

      map.on('move', syncMaps);
      map.on('zoom', syncMaps);
      syncMaps();

      attachAllTooltipEvents(map);
      setupColoniasClickZoom(map);
      setupMunicipalityClickZoom(map);

      if (!compassAnimId.current) {
        compassAnimId.current = requestAnimationFrame(animateCompass);
      }
    });

    return () => {
      if (animationFrameId.current) cancelAnimationFrame(animationFrameId.current);
      if (blinkAnimationId.current) cancelAnimationFrame(blinkAnimationId.current);
      if (compassAnimId.current) cancelAnimationFrame(compassAnimId.current);
      compassAnimId.current = null;
      if (mapRef.current) { mapRef.current.remove(); mapRef.current = null; }
      if (minimapRef.current) { minimapRef.current.remove(); minimapRef.current = null; }
      maplibregl.removeProtocol('pmtiles');
    };
  }, [apiKey, attachAllTooltipEvents, animateCompass, onZoomChange, setupColoniasClickZoom]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (map.isStyleLoaded()) {
      updateLayerVisibility(map);
    } else {
      map.once('styledata', () => updateLayerVisibility(map));
    }
  }, [layersVisibility, updateLayerVisibility]);

  useEffect(() => {
    if (currentPoints.length === 2) addRouteToMap(currentPoints);
  }, [currentPoints, addRouteToMap]);

  useEffect(() => {
    if (currentLinePoints.length === 2) addLineToMap(currentLinePoints);
  }, [currentLinePoints, addLineToMap]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const addOrUpdateAnimatedPoint = (id: 'start' | 'end', lngLat: LngLat, isLine: boolean = false) => {
      const prefix = isLine ? 'line-' : '';
      const sourceId = `${id}-point-${prefix}current`;
      const pointFeature: Feature<Point> = {
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [lngLat.lng, lngLat.lat] },
        properties: {}
      };
      const color = isLine ? '#ff6b35' : '#009f81';

      if (map.getSource(sourceId)) {
        (map.getSource(sourceId) as GeoJSONSource).setData(pointFeature);
      } else {
        map.addSource(sourceId, { type: 'geojson', data: pointFeature });
        map.addLayer({
          id: `${sourceId}-pulse`,
          type: 'circle',
          source: sourceId,
          paint: { 'circle-radius': 10, 'circle-color': color, 'circle-opacity': 0.8 }
        });
        map.addLayer({
          id: sourceId,
          type: 'circle',
          source: sourceId,
          paint: {
            'circle-radius': 6, 'circle-color': color,
            'circle-stroke-width': 2, 'circle-stroke-color': '#ffffff'
          }
        });
      }
    };

    const handleMapClick = (e: maplibregl.MapMouseEvent) => {
      if (isMeasuring) {
        if (currentPoints.length >= 2) return;
        const newPoint = e.lngLat;
        const pointId = currentPoints.length === 0 ? 'start' : 'end';
        addOrUpdateAnimatedPoint(pointId, newPoint, false);
        setCurrentPoints(prev => [...prev, newPoint]);
      } else if (isMeasuringLine) {
        if (currentLinePoints.length >= 2) return;
        const newPoint = e.lngLat;
        const pointId = currentLinePoints.length === 0 ? 'start' : 'end';
        addOrUpdateAnimatedPoint(pointId, newPoint, true);
        setCurrentLinePoints(prev => [...prev, newPoint]);
      }
    };

    if (isMeasuring || isMeasuringLine) {
      map.getCanvas().style.cursor = 'crosshair';
      map.on('click', handleMapClick);
    }

    return () => {
      if (map.getCanvas()) {
        map.getCanvas().style.cursor = '';
      }
      map.off('click', handleMapClick);
    };
  }, [isMeasuring, isMeasuringLine, currentPoints, currentLinePoints]);

  const controlStackStyle: React.CSSProperties = {
    position: 'absolute', top: '20px', right: '20px', zIndex: 20,
    display: 'flex', flexDirection: 'column', gap: '10px'
  };
  const controlButtonStyle: React.CSSProperties = {
    width: 40, height: 40, borderRadius: 9999, background: '#ffffff',
    border: '1px solid #e5e7eb', padding: 6, boxShadow: '0 6px 16px rgba(0,0,0,0.08)', cursor: 'pointer'
  };
  const buttonIconStyle: React.CSSProperties = { width: 24, height: 24, display: 'block' };

  return (
    <div style={{ position: 'relative', width: '100%', height: '100vh', display: 'flex', flexDirection: 'row', overflow: 'hidden' }}>
      <div style={{ 
        width: splitScreen ? `${splitPosition}%` : '100%', 
        height: '100%', 
        position: 'relative',
        transition: splitScreen ? 'none' : 'all 0.5s cubic-bezier(0.4, 0, 0.2, 1)',
        opacity: splitScreen ? 1 : 1,
        transform: splitScreen ? 'scale(1)' : 'scale(1)'
      }}>
        <div ref={containerRef} style={{ width: '100%', height: '100%' }} />
        
        <div style={{
          position: 'absolute',
          top: 0,
          left: '50%',
          transform: 'translateX(-50%)',
          zIndex: 25,
          background: 'rgba(255, 255, 255, 0.3)',
          backdropFilter: 'blur(8px)',
          borderRadius: 12,
          padding: '2px 2px',
          boxShadow: '0 4px 12px rgba(0,0,0,0.15)',
          width: 200,
          height: 60,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center'
        }}>
          <img
            src={`${process.env.PUBLIC_URL}/logo_SEGOB.png`}
            alt="SEGOB"
            style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }}
          />
        </div>

        <div className="custom-popup-container">
          {routesData.map(route => {
            if (!mapRef.current) return null;
            const screenPoint = mapRef.current.project(route.endPoint);
            return (
              <div
                key={route.id}
                className="custom-route-popup"
                style={{ left: `${screenPoint.x}px`, top: `${screenPoint.y}px` }}
              >
                <strong>Distancia:</strong> {route.distance} km<br/>
                <strong>Tiempo:</strong> {route.duration}
              </div>
            );
          })}
          {linesData.map(line => {
            if (!mapRef.current) return null;
            const screenPoint = mapRef.current.project(line.endPoint);
            return (
              <div
                key={`line-${line.id}`}
                className="custom-route-popup"
                style={{
                  left: `${screenPoint.x}px`,
                  top: `${screenPoint.y}px`,
                  backgroundColor: '#ff6b35',
                  color: '#ffffff'
                }}
              >
                <strong>Distancia:</strong> {line.distance} km<br/>
                <strong>Tipo:</strong> {line.duration}
              </div>
            );
          })}
        </div>

        <div style={controlStackStyle}>
          <button
            className={`map-control-button ${isSatellite ? 'active' : ''}`}
            onClick={toggleSatellite}
            title={isSatellite ? 'Volver a mapa normal' : 'Ver mapa satelital'}
            aria-label="Cambiar vista"
            style={controlButtonStyle}
          >
            <img
              src={isSatellite ? `${process.env.PUBLIC_URL}/satelitec.png` : `${process.env.PUBLIC_URL}/satelitebw.png`}
              alt="Cambiar vista"
              className="button-icon"
              style={buttonIconStyle}
            />
          </button>

          <button
            className={`map-control-button ${isMeasuring ? 'active' : ''}`}
            onClick={toggleMeasurement}
            title={isMeasuring ? 'Terminar medición de ruta' : 'Medir ruta'}
            aria-label="Medir ruta"
            style={controlButtonStyle}
          >
            <img
              src={isMeasuring ? `${process.env.PUBLIC_URL}/rutac.png` : `${process.env.PUBLIC_URL}/rutabw.png`}
              alt="Medir ruta"
              className="button-icon"
              style={buttonIconStyle}
            />
          </button>

          <button
            className={`map-control-button ${isMeasuringLine ? 'active' : ''}`}
            onClick={toggleLineMeasurement}
            title={isMeasuringLine ? 'Terminar medición línea recta' : 'Medir línea recta'}
            aria-label="Medir línea recta"
            style={controlButtonStyle}
          >
            <div
              className="button-icon"
              style={{
                ...buttonIconStyle,
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                fontSize: '16px', fontWeight: 'bold',
                color: isMeasuringLine ? '#007cbf' : '#6c757d'
              }}
            >
              ⟷
            </div>
          </button>

          <button
            className={`map-control-button ${is3D ? 'active' : ''}`}
            onClick={toggle3D}
            title={is3D ? 'Desactivar vista 3D' : 'Activar vista 3D'}
            aria-label="Vista 3D"
            style={controlButtonStyle}
          >
            <img src={get3DIcon(is3D)} alt="Vista 3D" className="button-icon" style={buttonIconStyle}/>
          </button>

          <button
            className="map-control-button compass-btn"
            onClick={resetNorth}
            title="Restaurar norte"
            aria-label="Brújula: restablecer norte"
            style={{ ...controlButtonStyle, padding: 0 }}
          >
            <svg viewBox="0 0 100 100" className="compass-svg" style={{ display: 'block', width: '100%', height: '100%' }}>
              <circle cx="50" cy="50" r="46" fill="#ffffff" stroke="#e5e7eb" strokeWidth="4" />
              <circle cx="50" cy="50" r="42" fill="#f9fafb" stroke="#d1d5db" strokeWidth="1" />
              <text x="50" y="18" textAnchor="middle" fontSize="12" fontFamily="Inter, system-ui" fill="#6b7280">N</text>
              <g style={{ transformOrigin: '50px 50px', transform: `rotate(${-displayBearing}deg)` }}>
                <polygon points="50,12 44,50 56,50" fill="#ef4444" />
                <polygon points="50,88 44,50 56,50" fill="#374151" />
                <circle cx="50" cy="50" r="4" fill="#111827" />
              </g>
            </svg>
          </button>

          <button
            className={`map-control-button ${splitScreen ? 'active' : ''}`}
            onClick={toggleSplitScreen}
            title={splitScreen ? 'Vista simple' : 'Dividir pantalla'}
            aria-label="Dividir pantalla"
            style={controlButtonStyle}
          >
            <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" 
                 stroke={splitScreen ? '#9b2247' : '#6c757d'} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <rect x="3" y="3" width="18" height="18" rx="2"/>
              <line x1="12" y1="3" x2="12" y2="21"/>
            </svg>
          </button>
        </div>

        <div ref={minimapContainerRef} className="minimap-container" />
      </div>
      
      {splitScreen && (
        <>
          <div
            ref={dividerRef}
            onMouseDown={handleMouseDownResize}
            style={{
              width: '8px',
              cursor: 'col-resize',
              background: isResizing ? '#9b2247' : 'transparent',
              position: 'relative',
              zIndex: 30,
              transition: isResizing ? 'none' : 'background 0.2s ease',
              flexShrink: 0
            }}
          >
            <div style={{
              position: 'absolute',
              top: '50%',
              left: '50%',
              transform: 'translate(-50%, -50%)',
              width: '28px',
              height: '50px',
              background: isResizing ? '#9b2247' : '#9ca3af',
              borderRadius: '6px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              boxShadow: '0 3px 10px rgba(0,0,0,0.2)',
              transition: isResizing ? 'none' : 'all 0.2s ease'
            }}>
              <svg width="14" height="14" viewBox="0 0 14 14" fill="white">
                <circle cx="3" cy="7" r="1.5"/>
                <circle cx="7" cy="7" r="1.5"/>
                <circle cx="11" cy="7" r="1.5"/>
              </svg>
            </div>
          </div>
          
          <div style={{ 
            width: `${100 - splitPosition}%`, 
            height: '100%', 
            position: 'relative',
            animation: 'fadeSlideIn 0.5s cubic-bezier(0.4, 0, 0.2, 1)',
            overflow: 'hidden'
          }}>
            <style>{`
              @keyframes fadeSlideIn {
                from {
                  opacity: 0;
                  transform: translateX(50px);
                }
                to {
                  opacity: 1;
                  transform: translateX(0);
                }
              }
            `}</style>
            <iframe
              src={window.location.href}
              style={{ width: '100%', height: '100%', border: 'none' }}
              title="Mapa secundario"
            />         
          </div>
        </>
      )}
    </div>
  );
};

export default Map;