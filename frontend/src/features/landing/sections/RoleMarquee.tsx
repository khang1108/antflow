import { CORE_ROLES } from '../data/landingContent';

const half = Math.ceil(CORE_ROLES.length / 2);
// Each row repeats its half four times so translateX(-50%) loops seamlessly.
const repeatRow = (roles: readonly string[]): string[] => [...roles, ...roles, ...roles, ...roles];
const ROWS: readonly string[][] = [
  repeatRow(CORE_ROLES.slice(0, half)),
  repeatRow(CORE_ROLES.slice(half)),
];

export function RoleMarquee() {
  return (
    <section className="marquee" aria-label="The response team agents">
      <h2>
        On shift: <b>four teams of agents</b>
      </h2>
      <div className="mask">
        {ROWS.map((row, r) => (
          <div className="row" aria-hidden="true" key={r}>
            {row.map((role, i) => (
              <span key={i}>{role}</span>
            ))}
          </div>
        ))}
      </div>
    </section>
  );
}
