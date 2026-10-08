import React from 'react';

export function PageHeader({title, children}) {
 return <>
  <h1 className="sr-only">{title}</h1>
  {children && <div className="page-actions">{children}</div>}
 </>;
}
