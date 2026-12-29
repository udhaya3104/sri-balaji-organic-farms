import React, {useEffect, useRef, useState} from 'react';
import {ChevronDown, X, ClipboardList, ReceiptText, Package, Truck, LogOut} from 'lucide-react';
import {navigation, shownIn, type resolveRoute} from './navigation';
import {initials, type RecordData} from './types';

const posIcons = {'pos/orders':ClipboardList, 'pos/billing':ReceiptText, 'pos/products':Package, 'pos/deliveries':Truck};
function posIcon(path:string){
  const Icon=posIcons[path];
  return Icon && <Icon className="pos-sub-icon" size={20} aria-hidden/>;
}

type SidebarProps = {
  route: ReturnType<typeof resolveRoute>;
  name: string;
  boot: {user:RecordData; users:RecordData[]; permissions:string[]; demo:boolean; tenant?:{kind:string;name:string;viewing?:boolean}} | null;
  open: boolean;
  close: () => void;
  navigate: (target:string) => void;
  switchUser: (id:string) => void;
  signOut: () => void;
  /** Numbers shown beside menu items, such as stock requests waiting at Head Office. */
  counts?: Record<string,number>;
};

export function Sidebar({route, name, boot, open, close, navigate, switchUser, signOut, counts={}}: SidebarProps) {
  const {group, active} = route;
  const parent = group.direct ? null : group.title;
  const [expanded, setExpanded] = useState(parent);
  const sidebar = useRef<HTMLElement>(null);
  const current = useRef<HTMLAnchorElement>(null);
  const user = boot?.user;

  useEffect(() => {
    // Restore the route's parent on history changes and when reopening the drawer.
    setExpanded(parent);
  }, [route, open, parent]);

  useEffect(() => {
    const breakpoint = window.matchMedia('(max-width: 1100px)');
    const onResize = () => { if (!breakpoint.matches) close() };
    if (!open) return;
    const previous = document.activeElement;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    sidebar.current?.querySelector<HTMLButtonElement>('.nav-close')?.focus();
    breakpoint.addEventListener('change', onResize);
    return () => {
      breakpoint.removeEventListener('change', onResize);
      document.body.style.overflow = overflow;
      if (previous instanceof HTMLElement) previous.focus({preventScroll:true});
    };
  }, [open]);

  useEffect(() => {
    // When switching between long lists, the newly opened row can move above
    // the scroll area as the previous list collapses.
    const timer = window.setTimeout(() => {
      const row = sidebar.current?.querySelector('button[aria-expanded=true]');
      const target = expanded === parent ? current.current : row?.nextElementSibling?.querySelector('a');
      target?.scrollIntoView({block:'nearest'});
      if (expanded !== parent) row?.scrollIntoView({block:'nearest'});
    }, 190);
    return () => window.clearTimeout(timer);
  }, [expanded, parent, active, user?.id, open]);

  function follow(e:React.MouseEvent, path:string) {
    if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey || e.button !== 0) return;
    e.preventDefault();
    navigate(path);
  }

  return <>
    <aside id="workspace-navigation" ref={sidebar} className={'sidebar '+(open?'mobile-open':'')}
      role={open?'dialog':undefined} aria-modal={open || undefined} aria-label="Workspace navigation">
      <div className="nav-brand">
        <a className="brand" href="/dashboard" onClick={e=>follow(e,'dashboard')}>
          <img src="/farm/logo.jpg" alt="Sai Balaji Organic Farms"/>
          <span><b>{name.replace(/organic farms/i,'').trim().toUpperCase()}</b>
            <strong>ORGANIC FARMS</strong>{boot?.tenant?.kind==='franchise'?<small className="nav-branch">{boot.tenant.name} franchise</small>:<small>Fresh Eggs. Healthier Tomorrow.</small>}
          </span>
        </a>
        <button className="nav-close" aria-label="Close navigation" onClick={close}><X size={20}/></button>
      </div>
      <nav className="module-nav" aria-label="Main navigation">
        {navigation.map(module => {
          const items = module.items.filter(item => boot?.permissions.includes(item.page) && shownIn(item, boot?.tenant?.kind));
          if (!items.length) return null;
          const Icon = module.icon;
          const selected = module === group;
          const opened = expanded === module.title;
          const id = 'nav-' + module.items[0].path.split('/')[0];
          const here = items.reduce((n, item) => n + (counts[item.path] || 0), 0);
          const label = <><Icon size={19} strokeWidth={1.7} aria-hidden/><span>{module.title}</span>{here > 0 && !opened && <b className="nav-count">{here}</b>}</>;
          const row = 'module-row' + (selected?' active':'');
          if (module.direct) return <a key={id} className={row} ref={selected?current:null}
            href={'/'+items[0].path} aria-current={selected?'page':undefined}
            onClick={e=>follow(e,items[0].path)}>{label}</a>;
          return <div key={id} className="module-group">
            <button className={row} aria-expanded={opened} aria-controls={id}
              onClick={()=>setExpanded(opened?null:module.title)}>
              {label}<ChevronDown className="module-chevron" size={16} aria-hidden/>
            </button>
            <div id={id} className="module-children" inert={!opened} aria-hidden={!opened}>
              <div>{items.map(item => <a key={item.path} href={'/'+item.path}
                ref={item===active?current:null} aria-current={item===active?'page':undefined}
                onClick={e=>follow(e,item.path)}>{posIcon(item.path)}{item.title}{counts[item.path]>0&&<b className="nav-count" aria-label={counts[item.path]+' waiting'}>{counts[item.path]}</b>}</a>)}</div>
            </div>
          </div>
        })}
      </nav>
      {user && <div className="nav-profile">
        <span className="nav-initials" aria-hidden>{initials(user.name)}</span>
        <div><b>{user.name}</b><small>{user.role}</small></div>
        {boot?.demo && <><ChevronDown size={16} aria-hidden/>
          <select aria-label="Mobile demo role" value={user.id} onChange={e=>switchUser(e.target.value)}>
            {boot.users.map(u=><option key={u.id} value={u.id}>{u.name} · {u.role}</option>)}
          </select></>}
        {!boot?.demo && <button className="nav-signout" aria-label="Sign out" title="Sign out" onClick={signOut}><LogOut size={18}/></button>}
      </div>}
    </aside>
    {open && <div className="mobile-menu-shade" aria-hidden onClick={close}/>}
  </>;
}
