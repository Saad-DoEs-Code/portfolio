import { useContent } from '@/store/useContent';

export function AboutSection() {
  const profile = useContent((s) => s.profile);
  const site = useContent((s) => s.site);
  return (
    <div>
      <div className="who">
        <div className="portrait">{profile.avatar ? <img src={profile.avatar} alt={profile.name} /> : profile.name[0]}</div>
        <div className="lines">
          <span className="name">{profile.name}</span>
          <span className="meta">{profile.title}</span>
          <span className="meta">{profile.location}</span>
          {profile.handle && <span className="meta">{profile.handle}</span>}
        </div>
      </div>
      <p className="lede">{profile.tagline}</p>
      {profile.bio.map((p, i) => (
        <p key={i} className="muted">{p}</p>
      ))}

      <h3 className="sub">{site.aboutLinksHeading}</h3>
      <div className="link-row">
        {profile.socials.map((s) => (
          <a key={s.label} className="btn small" href={s.url} target="_blank" rel="noreferrer">
            {s.label}
          </a>
        ))}
        {profile.resumeUrl ? (
          <a className="btn small primary" href={profile.resumeUrl} target="_blank" rel="noreferrer">
            Resume
          </a>
        ) : (
          <a className="btn small primary" href="/?read#cv">
            CV for any role
          </a>
        )}
      </div>

      {profile.funFacts.length > 0 && (
        <>
          <h3 className="sub">{site.aboutExtraHeading}</h3>
          <ul className="plain-list">
            {profile.funFacts.map((f) => (
              <li key={f}>{f}</li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
