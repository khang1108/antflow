import { landingAsset } from '../../data/landingContent';

/**
 * Out-of-focus "set dressing" behind the 3D ant: one product artefact per
 * beat (console screenshots, the sandbox run, the patch, the approval, the
 * PR), tilted in perspective and crossfaded with the active beat. Decorative
 * only; the beat copy carries the meaning.
 */
export function MeetBackdrop({ active }: { active: number }) {
  const cls = (i: number, kind: string) => `mb-panel mb-${kind}${i === active ? ' on' : ''}`;
  return (
    <div className="mb" aria-hidden="true">
      <div className="mb-num">0{active + 1}</div>

      <figure className={cls(0, 'shot')}>
        <img src={landingAsset('img/office.jpg')} alt="" width={1440} height={900} loading="lazy" />
      </figure>

      <figure className={cls(1, 'shot')}>
        <img src={landingAsset('img/graph.jpg')} alt="" width={1440} height={1325} loading="lazy" />
      </figure>

      <figure className={cls(2, 'term')}>
        <figcaption>arbiter · sandbox</figcaption>
        <pre>
          <span className="c">$ docker run --network=none --read-only --cap-drop=ALL arbiter</span>
          {'\n'}
          <span className="m">› baseline   oracle.ledger_write = </span>
          <span className="w">false</span>
          {'\n'}
          <span className="m">› replay     exploit against svc-payments</span>
          {'\n'}
          <span className="m">› impact     oracle.ledger_write = </span>
          <span className="r">true</span>
          {'\n'}
          <span className="m">› verdict    </span>
          <span className="r">CONFIRMED</span>
          <span className="m"> · evidence frozen · sha256 9f2c…e41a</span>
        </pre>
      </figure>

      <figure className={cls(3, 'term')}>
        <figcaption>blue · worktree/fix-svc-payments</figcaption>
        <pre>
          <span className="m">package-lock.json</span>
          {'\n'}
          <span className="r">-   &quot;version&quot;: &quot;4.17.20&quot;,</span>
          {'\n'}
          <span className="g">+   &quot;version&quot;: &quot;4.17.21&quot;,</span>
          {'\n\n'}
          <span className="m">trust gates</span>
          {'\n'}
          <span className="g">G1 original exploit  G2 public variants  G3 held-out</span>
          {'\n'}
          <span className="g">G4 tests  G5 app health  G6 diff scope  G7 integrity</span>
          <span className="m">  · 7/7</span>
        </pre>
      </figure>

      <figure className={cls(4, 'card')}>
        <figcaption>approval request · containment</figcaption>
        <dl>
          <div>
            <dt>rule</dt>
            <dd>block_signature · svc-payments</dd>
          </div>
          <div>
            <dt>false positives</dt>
            <dd>0 / 500 replayed requests</dd>
          </div>
          <div>
            <dt>expires</dt>
            <dd>≤ 7 days</dd>
          </div>
          <div>
            <dt>status</dt>
            <dd className="a">awaiting human signature</dd>
          </div>
        </dl>
      </figure>

      <figure className={cls(5, 'card')}>
        <figcaption>draft pull request</figcaption>
        <p className="mb-pr">fix(svc-payments): upgrade vulnerable dependency</p>
        <div className="mb-canary">
          <span>staging canary</span>
          <span className="mb-bar">
            <i />
          </span>
          <span className="g">100%</span>
        </div>
        <p className="mb-meta">trust report attached · merge stays with you</p>
      </figure>
    </div>
  );
}
