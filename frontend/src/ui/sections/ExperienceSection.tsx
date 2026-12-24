import { useState } from 'react';
import { useContent } from '@/store/useContent';

export function ExperienceSection() {
  const profile = useContent((s) => s.profile);
  const site = useContent((s) => s.site);
  const experience = useContent((s) => s.experience);
  const [form, setForm] = useState({ name: '', email: '', message: '' });

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    // Until the Django backend lands, hand the message to the visitor's mail client.
    const subject = encodeURIComponent(`Hello from ${form.name || 'your site'}`);
    const body = encodeURIComponent(`${form.message}\n\n${form.name} (${form.email})`);
    window.location.href = `mailto:${profile.email}?subject=${subject}&body=${body}`;
  };

  return (
    <div>
      <ul className="timeline">
        {experience.map((x) => (
          <li key={x.id} className={x.kind}>
            <div className="period">{x.period}</div>
            <div>
              <h3>{x.role}</h3>
              <div className="org">{x.org}</div>
              <p>{x.summary}</p>
              {x.bullets && (
                <ul>
                  {x.bullets.map((b) => (
                    <li key={b}>{b}</li>
                  ))}
                </ul>
              )}
            </div>
          </li>
        ))}
      </ul>

      <h3 className="sub">{site.contactHeading}</h3>
      <form className="form" onSubmit={submit}>
        <label>
          Name
          <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
        </label>
        <label>
          Email
          <input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required />
        </label>
        <label>
          Message
          <textarea value={form.message} onChange={(e) => setForm({ ...form, message: e.target.value })} required />
        </label>
        <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
          <button className="btn primary" type="submit">
            Send
          </button>
          <span className="note">{site.contactNote}</span>
        </div>
      </form>

      <h3 className="sub">{site.contactElsewhereHeading}</h3>
      <div className="link-row">
        {profile.socials.map((s) => (
          <a key={s.label} className="btn small" href={s.url} target="_blank" rel="noreferrer">
            {s.label}
          </a>
        ))}
      </div>
    </div>
  );
}
