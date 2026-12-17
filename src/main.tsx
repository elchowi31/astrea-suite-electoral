import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import {nativeDrawPath} from './lib/communityDraws';
import {PublicDrawForm} from './components/PublicDrawForm';
import { DevicePersistenceBoundary } from './components/DevicePersistence';
import './index.css';
import './lib/offlineRegistry';

const drawId=nativeDrawPath(window.location.pathname);
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {drawId?<PublicDrawForm id={drawId}/>:<DevicePersistenceBoundary><App /></DevicePersistenceBoundary>}
  </StrictMode>,
);
