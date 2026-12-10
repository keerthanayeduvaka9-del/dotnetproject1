(() => {
  const carouselSelector = "[data-restaurant-carousel], [data-home-promo-carousel]";
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

  document.querySelectorAll(carouselSelector).forEach((carousel) => {
    const slides = [...carousel.querySelectorAll(".restaurant-slide, .home-promo-slide")];
    if (slides.length < 2) return;

    const scope = carousel.closest(".home-promo") || carousel.closest(".restaurant-hero") || carousel.parentElement;
    const isHomePromo = carousel.matches("[data-home-promo-carousel]");
    const autoAdvanceDelay = 2000;
    const dots = scope ? [...scope.querySelectorAll("[data-carousel-dot]")] : [];
    const previousButton = scope?.querySelector("[data-carousel-previous]");
    const nextButton = scope?.querySelector("[data-carousel-next]");
    let activeIndex = slides.findIndex((slide) => slide.classList.contains("is-active"));
    let timer;

    if (activeIndex < 0) activeIndex = 0;

    const showSlide = (index) => {
      activeIndex = (index + slides.length) % slides.length;
      slides.forEach((slide, slideIndex) => {
        slide.classList.toggle("is-active", slideIndex === activeIndex);
      });
      dots.forEach((dot, dotIndex) => {
        const isActive = dotIndex === activeIndex;
        dot.classList.toggle("is-active", isActive);
        dot.setAttribute("aria-current", String(isActive));
      });
    };

    const stopAutoAdvance = () => {
      if (!timer) return;
      window.clearInterval(timer);
      timer = undefined;
    };

    const startAutoAdvance = () => {
      if ((!isHomePromo && (reducedMotion.matches || scope?.contains(document.activeElement))) || timer) return;
      timer = window.setInterval(() => {
        if (!document.hidden) showSlide(activeIndex + 1);
      }, autoAdvanceDelay);
    };

    dots.forEach((dot, index) => {
      dot.addEventListener("click", () => {
        showSlide(index);
        stopAutoAdvance();
        startAutoAdvance();
      });
    });

    previousButton?.addEventListener("click", () => {
      showSlide(activeIndex - 1);
      stopAutoAdvance();
      startAutoAdvance();
    });

    nextButton?.addEventListener("click", () => {
      showSlide(activeIndex + 1);
      stopAutoAdvance();
      startAutoAdvance();
    });

    if (scope && !isHomePromo) {
      scope.addEventListener("focusin", stopAutoAdvance);
      scope.addEventListener("focusout", (event) => {
        if (!scope.contains(event.relatedTarget)) startAutoAdvance();
      });
    }

    showSlide(activeIndex);
    startAutoAdvance();
  });
})();
