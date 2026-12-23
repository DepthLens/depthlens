// Framework-free mounts for the plans timeline and the closing candle countdown. Each returns a cleanup.

const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Plans: the day cells of each plan fill in, one day at a time, when the section comes into view. */
export function mountPlans(root: HTMLElement): () => void {
  if (reducedMotion() || typeof IntersectionObserver === "undefined") {
    root.classList.add("is-in");
    return () => {};
  }
  const io = new IntersectionObserver(
    (en) => {
      if (en.some((x) => x.isIntersecting)) {
        root.classList.add("is-in");
        io.disconnect();
      }
    },
    { threshold: 0.25 },
  );
  io.observe(root);
  return () => io.disconnect();
}

/** Closing block: a 1-minute candle that grows with the real clock and a countdown to the next one. */
export function mountClose(root: HTMLElement): () => void {
  const bar = root.querySelector<HTMLElement>("[data-lp-grow]");
  const num = root.querySelector<HTMLElement>("[data-lp-countdown]");
  if (!bar || !num) return () => {};
  if (reducedMotion()) {
    root.classList.add("is-still");
    return () => {};
  }
  let timer = 0;
  const tick = () => {
    const d = new Date();
    const s = d.getSeconds() + d.getMilliseconds() / 1000;
    const left = Math.max(1, Math.ceil(60 - s));
    num.textContent = "0:" + String(left === 60 ? 0 : left).padStart(2, "0");
    bar.style.transform = "scaleY(" + Math.max(0.02, s / 60).toFixed(3) + ")";
    bar.classList.toggle("is-new", s < 1);
  };
  const run = () => {
    if (timer) return;
    tick();
    timer = window.setInterval(tick, 1000);
  };
  const halt = () => {
    if (timer) window.clearInterval(timer);
    timer = 0;
  };
  const io =
    typeof IntersectionObserver !== "undefined"
      ? new IntersectionObserver((en) => (en.some((x) => x.isIntersecting) ? run() : halt()))
      : null;
  if (io) io.observe(root);
  else run();
  return () => {
    halt();
    io?.disconnect();
  };
}
