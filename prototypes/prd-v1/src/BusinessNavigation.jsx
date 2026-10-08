import React, {useEffect, useRef, useState} from 'react';
import {
  Activity, ChartColumnIncreasing, Check, ChevronDown, Gauge, Layers,
  Monitor, PackageCheck, ScanSearch, Settings2, Share2, ShieldCheck, UsersRound,
} from 'lucide-react';

const pageIcons = {
  A01: Gauge,
  A02: UsersRound,
  A04: Share2,
  A05: ChartColumnIncreasing,
  A06: Layers,
  A07: PackageCheck,
  A08: ShieldCheck,
  A09: Activity,
  A10: ScanSearch,
  A11: ShieldCheck,
  A12: Monitor,
  A13: ScanSearch,
  A14: Settings2,
};
const panelWidth = 300;

export function BusinessNavigation({groups, activeGroup, currentPage, onNavigate}) {
  const [openGroup, setOpenGroup] = useState(null);
  const [panelLeft, setPanelLeft] = useState(0);
  const root = useRef(null);
  const groupElements = useRef({});
  const closeTimer = useRef(null);

  useEffect(() => {
    const closeOutside = event => {
      if (!root.current?.contains(event.target)) {
        window.clearTimeout(closeTimer.current);
        setOpenGroup(null);
      }
    };
    const close = () => {
      window.clearTimeout(closeTimer.current);
      setOpenGroup(null);
    };
    document.addEventListener('pointerdown', closeOutside);
    window.addEventListener('resize', close);
    return () => {
      document.removeEventListener('pointerdown', closeOutside);
      window.removeEventListener('resize', close);
      window.clearTimeout(closeTimer.current);
    };
  }, []);

  const open = index => {
    window.clearTimeout(closeTimer.current);
    const left = groupElements.current[index].getBoundingClientRect().left;
    const width = Math.min(panelWidth, window.innerWidth - 32);
    setPanelLeft(Math.max(16 - left, Math.min(0, window.innerWidth - 16 - left - width)));
    setOpenGroup(index);
  };

  const handleKey = (event, index) => {
    const group = groupElements.current[index];
    const trigger = group.querySelector('.business-nav-trigger');
    if (event.key === 'Escape') {
      event.preventDefault();
      setOpenGroup(null);
      trigger.focus();
    } else if (event.target === trigger && ['ArrowDown', 'ArrowUp'].includes(event.key)) {
      event.preventDefault();
      open(index);
      requestAnimationFrame(() => {
        const buttons = group.querySelectorAll('.business-nav-panel button');
        buttons[event.key === 'ArrowUp' ? buttons.length - 1 : 0]?.focus();
      });
    }
  };

  return <nav ref={root} className="business-navigation" aria-label="业务导航" style={{'--business-panel-width': panelWidth + 'px'}}>
    {groups.map(({name, pages, index, directPage}) => directPage ? <div key={name} className="business-nav-group">
      <button
        type="button"
        className={'business-nav-trigger ' + (activeGroup === index ? 'active' : '')}
        aria-current={currentPage === directPage ? 'page' : undefined}
        onPointerEnter={() => { window.clearTimeout(closeTimer.current); setOpenGroup(null); }}
        onFocus={() => { window.clearTimeout(closeTimer.current); setOpenGroup(null); }}
        onClick={() => { setOpenGroup(null); onNavigate(directPage, index); }}
      >{name}</button>
    </div> : <div
      key={name}
      ref={element => { groupElements.current[index] = element; }}
      className="business-nav-group"
      onPointerEnter={event => { if (event.pointerType === 'mouse') open(index); }}
      onPointerLeave={event => {
        if (event.pointerType === 'mouse') {
          window.clearTimeout(closeTimer.current);
          closeTimer.current = window.setTimeout(() => setOpenGroup(null), 120);
        }
      }}
      onFocus={event => { if (!event.currentTarget.contains(event.relatedTarget)) open(index); }}
      onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setOpenGroup(null); }}
      onKeyDown={event => handleKey(event, index)}
    >
      <button
        type="button"
        className={'business-nav-trigger ' + (activeGroup === index ? 'active' : '')}
        aria-expanded={openGroup === index}
        aria-controls={'business-nav-' + index}
        onClick={() => open(index)}
      >{name}<ChevronDown className="business-nav-chevron" size={14} strokeWidth={1.8} aria-hidden="true" /></button>
      <div
        id={'business-nav-' + index}
        className="business-nav-panel"
        aria-label={name + '二级页面'}
        hidden={openGroup !== index}
        style={{left: openGroup === index ? panelLeft : 0}}
      >
        <div className="business-nav-surface">
          {pages.map(([page, label]) => {
            const Icon = pageIcons[page];
            return <button
              type="button"
              key={page}
              aria-current={currentPage === page ? 'page' : undefined}
              onClick={() => { setOpenGroup(null); onNavigate(page, index); }}
            >
              {Icon && <Icon className="business-nav-icon" size={20} strokeWidth={1.6} aria-hidden="true" />}
              <span className="business-nav-label">{label}</span>
              {currentPage === page && <Check className="business-nav-check" size={16} strokeWidth={1.8} aria-hidden="true" />}
            </button>;
          })}
        </div>
      </div>
    </div>)}
  </nav>;
}
