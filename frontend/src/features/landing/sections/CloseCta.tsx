import { REPO_URL } from '../data/landingContent';

export function CloseCta() {
  return (
    <section className="close">
      <div className="wrap center">
        <h2 className="h2">
          Shrink the window <span className="silver">to minutes.</span>
        </h2>
        <p className="lede" style={{ maxWidth: '44ch' }}>
          AntFlow is open source. Point it at one repository and read the incident record it writes.
        </p>
        <div className="actions">
          <a className="btn btn-main" href={REPO_URL}>
            Get the code
          </a>
          <a className="btn btn-line" href="#contact">
            Contact the team
          </a>
        </div>
      </div>
    </section>
  );
}
