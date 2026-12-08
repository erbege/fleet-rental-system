import { useLayoutEffect } from 'react';

const processTables = () => {
  document.querySelectorAll<HTMLTableElement>('table.card-table').forEach((table) => {
    const headers = Array.from(table.querySelectorAll('thead th')).map((th) =>
      th.textContent?.replace(/\s+/g, ' ').trim() ?? ''
    );

    table.querySelectorAll('tbody tr').forEach((row) => {
      row.querySelectorAll<HTMLTableCellElement>('td').forEach((cell, index) => {
        if (cell.hasAttribute('colspan')) return;
        cell.setAttribute('data-label', headers[index] ?? '');
      });
    });
  });
};

export function MobileTableCards() {
  useLayoutEffect(() => {
    let frame = 0;

    const schedule = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        processTables();
      });
    };

    processTables();

    const observer = new MutationObserver(schedule);
    observer.observe(document.body, { childList: true, subtree: true });

    return () => {
      observer.disconnect();
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, []);

  return null;
}