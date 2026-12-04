// 青逝痕 Tenkinoko 制作
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '../index.css';
import '../desktop/desktop.css';
import '../desktop/lineupWorkshop.css';
import '../components/plazaWidgets.css';
import './plaza.css';
import './plazaTerminalThemes.css';
import '../shared/fontScale.css';
import { initFontScale } from '../shared/fontScale';
import { PlazaApp } from './PlazaApp';

initFontScale();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <PlazaApp />
  </StrictMode>,
);
