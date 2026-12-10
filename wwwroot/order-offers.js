(() => {
  const carousel = document.querySelector('[data-order-offers]');
  if (!carousel) return;
  const slides = [...carousel.querySelectorAll('.offer-slide')];
  const dots = [...carousel.querySelectorAll('[data-offer-index]')];
  const toggle = carousel.querySelector('[data-offer-toggle]');
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let index = 0;
  let playing = !reducedMotion.matches;
  let timer;

  const show = (next) => {
    index = (next + slides.length) % slides.length;
    slides.forEach((slide, i) => { slide.hidden = i !== index; });
    dots.forEach((dot, i) => {
      if (i === index) dot.setAttribute('aria-current', 'true');
      else dot.removeAttribute('aria-current');
    });
  };
  const stop = () => { window.clearInterval(timer); timer = undefined; };
  const start = () => {
    stop();
    if (playing && !document.hidden && !carousel.matches(':hover') && !carousel.contains(document.activeElement)) {
      timer = window.setInterval(() => show(index + 1), 1000);
    }
  };
  const updateToggle = () => {
    toggle.textContent = playing ? 'Pause' : 'Play';
    toggle.setAttribute('aria-label', playing ? 'Pause automatic slide rotation' : 'Start automatic slide rotation');
  };
  carousel.querySelector('[data-offer-prev]').addEventListener('click', () => { show(index - 1); start(); });
  carousel.querySelector('[data-offer-next]').addEventListener('click', () => { show(index + 1); start(); });
  dots.forEach((dot, i) => dot.addEventListener('click', () => { show(i); start(); }));
  toggle.addEventListener('click', () => { playing = !playing; updateToggle(); start(); });
  carousel.addEventListener('mouseenter', stop);
  carousel.addEventListener('mouseleave', start);
  carousel.addEventListener('focusin', stop);
  carousel.addEventListener('focusout', () => window.setTimeout(start, 0));
  document.addEventListener('visibilitychange', start);
  reducedMotion.addEventListener('change', (event) => { if (event.matches) { playing = false; updateToggle(); stop(); } });
  updateToggle();
  start();
})();
