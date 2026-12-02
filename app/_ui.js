import { countryName, flag, BEAT_LABEL, TYPE_LABEL } from "@/lib/taxonomy";

export function Msg({ sp }) {
  if (!sp) return null;
  return (
    <>
      {sp.e && <div className="alert err">{sp.e}</div>}
      {sp.m && <div className="alert ok">{sp.m}</div>}
    </>
  );
}

const ago = (d) => {
  const m = Math.round((Date.now() - new Date(d).getTime()) / 60000);
  if (m < 60) return `${Math.max(m, 1)} min ago`;
  if (m < 1440) return `${Math.round(m / 60)} h ago`;
  return `${Math.round(m / 1440)} d ago`;
};

export function StoryList({ stories, full = true, admin, onDelete }) {
  if (!stories.length) return <p className="muted">No stories yet.</p>;
  return (
    <div>
      {stories.map((s) => (
        <div className="story" key={s.id}>
          {s.breaking && <span className="tag brk">Breaking</span>}
          {s.type !== "news" && <span className="tag typ">{TYPE_LABEL[s.type]}</span>}
          {s.origin === "xtensions" && <span className="tag x">Xtensions</span>}
          <a className="t" href={s.link} target="_blank" rel="noopener noreferrer">{s.title}</a>
          {full && s.summary && <div className="sum">{s.summary}</div>}
          <div className="meta">
            {s.countries.map((c) => `${flag(c)} ${countryName(c)}`).join(", ")} · {s.beats.map((b) => BEAT_LABEL[b]).join(", ")} · {s.source} · {ago(s.publishedAt)}
          </div>
          {admin && onDelete && (
            <form action={onDelete} style={{ marginTop: 6 }}>
              <input type="hidden" name="id" value={s.id} />
              <input type="hidden" name="day" value={s.ingestedAt?.slice(0, 10)} />
              <button className="linkbtn" style={{ color: "#AC0000", fontSize: 12 }}>Remove</button>
            </form>
          )}
        </div>
      ))}
    </div>
  );
}
