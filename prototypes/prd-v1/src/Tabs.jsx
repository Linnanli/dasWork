import React, {useId, useRef} from 'react';

// Arrow keys move focus; Enter/Space activates without changing data while browsing tabs.
export function Tabs({items, value, onChange, label, panels}) {
  const prefix = useId();
  const buttons = useRef({});
  const reveal = button => {
    const list = button.parentElement;
    const tabBounds = button.getBoundingClientRect();
    const listBounds = list.getBoundingClientRect();
    if (tabBounds.right > listBounds.right) list.scrollLeft += tabBounds.right - listBounds.right + 1;
    else if (tabBounds.left < listBounds.left) list.scrollLeft += tabBounds.left - listBounds.left - 1;
  };
  const handleKey = (event, index) => {
    let next;
    if (event.key === 'ArrowRight') next = (index + 1) % items.length;
    if (event.key === 'ArrowLeft') next = (index - 1 + items.length) % items.length;
    if (event.key === 'Home') next = 0;
    if (event.key === 'End') next = items.length - 1;
    if (next !== undefined) {
      event.preventDefault();
      const button = buttons.current[items[next][0]];
      button?.focus({preventScroll: true});
      if (button) reveal(button);
    }
  };

  return <div className="settings-tabs">
    <div role="tablist" aria-label={label} className="settings-tab-list">
      {items.map(([id, title], index) => <button
        key={id}
        ref={button => { buttons.current[id] = button; }}
        type="button"
        role="tab"
        id={`${prefix}-tab-${id}`}
        aria-controls={`${prefix}-panel-${id}`}
        aria-selected={value === id}
        tabIndex={value === id ? 0 : -1}
        onKeyDown={event => handleKey(event, index)}
        onClick={event => {
          reveal(event.currentTarget);
          onChange(id);
        }}
      >{title}</button>)}
    </div>
    {items.map(([id]) => <div
      key={id}
      role="tabpanel"
      id={`${prefix}-panel-${id}`}
      aria-labelledby={`${prefix}-tab-${id}`}
      tabIndex={0}
      hidden={value !== id}
      className="settings-tab-panel"
    >{panels[id]}</div>)}
  </div>;
}
