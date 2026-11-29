import { hideBrokenImage } from '../data/hideBrokenImage';
import { BENCHMARK_REPORT_URL, MARK_SRC, REPO_URL, repoDoc } from '../data/landingContent';

const FOOTER_COLUMNS: readonly { title: string; links: readonly { href: string; label: string }[] }[] = [
  {
    title: 'Product',
    links: [
      { href: '#product', label: '3D Virtual Office' },
      { href: '#how', label: 'How it works' },
      { href: '#meet', label: 'Incident flow' },
      { href: '#bench', label: 'Benchmarks' },
      { href: '#graph', label: 'Fleet graph' },
    ],
  },
  {
    title: 'Docs',
    links: [
      { href: repoDoc('docs/SYSTEM_GUIDE.md'), label: 'System guide' },
      { href: repoDoc('docs/architecture.md'), label: 'Architecture decisions' },
      { href: BENCHMARK_REPORT_URL, label: 'Benchmark report' },
      { href: repoDoc('docs/momo_shieldops_spec.md'), label: 'Product spec' },
    ],
  },
  {
    title: 'Project',
    links: [
      { href: REPO_URL, label: 'Source code' },
      { href: `${REPO_URL}/issues`, label: 'Issues' },
      { href: repoDoc('LICENSE'), label: 'AGPL-3.0 licence' },
      { href: repoDoc('NOTICE'), label: 'Notice and trademarks' },
    ],
  },
];

export function ContactFooter() {
  return (
    <>
      <section className="contact" id="contact" aria-labelledby="contactTitle">
        <div className="wrap">
          <div className="cbox">
            <div className="l">
              <div>
                <p className="pill">Contact</p>
                <h2 id="contactTitle" style={{ marginTop: 22 }}>
                  Talk to the people <span className="silver">who built it.</span>
                </h2>
                <p className="lede" style={{ marginTop: 20, maxWidth: '40ch' }}>
                  Questions about running AntFlow on your repositories, a commercial licence, or the
                  benchmark method. Open an issue and the maintainers will reply there.
                </p>
              </div>
              <div className="actions" style={{ justifyContent: 'flex-start' }}>
                <a className="btn btn-main" href={`${REPO_URL}/issues/new`}>
                  Open an issue
                </a>
                <a className="btn btn-line" href="https://github.com/khang1108">
                  Message on GitHub
                </a>
              </div>
            </div>
            <dl className="r">
              <div className="ci-row">
                <dt>Maintainers</dt>
                <dd>
                  <a href="https://github.com/khang1108">Phuc-Khang Nguyen</a> and{' '}
                  <a href="https://github.com/huylhn1810">Nguyen-Huy Le-Huu</a>
                </dd>
              </div>
              <div className="ci-row">
                <dt>Licence</dt>
                <dd>
                  <b>AGPL-3.0-only</b> for open-source use. A <b>commercial licence</b> is available
                  from the copyright holder for proprietary or SaaS use without copyleft terms.
                </dd>
              </div>
              <div className="ci-row">
                <dt>Built for</dt>
                <dd>MoMo Techday 2026: Imagine the Future Workspace, Human-Centered and AI-Powered.</dd>
              </div>
              <div className="ci-row">
                <dt>Stack</dt>
                <dd>
                  Fastify 5, Drizzle and SQLite, Zod 4, Vercel AI SDK on Amazon Bedrock, React 19,
                  Vite 8, Three.js, Docker sandboxes.
                </dd>
              </div>
              <div className="ci-row">
                <dt>Contribute</dt>
                <dd>
                  Pull requests are welcome and need a Contributor License Agreement, so the project
                  can stay dual-licensed.
                </dd>
              </div>
            </dl>
          </div>
        </div>
      </section>

      <footer>
        <div className="wrap">
          <div className="fcols">
            <div className="fbrand">
              <a className="brand" href="#top">
                <img src={MARK_SRC} alt="" width={16} height={26} onError={hideBrokenImage} />
                AntFlow
              </a>
              <p>
                A 24/7 security and anti-scam response workforce that shrinks the exposure window
                from weeks to minutes, under human-signed governance.
              </p>
            </div>
            {FOOTER_COLUMNS.map((column) => (
              <div key={column.title}>
                <h3>{column.title}</h3>
                <ul>
                  {column.links.map((link) => (
                    <li key={link.label}>
                      <a href={link.href}>{link.label}</a>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
          <div className="fbottom">
            <span>© 2026 Phuc-Khang Nguyen and Nguyen-Huy Le-Huu</span>
            <span>“AntFlow” and “Digital Workforce Studio” are trademarks of the copyright holder.</span>
            <span>
              Hero film:{' '}
              <a href="https://www.youtube.com/watch?v=zw5Gqw29esg" style={{ color: 'inherit' }}>
                “Ho Chi Minh City 4k - Cinematic one shot” by Cinebirds
              </a>
              .
            </span>
          </div>
        </div>
        <p className="wordmark" aria-hidden="true">
          AntFlow
        </p>
      </footer>
    </>
  );
}
