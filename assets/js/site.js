/* Every page: nav that steps aside while you read and returns when you scroll up; copy buttons. */
(() => {
  const nav = document.getElementById('nav');
  let lastY = scrollY, ticking = false;
  function onScroll() {
    ticking = false;
    const y = scrollY, dy = y - lastY;
    if (nav) {
      nav.classList.toggle('solid', y > 8);
      if (y < 120 || dy < -4) nav.classList.remove('hide');
      else if (dy > 4) nav.classList.add('hide');
    }
    lastY = y;
  }
  addEventListener('scroll', () => { if (!ticking) { ticking = true; requestAnimationFrame(onScroll); } }, { passive: true });
  onScroll();
  if (nav) nav.addEventListener('focusin', () => nav.classList.remove('hide'));

  document.querySelectorAll('[data-copy]').forEach(btn => {
    btn.addEventListener('click', async () => {
      const text = btn.getAttribute('data-copy');
      const label = btn.textContent;
      try { await navigator.clipboard.writeText(text); btn.textContent = 'Copied'; }
      catch (e) {
        const target = document.getElementById(btn.getAttribute('data-copy-target') || '');
        if (target) { const r = document.createRange(); r.selectNodeContents(target); const s = getSelection(); s.removeAllRanges(); s.addRange(r); }
        btn.textContent = 'Selected: press Ctrl+C or ⌘C';
      }
      setTimeout(() => { btn.textContent = label; }, 1800);
    });
  });
})();
