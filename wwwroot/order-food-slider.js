(() => {
  const slider = document.querySelector("[data-order-food-slider]");
  if (!slider) return;
  const slides = [...slider.querySelectorAll(".order-food-slide")];
  const controls = slider.querySelector(".order-food-controls");
  const previous = slider.querySelector("[data-food-prev]");
  const next = slider.querySelector("[data-food-next]");
  const toggle = slider.querySelector("[data-food-toggle]");
  const position = slider.querySelector("[data-food-position]");
  if (slides.length < 2 || !controls || !previous || !next || !toggle || !position) return;

  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  let index = 0;
  let playing = !reducedMotion.matches;
  let timer;
  const stop = () => { window.clearInterval(timer); timer = undefined; };
  const show = (nextIndex, announce = false) => {
    index = (nextIndex + slides.length) % slides.length;
    slides.forEach((slide, slideIndex) => { slide.hidden = slideIndex !== index; });
    position.setAttribute("aria-live", announce ? "polite" : "off");
    position.textContent = `${index + 1} / ${slides.length}`;
  };
  const start = () => {
    stop();
    if (playing && !document.hidden && !slider.matches(":hover") && !slider.contains(document.activeElement)) {
      timer = window.setInterval(() => show(index + 1), 5000);
    }
  };
  const updateToggle = () => {
    toggle.textContent = playing ? "Pause" : "Play";
    toggle.setAttribute("aria-label", playing ? "Pause food photos" : "Play food photos");
  };
  previous.addEventListener("click", () => { show(index - 1, true); start(); });
  next.addEventListener("click", () => { show(index + 1, true); start(); });
  toggle.addEventListener("click", () => { playing = !playing; updateToggle(); start(); });
  slider.addEventListener("mouseenter", stop);
  slider.addEventListener("mouseleave", start);
  slider.addEventListener("focusin", stop);
  slider.addEventListener("focusout", (event) => { if (!slider.contains(event.relatedTarget)) start(); });
  document.addEventListener("visibilitychange", start);
  reducedMotion.addEventListener("change", (event) => { if (event.matches) { playing = false; updateToggle(); stop(); } });
  controls.hidden = false;
  updateToggle();
  show(0);
  start();
})();
