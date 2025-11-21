import React, { useState, useEffect, useCallback } from 'react';
import InfoBox, { InfoBoxSection } from './components/InfoBox/InfoBox';
import Map from './components/Map/Map';
import './App.css';

const App: React.FC = () => {
  const [currentZoom, setCurrentZoom] = useState<number>(4);
  const [layersVisibility, setLayersVisibility] = useState<Record<string, boolean>>({
    munspriori: true,
    colspriori: false,
    agebspriori: false,
    PresidenciasMunicipales: false,
  });

  const [layersDisabled, setLayersDisabled] = useState<Record<string, boolean>>({
    munspriori: false,
    colspriori: false,
    agebspriori: false,
    PresidenciasMunicipales: false,
  });

  const handleZoomChange = useCallback((zoom: number) => {
    setCurrentZoom(zoom);
  }, []);

  useEffect(() => {
    const newDisabled = {
      munspriori: false,
      colspriori: false,
      agebspriori: false,
      PresidenciasMunicipales: false,
    };

    if (currentZoom < 9) {
      // Zoom bajo: solo municipios
      setLayersVisibility(prev => ({
        ...prev,
        munspriori: true,
        colspriori: false,
        agebspriori: false,
      }));
      
      newDisabled.munspriori = false; 
      newDisabled.colspriori = true; 
      newDisabled.agebspriori = true;
    } else if (currentZoom >= 9 && currentZoom < 11) {
      setLayersVisibility(prev => ({
        ...prev,
        munspriori: false,
        colspriori: true,    
        agebspriori: true,  
      }));
      
      newDisabled.munspriori = true;  
      newDisabled.colspriori = false; 
      newDisabled.agebspriori = false; 
    } else {
      setLayersVisibility(prev => ({
        ...prev,
        munspriori: false,
        colspriori: true,   
        agebspriori: true,  
      }));
      
      newDisabled.munspriori = true;  
      newDisabled.colspriori = false; 
      newDisabled.agebspriori = false;
    }

    setLayersDisabled(newDisabled);
  }, [currentZoom]);

  const handleToggle = (id: string) => {
    if (!layersDisabled[id]) {
      setLayersVisibility(prev => ({
        ...prev,
        [id]: !prev[id],
      }));
    }
  };

  const sections: InfoBoxSection[] = [
    {
      title: 'Áreas de Atención Prioritaria',
      items: [
        { 
          id: 'munspriori', 
          label: 'Municipios', 
          color: '#9b2247', 
          shape: 'circle', 
          switch: true, 
          checked: layersVisibility['munspriori'],
          disabled: layersDisabled['munspriori']
        },
        { 
          id: 'colspriori', 
          label: 'Colonias', 
          color: '#e6d194', 
          shape: 'circle', 
          switch: true, 
          checked: layersVisibility['colspriori'],
          disabled: layersDisabled['colspriori']
        },
        { 
          id: 'agebspriori', 
          label: 'AGEBs', 
          color: '#1e5b4f', 
          shape: 'circle', 
          switch: true, 
          checked: layersVisibility['agebspriori'],
          disabled: layersDisabled['agebspriori']
        },
      ],
    },

    {
      title: 'Presidencias Municipales',
      items: [
        { 
          id: 'PresidenciasMunicipales', 
          label: 'Cabeceras Municipales', 
          color: '#f16514ff', 
          shape: 'circle', 
          switch: true, 
          checked: layersVisibility['PresidenciasMunicipales'],
          disabled: layersDisabled['PresidenciasMunicipales']
        },
      ],
    },
  ];

  return (
    <div className="App">
      <InfoBox
        title="Municipios de Atención Prioritaria - SEGOB 2025"
        sections={sections}
        onToggle={handleToggle}
      />
      <Map 
        layersVisibility={layersVisibility} 
        onZoomChange={handleZoomChange}
      />
    </div>
  );
};

export default App;