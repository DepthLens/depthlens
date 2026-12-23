import { MORE_TOOLS } from "./tools";

/** Five more tools on the same chart, each with a small still drawing. */
export function LandingMore() {
  return (
    <section id="more" className="lp12-more" aria-labelledby="lp12-more-h">
      <div className="lp12-wrap">
        <div className="rv">
          <p className="lp12-kicker">Also in the terminal</p>
          <h2 id="lp12-more-h" className="lp12-h2">
            Five more tools on the same chart.
          </h2>
        </div>
        <ul className="lp12-more-list rv">
          {MORE_TOOLS.map((t) => (
            <li key={t.kind}>
              <figure className="lp12-tool-fig">
                <canvas
                  className="lp12-chart"
                  data-chart="mini"
                  data-kind={t.kind}
                  aria-hidden="true"
                />
              </figure>
              <div className="lp12-tool-txt">
                <b>{t.name}</b>
                <span>{t.text}</span>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
