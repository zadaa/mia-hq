// Slide navigation controller for MIA HQ Presentation Deck (CSP-safe external script)
(function () {
  const slides = Array.from(document.querySelectorAll('.slide'));
  let current = 0;

  const counterEl = document.getElementById('slideCounter');
  const progressEl = document.getElementById('progressFill');

  function showSlide(idx) {
    current = Math.max(0, Math.min(slides.length - 1, idx));
    slides.forEach((s, i) => s.classList.toggle('active', i === current));
    const pad = (n) => String(n).padStart(2, '0');
    counterEl.textContent = `${pad(current + 1)} / ${pad(slides.length)}`;
    progressEl.style.width = `${((current + 1) / slides.length) * 100}%`;
    window.location.hash = `slide-${current + 1}`;
  }

  document.getElementById('prevBtn')?.addEventListener('click', () => showSlide(current - 1));
  document.getElementById('nextBtn')?.addEventListener('click', () => showSlide(current + 1));
  document.getElementById('pdfBtn')?.addEventListener('click', () => window.print());
  document.getElementById('fsBtn')?.addEventListener('click', () => {
    if (!document.fullscreenElement) document.documentElement.requestFullscreen?.();
    else document.exitFullscreen?.();
  });

  window.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowRight' || e.key === ' ' || e.key === 'PageDown') {
      e.preventDefault();
      showSlide(current + 1);
    } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
      e.preventDefault();
      showSlide(current - 1);
    } else if (e.key.toLowerCase() === 'f') {
      if (!document.fullscreenElement) document.documentElement.requestFullscreen?.();
      else document.exitFullscreen?.();
    } else if (e.key === 'Home') {
      showSlide(0);
    } else if (e.key === 'End') {
      showSlide(slides.length - 1);
    }
  });

  const hashMatch = window.location.hash.match(/slide-(\d+)/);
  if (hashMatch) showSlide(Number(hashMatch[1]) - 1);
})();
