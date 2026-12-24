export default function Hero() {
  return (
    <section className="start-demo">
      <div>
        <p className="eyebrow">The student budget · 8 weeks</p>
        <h1>MyFinance</h1>
        <p>
          Can you cover rent before your first paycheque? Test a move, a late
          deposit or a tighter weekly budget without linking your bank.
        </p>
        <a className="launch" href="/payday/index.html">
          Plan your first paycheque ↗
        </a>
        <p className="more">
          <a href="https://aryansaini.dev/household/">90-day bank demo</a>
          <a href="/terminal/index.html">Paper trading</a>
          <a href="https://github.com/AryanSaini26/MyFinance">GitHub ↗</a>
        </p>
      </div>
      <aside aria-label="Example pay schedule">
        <p className="eyebrow">Before the first deposit · CAD</p>
        <h2>What changes in a week?</h2>
        <dl>
          {[
            ["Starting cash", "$2,100"],
            ["Rent & move-in costs", "−$1,680"],
            ["Two weeks of spending", "−$290"],
            ["Before May 14 pay", "$130"],
            ["If pay arrives May 21", "−$15"],
          ].map(([reason, value]) => (
            <div key={reason}>
              <dt>{reason}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
        <p>
          A third week of spending costs $145. Try your own numbers in the
          planner.
        </p>
      </aside>
    </section>
  );
}
