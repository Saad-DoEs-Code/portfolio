import { useContent } from '@/store/useContent';

export function SkillsSection() {
  const skills = useContent((s) => s.skills);
  return (
    <div className="skills">
      {skills.map((g) => (
        <section key={g.group}>
          <h3 className="sub">{g.group}</h3>
          <dl>
            {g.items.map((s) => (
              <div key={s.name} style={{ display: 'contents' }}>
                <dt>{s.name}</dt>
                <dd>{s.note}</dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
    </div>
  );
}
