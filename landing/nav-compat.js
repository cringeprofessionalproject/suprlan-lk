/* =========================================================
   Suprlan LK — Accessible "Совместимость ▾" Popover Dropdown
   ========================================================= */

if (!Object.hasOwn(HTMLElement.prototype, 'popover')) {
    import('https://unpkg.com/@oddbird/popover-polyfill@latest/dist/popover.min.js').catch(() => {});
}

document.addEventListener('DOMContentLoaded', () => {
    const wrap = document.querySelector('.nav-compat-wrap');
    if (!wrap) return;

    const trigger = wrap.querySelector('.nav-compat-trigger');
    const submenu = wrap.querySelector('.nav-compat-dropdown');
    if (!trigger || !submenu) return;

    // Highlight active page inside dropdown & on parent trigger
    const path = window.location.pathname.split('/').pop() || 'index.html';
    submenu.querySelectorAll('a.nav-drop-link').forEach((link) => {
        const href = link.getAttribute('href');
        if (href === path) {
            link.setAttribute('aria-current', 'page');
            trigger.classList.add('is-current');
        }
    });

    let hoverPreview = false;

    function positionFallback() {
        if (CSS.supports('position-area', 'block-end')) return;
        const tr = trigger.getBoundingClientRect();
        const sr = submenu.getBoundingClientRect();
        const w = sr.width || 320;
        const h = sr.height || 130;
        let top = tr.bottom + 8;
        if (top + h > window.innerHeight - 8) {
            top = Math.max(8, tr.top - h - 8);
        }
        const left = Math.min(Math.max(8, tr.left), Math.max(8, window.innerWidth - w - 8));
        submenu.style.top = `${top}px`;
        submenu.style.left = `${left}px`;
    }

    submenu.addEventListener('toggle', (ev) => {
        const open = ev.newState === 'open';
        trigger.setAttribute('aria-expanded', String(open));
        if (open) {
            positionFallback();
        } else {
            hoverPreview = false;
        }
    });

    // Desktop hover preview (never on touch or keyboard focus)
    const canHover = window.matchMedia('(hover: hover)');
    wrap.addEventListener('pointerenter', (ev) => {
        if (!canHover.matches || ev.pointerType === 'touch') return;
        if (!submenu.matches(':popover-open')) {
            hoverPreview = true;
            try {
                submenu.showPopover({ source: trigger });
            } catch {
                submenu.showPopover?.();
            }
        }
    });

    wrap.addEventListener('pointerleave', (ev) => {
        if (!canHover.matches || ev.pointerType === 'touch') return;
        if (hoverPreview && submenu.matches(':popover-open')) {
            hoverPreview = false;
            submenu.hidePopover?.();
        }
    });

    // Clicking trigger while hover-previewed pins it open instead of closing
    trigger.addEventListener('click', (ev) => {
        if (hoverPreview && submenu.matches(':popover-open')) {
            hoverPreview = false;
            ev.preventDefault();
        }
    });

    // Close when keyboard Tab leaves the whole nav-compat-wrap
    wrap.addEventListener('focusout', (ev) => {
        if (ev.relatedTarget && !wrap.contains(ev.relatedTarget) && submenu.matches(':popover-open')) {
            submenu.hidePopover?.();
        }
    });

    window.addEventListener('resize', () => {
        if (submenu.matches(':popover-open')) positionFallback();
    });
});
