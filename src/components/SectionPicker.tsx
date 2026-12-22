import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { hierarchicalSectionItems, sectionColor } from '../lib/folderUi';

export function SectionPicker(props: {
  value: string;
  folders: string[];
  sectionColors: Record<string, string>;
  onChange: (value: string) => void;
  variant: 'breadcrumb' | 'filter';
  includeAll?: boolean;
  ariaLabel: string;
  title?: string;
}) {
  const [open, setOpen] = useState(false);
  const items = useMemo(
    () => hierarchicalSectionItems(props.folders, { includeAll: props.includeAll }),
    [props.folders, props.includeAll],
  );
  const selectedIndex = Math.max(0, items.findIndex((item) => item.value === props.value));
  const [activeIndex, setActiveIndex] = useState(selectedIndex);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const listId = useId();
  const selected = items[selectedIndex] ?? items[0];
  const triggerLabel = selected?.pathLabel ?? 'Sin sección';

  useEffect(() => {
    if (!open) return;
    setActiveIndex(selectedIndex);
    const onPointer = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setOpen(false);
      }
    };
    window.addEventListener('mousedown', onPointer);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onPointer);
      window.removeEventListener('keydown', onKey);
    };
  }, [open, selectedIndex]);

  useEffect(() => {
    if (!open) return;
    const active = listRef.current?.querySelector<HTMLElement>('[data-active="true"]');
    active?.scrollIntoView({ block: 'nearest' });
    listRef.current?.focus();
  }, [open, activeIndex]);

  const choose = (value: string) => {
    props.onChange(value);
    setOpen(false);
  };

  const moveActive = (delta: number) => {
    setActiveIndex((index) => {
      const next = index + delta;
      if (next < 0) return items.length - 1;
      if (next >= items.length) return 0;
      return next;
    });
  };

  const onListKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      moveActive(1);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      moveActive(-1);
    } else if (event.key === 'Home') {
      event.preventDefault();
      setActiveIndex(0);
    } else if (event.key === 'End') {
      event.preventDefault();
      setActiveIndex(items.length - 1);
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      const item = items[activeIndex];
      if (item) choose(item.value);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      setOpen(false);
    }
  };

  const onTriggerKey = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === 'ArrowDown' || event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      setOpen(true);
    }
  };

  return (
    <div
      ref={rootRef}
      className={props.variant === 'breadcrumb' ? 'section-chip note-section-chip' : 'quiet-filter section-filter'}
      style={props.variant === 'breadcrumb' ? { ['--section' as string]: sectionColor(props.value === '*' ? '' : props.value, props.sectionColors) } : undefined}
    >
      <button
        type="button"
        className={props.variant === 'breadcrumb' ? 'section-nav-trigger' : 'quiet-filter-trigger'}
        aria-label={props.ariaLabel}
        title={props.title ?? props.ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        onClick={() => setOpen((value) => !value)}
        onKeyDown={onTriggerKey}
      >
        {props.variant === 'breadcrumb' && <span className="section-dot" />}
        <span className={props.variant === 'breadcrumb' ? 'section-path' : 'quiet-filter-label'}>{triggerLabel}</span>
      </button>
      {open && (
        <div
          ref={listRef}
          id={listId}
          className="section-menu"
          role="listbox"
          tabIndex={-1}
          aria-label={props.ariaLabel}
          aria-activedescendant={`${listId}-${activeIndex}`}
          onKeyDown={onListKey}
        >
          {items.map((item, index) => {
            const checked = item.value === props.value;
            const color = item.value === '*' ? 'var(--muted)' : sectionColor(item.value, props.sectionColors);
            return (
              <button
                key={item.value || 'sin-seccion'}
                id={`${listId}-${index}`}
                type="button"
                role="option"
                aria-selected={checked}
                data-active={index === activeIndex ? 'true' : undefined}
                className={`section-menu-item ${checked ? 'selected' : ''} ${index === activeIndex ? 'active' : ''}`}
                style={{
                  ['--section' as string]: color,
                  paddingLeft: `${0.62 + Math.max(0, item.depth - 1) * 0.72}rem`,
                }}
                onMouseEnter={() => setActiveIndex(index)}
                onClick={() => choose(item.value)}
              >
                {item.value !== '*' && <span className="section-dot" />}
                <span className="section-menu-label">{item.depth > 1 ? item.label : item.pathLabel}</span>
                {checked && <span className="section-menu-check" aria-hidden="true">✓</span>}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
