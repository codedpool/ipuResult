'use client';
import React, { useState, useRef, useEffect, useId } from "react";

/* Accessible, theme-matched dropdown (listbox). Replaces the native <select>
   so the open menu can carry the Examination Record styling instead of the
   browser's system-rendered option list.

   props:
     value     — current value (string)
     onChange  — (value) => void
     options   — [{ value, label }]
     placeholder, disabled, id, className, buttonClassName
*/
export function Select({
  value,
  onChange,
  options = [],
  placeholder = "Select…",
  disabled = false,
  id,
  className = "",
  buttonClassName = "",
}) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [placement, setPlacement] = useState("bottom"); // 'bottom' | 'top'
  const [maxH, setMaxH] = useState(240);
  const rootRef = useRef(null);
  const btnRef = useRef(null);
  const listRef = useRef(null);
  const autoId = useId();
  const listId = `${id || autoId}-listbox`;

  const selectedIndex = options.findIndex(
    (o) => String(o.value) === String(value)
  );
  const selectedLabel = selectedIndex >= 0 ? options[selectedIndex].label : "";

  // Decide whether to drop down or up based on room in the viewport, and cap the
  // menu height to the space available so it never gets clipped off-screen.
  function computePlacement() {
    const btn = btnRef.current;
    if (!btn || typeof window === "undefined") return;
    const rect = btn.getBoundingClientRect();
    const margin = 8;
    const desired = 240;
    const spaceBelow = window.innerHeight - rect.bottom - margin;
    const spaceAbove = rect.top - margin;
    if (spaceBelow >= desired || spaceBelow >= spaceAbove) {
      setPlacement("bottom");
      setMaxH(Math.max(120, Math.min(desired, spaceBelow)));
    } else {
      setPlacement("top");
      setMaxH(Math.max(120, Math.min(desired, spaceAbove)));
    }
  }

  function openMenu() {
    computePlacement();
    setOpen(true);
  }

  // keep placement correct if the page scrolls or resizes while open
  useEffect(() => {
    if (!open) return;
    function recompute() {
      computePlacement();
    }
    window.addEventListener("resize", recompute);
    window.addEventListener("scroll", recompute, true);
    return () => {
      window.removeEventListener("resize", recompute);
      window.removeEventListener("scroll", recompute, true);
    };
  }, [open]);

  // close on outside pointer / on scroll-away
  useEffect(() => {
    if (!open) return;
    function onDown(e) {
      if (rootRef.current && !rootRef.current.contains(e.target)) setOpen(false);
    }
    document.addEventListener("mousedown", onDown);
    document.addEventListener("touchstart", onDown);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("touchstart", onDown);
    };
  }, [open]);

  // highlight the selected row when the menu opens
  useEffect(() => {
    if (open) setActive(selectedIndex >= 0 ? selectedIndex : 0);
  }, [open, selectedIndex]);

  // keep the highlighted row in view
  useEffect(() => {
    if (!open || active < 0) return;
    listRef.current
      ?.querySelector(`[data-idx="${active}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [active, open]);

  function commit(i) {
    const opt = options[i];
    if (opt) onChange(opt.value);
    setOpen(false);
    btnRef.current?.focus();
  }

  function onKeyDown(e) {
    if (disabled) return;
    if (!open) {
      if (["ArrowDown", "ArrowUp", "Enter", " "].includes(e.key)) {
        e.preventDefault();
        openMenu();
      }
      return;
    }
    switch (e.key) {
      case "Escape":
        e.preventDefault();
        setOpen(false);
        btnRef.current?.focus();
        break;
      case "ArrowDown":
        e.preventDefault();
        setActive((a) => Math.min(options.length - 1, a + 1));
        break;
      case "ArrowUp":
        e.preventDefault();
        setActive((a) => Math.max(0, a - 1));
        break;
      case "Home":
        e.preventDefault();
        setActive(0);
        break;
      case "End":
        e.preventDefault();
        setActive(options.length - 1);
        break;
      case "Enter":
      case " ":
        e.preventDefault();
        commit(active);
        break;
      case "Tab":
        setOpen(false);
        break;
      default:
        break;
    }
  }

  return (
    <div ref={rootRef} className={`relative ${className}`}>
      <button
        ref={btnRef}
        id={id}
        type="button"
        disabled={disabled}
        onClick={() => {
          if (disabled) return;
          open ? setOpen(false) : openMenu();
        }}
        onKeyDown={onKeyDown}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        className={`flex w-full items-center justify-between gap-3 rounded-[2px] border bg-surface px-3 py-2 text-left font-sans text-sm outline-none transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50 ${
          open ? "border-accent" : "border-rule-2 hover:border-accent"
        } ${buttonClassName}`}
      >
        <span className={selectedLabel ? "text-ink" : "text-ink-3"}>
          {selectedLabel || placeholder}
        </span>
        <svg
          width="12"
          height="12"
          viewBox="0 0 12 12"
          fill="none"
          aria-hidden="true"
          className={`shrink-0 text-ink-3 transition-transform duration-200 ${
            open ? "-rotate-180" : ""
          }`}
        >
          <path
            d="M2.5 4.5L6 8l3.5-3.5"
            stroke="currentColor"
            strokeWidth="1.25"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </button>

      {open && (
        <ul
          ref={listRef}
          id={listId}
          role="listbox"
          tabIndex={-1}
          aria-activedescendant={active >= 0 ? `${listId}-opt-${active}` : undefined}
          style={{ maxHeight: maxH }}
          className={`absolute left-0 right-0 z-30 overflow-auto rounded-[2px] border border-rule-2 bg-surface py-1 ${
            placement === "top"
              ? "bottom-full mb-1 shadow-[0_-12px_32px_-16px_rgba(27,26,22,0.4)]"
              : "top-full mt-1 shadow-[0_12px_32px_-16px_rgba(27,26,22,0.4)]"
          }`}
        >
          {options.length === 0 && (
            <li className="px-3 py-2 font-sans text-sm text-ink-3">
              No options
            </li>
          )}
          {options.map((o, i) => {
            const isSelected = i === selectedIndex;
            const isActive = i === active;
            return (
              <li
                key={o.value}
                id={`${listId}-opt-${i}`}
                data-idx={i}
                role="option"
                aria-selected={isSelected}
                onMouseEnter={() => setActive(i)}
                onClick={() => commit(i)}
                className={`flex cursor-pointer items-center justify-between gap-3 px-3 py-1.5 font-sans text-sm transition-colors ${
                  isActive ? "bg-accent/10 text-accent" : "text-ink"
                }`}
              >
                <span className={isSelected ? "font-medium" : ""}>{o.label}</span>
                {isSelected && (
                  <svg
                    width="13"
                    height="13"
                    viewBox="0 0 14 14"
                    fill="none"
                    aria-hidden="true"
                    className="shrink-0 text-accent"
                  >
                    <path
                      d="M11.5 4L5.75 9.75 2.5 6.5"
                      stroke="currentColor"
                      strokeWidth="1.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
