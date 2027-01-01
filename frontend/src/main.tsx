import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/m-plus-2';
import '@fontsource/barlow-semi-condensed/600.css';
import './styles.css';
import { App } from './App';

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
