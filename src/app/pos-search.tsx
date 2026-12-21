import React from 'react';
import {Search} from 'lucide-react';
export function PosSearch({value,change,placeholder}:{value:string;change:(s:string)=>void;placeholder:string}){
  return <div className="pos-search"><Search size={20}/><input aria-label={placeholder} type="search" placeholder={placeholder}
    value={value} onChange={e=>change(e.target.value)}/></div>;
}

