// Colonist game-log recorder: paste into the DevTools console on the game page.
//
// Colonist's log is a virtual list: only the ~8 rows currently on screen exist in
// the page, so copying the log at the end of a game only gets the last few lines.
// This script watches the page and keeps a copy of every log row it ever sees,
// keyed by the row's data-index (its position in the whole game log).
//
// It only reads the page; it changes nothing.
//
// Console commands:
//   colonistLog.status()  -> how many rows were captured and any missing indices
//   colonistLog.save()    -> download everything as colonist-log-<time>.html
//   colonistLog.stop()    -> stop recording
//
// Missing rows? Scroll the log up to the top and slowly back down; every row that
// scrolls into view gets captured.

(() => {
  if (window.colonistLog) {
    console.warn('[recorder] already running; use colonistLog.status()');
    return;
  }

  const rows = new Map(); // data-index -> outerHTML of the row

  // Game-log rows contain a feedMessage element. The separate chat panel numbers
  // its own rows from 0, so leave it out to avoid index collisions. Chat lines
  // shown inline in the game log are kept; the parser filters them later.
  function scan() {
    for (const el of document.querySelectorAll('[data-index]')) {
      if (!el.querySelector('[class*="feedMessage"]')) continue;
      if (el.closest('[class*="chatContainer-"]')) continue;
      const index = Number(el.getAttribute('data-index'));
      if (Number.isNaN(index)) continue;
      // Overwrite: if a row was caught mid-render, the later copy is the complete one.
      rows.set(index, el.outerHTML);
    }
  }

  let pending = false;
  const observer = new MutationObserver(() => {
    if (pending) return;
    pending = true;
    setTimeout(() => {
      pending = false;
      scan();
    }, 50);
  });
  observer.observe(document.body, { childList: true, subtree: true, characterData: true });
  const backup = setInterval(scan, 1000); // in case a mutation burst is missed
  scan();

  function missing() {
    if (rows.size === 0) return [];
    const max = Math.max(...rows.keys());
    const gaps = [];
    for (let i = 0; i <= max; i++) if (!rows.has(i)) gaps.push(i);
    return gaps;
  }

  window.colonistLog = {
    status() {
      const gaps = missing();
      const max = rows.size ? Math.max(...rows.keys()) : -1;
      console.log(`[recorder] ${rows.size} rows captured (indices 0..${max}).`,
        gaps.length ? `Missing ${gaps.length}: ${gaps.slice(0, 30).join(', ')}${gaps.length > 30 ? ', ...' : ''}` : 'No gaps.');
      return { captured: rows.size, missing: gaps };
    },
    save() {
      const gaps = missing();
      const body = [...rows.entries()]
        .sort((a, b) => a[0] - b[0])
        .map(([, html]) => html)
        .join('\n');
      const meta = `captured ${new Date().toISOString()}; rows ${rows.size}; missing [${gaps.join(',')}]`;
      const doc = `<!DOCTYPE html>\n<meta charset="utf-8">\n<div class="gameLogDump" data-note="${meta}">\n${body}\n</div>\n`;
      const url = URL.createObjectURL(new Blob([doc], { type: 'text/html' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = `colonist-log-${new Date().toISOString().replace(/[:.]/g, '-')}.html`;
      a.click(); // the link is never added to the page
      setTimeout(() => URL.revokeObjectURL(url), 10000);
      this.status();
    },
    stop() {
      observer.disconnect();
      clearInterval(backup);
      console.log('[recorder] stopped. colonistLog.save() still works.');
    },
  };

  console.log('[recorder] recording. Commands: colonistLog.status(), colonistLog.save(), colonistLog.stop()');
})();
