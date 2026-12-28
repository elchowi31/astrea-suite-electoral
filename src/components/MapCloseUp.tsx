import React from 'react';
import {ZoomIn} from 'lucide-react';

export function MapCloseUp({onClick}:{onClick:()=>void}){
  return <button type="button" onClick={onClick} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-cyan-600 bg-cyan-950 px-3 py-2 text-xs font-semibold text-cyan-100 hover:bg-cyan-900">
    <ZoomIn size={17} aria-hidden="true"/>Ver de cerca
  </button>;
}
