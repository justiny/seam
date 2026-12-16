export function PilotNav({ sample = false }: { sample?: boolean }) {
  return (
    <header>
      <div className="wrap line pilot">
        <strong>Seam</strong>
        <span>{sample ? "Fictional example" : "Carbon pilot · Fictional data"}</span>
        <nav aria-label="Decision pilot">
          {[
            ["/pilot/", "1. Review"],
            ["/pilot/compare/", "2. Compare responses"],
            ["/pilot/follow-through/", "3. Follow-through"],
            ["/", "Seam demo"],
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
