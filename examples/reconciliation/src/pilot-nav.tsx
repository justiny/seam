export function PilotNav({ sample = false }: { sample?: boolean }) {
  return (
    <header>
      <div className="wrap line pilot">
        <strong>Seam</strong>
        <span>{sample ? "Fictional example" : "Carbon pilot · Fictional data"}</span>
        <nav aria-label="Decision pilot">
          {[
            ["/", "1. Review"],
            ["/compare/", "2. Compare responses"],
            ["/follow-through/", "3. Follow-through"],
            ["/checkout/", "Checkout demo"],
          ].map(([href, label]) =>
            location.pathname === href ? (
              <b aria-current="page" key={href}>
                {label}
              </b>
            ) : (
              <a key={href} href={href} target="_blank" rel="noreferrer">
                {label}
              </a>
            ),
          )}
        </nav>
      </div>
    </header>
  );
}
