import { GROUPS } from "./tools";

/** "One market. Thirteen ways to read it." and the index of the six groups below. */
export function LandingIntro() {
  return (
    <section id="tools" className="lp13-intro" aria-labelledby="lp13-intro-h">
      <div className="lp13-wrap">
        <p className="lp13-kicker rv">The tools</p>
        <h2 id="lp13-intro-h" className="lp13-h2 rv">
          One market. Thirteen ways to read it.
        </h2>
        <p className="lp13-text lp13-intro-text rv">
          Every tool in the terminal&apos;s menu, in the same groups, each drawn below the way the
          terminal draws it. Charts on this page run on demo data.
        </p>
        <ol className="lp13-index rv">
          {GROUPS.map((g, i) => (
            <li key={g.id}>
              <a href={"#" + g.id}>
                <span className="n">{String(i + 1).padStart(2, "0")}</span>
                <b>{g.name}</b>
                <em>{g.tools.join(" · ")}</em>
              </a>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
