import React from 'react';
import {createRoot} from 'react-dom/client';
import {nativeDrawPath} from './lib/communityDraws';
import {PublicDrawForm} from './components/PublicDrawForm';
import './sorteos.css';

const id=nativeDrawPath(window.location.pathname);
createRoot(document.getElementById('root')!).render(id?<PublicDrawForm id={id}/>:(
  <main className="mx-auto max-w-lg px-6 py-20 text-center">
    <img src="/regalo.svg" width="80" height="80" className="mx-auto" alt=""/>
    <h1 className="my-4 text-2xl font-bold">Sorteos comunitarios</h1>
    <p>Para inscribirte, abre el enlace completo que compartió la organización del sorteo.</p>
  </main>
));
