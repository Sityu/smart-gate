import { Menu } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import type { ReactNode } from 'react';

export function AccountMenu({
  name,
  children,
}: {
  name: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  useEffect(() => {
    if (!open) return;
    function dismissOutside(event: PointerEvent) {
      if (
        event.target instanceof Node &&
        !menuRef.current?.contains(event.target)
      )
        setOpen(false);
    }
    function dismissOnEscape(event: KeyboardEvent) {
      if (event.key !== 'Escape') return;
      const focusInside = menuRef.current?.contains(document.activeElement);
      setOpen(false);
      if (focusInside) triggerRef.current?.focus();
    }
    document.addEventListener('pointerdown', dismissOutside);
    document.addEventListener('keydown', dismissOnEscape);
    return () => {
      document.removeEventListener('pointerdown', dismissOutside);
      document.removeEventListener('keydown', dismissOnEscape);
    };
  }, [open]);
  return (
    <div className="account-menu" ref={menuRef}>
      <button
        className="account-menu-toggle"
        type="button"
        aria-label="Account menu"
        title="Account menu"
        aria-expanded={open}
        aria-controls={panelId}
        ref={triggerRef}
        onClick={() => setOpen(!open)}
      >
        <Menu size={24} aria-hidden="true" />
      </button>
      {open && (
        <div
          id={panelId}
          className="account-menu-panel"
          role="group"
          aria-label="Account actions"
        >
          <p className="account-menu-name">{name}</p>
          {children}
        </div>
      )}
    </div>
  );
}
