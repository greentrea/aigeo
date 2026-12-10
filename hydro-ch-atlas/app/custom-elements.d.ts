import type { DetailedHTMLProps, HTMLAttributes } from 'react';
declare module 'react' { namespace JSX { interface IntrinsicElements { [element: `calcite-${string}`]: DetailedHTMLProps<HTMLAttributes<HTMLElement>, HTMLElement> & {[key:string]:any}; [element: `arcgis-${string}`]: DetailedHTMLProps<HTMLAttributes<HTMLElement>, HTMLElement> & {[key:string]:any}; } } }
