import { useEffect, useMemo, useState } from 'react';
import Header from '../../components/Header';
import StudentPicker from '../../components/StudentPicker';
import StickyBar from '../../components/StickyBar';
import { CatalogItem, groupCatalog } from '../../lib/catalog';
import type { PronounSet } from '../../lib/tokens';

type Stage = 'year' | 'subject' | 'topic' | 'items';

type LastPrint = {
  key: string;
  at: number;
};

function classifyItem(it: CatalogItem) {
  const typeRaw = (it.type || it.item_type || '').toLowerCase();
  const name = (it.name || '').toLowerCase();
  const label = typeRaw || name;

  if (label.includes('homework') || label === 'h') return 'Homework';
  if (label.includes('revision') || label === 'r') return 'Revision';
  return 'Lesson';
}

function extractNumber(it: CatalogItem): number {
  const source = it.name || it.path || '';
  const m = source && source.match(/(\d+)/);
  return m ? parseInt(m[1], 10) : 99;
}

function orderTopicItems(items: CatalogItem[]): CatalogItem[] {
  const decorated = items.map((it) => ({
    it,
    kind: classifyItem(it) as 'Lesson' | 'Revision' | 'Homework',
    n: extractNumber(it),
  }));

  const lessons = decorated.filter((d) => d.kind === 'Lesson').sort((a, b) => a.n - b.n);
  const revisions = decorated.filter((d) => d.kind === 'Revision').sort((a, b) => a.n - b.n);
  const homeworks = decorated.filter((d) => d.kind === 'Homework').sort((a, b) => a.n - b.n);

  const ordered: CatalogItem[] = [];
  const maxN = Math.max(
    lessons.length ? lessons[lessons.length - 1].n : 0,
    revisions.length ? revisions[revisions.length - 1].n : 0,
  );

  for (let i = 1; i <= maxN; i++) {
    const l = lessons.find((d) => d.n === i);
    if (l) ordered.push(l.it);
    const r = revisions.find((d) => d.n === i);
    if (r) ordered.push(r.it);
  }

  // push any leftover lessons/revisions
  for (const l of lessons) {
    if (!ordered.includes(l.it)) ordered.push(l.it);
  }
  for (const r of revisions) {
    if (!ordered.includes(r.it)) ordered.push(r.it);
  }

  // then homeworks H1..H10
  for (const h of homeworks) {
    ordered.push(h.it);
  }

  return ordered;
}

export default function PrintPage() {
  const [status, setStatus] = useState('Checking…');
  const [qty, setQty] = useState(1);
  const [student, setStudent] = useState('');
  const [pronouns, setPronouns] = useState<PronounSet>('');
  const [catalog, setCatalog] = useState<CatalogItem[]>([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [stage, setStage] = useState<Stage>('year');
  const [selYear, setSelYear] = useState('');
  const [selSubject, setSelSubject] = useState('');
  const [selTopic, setSelTopic] = useState('');
  const [tutorName, setTutorName] = useState('');
  const [lastPrint, setLastPrint] = useState<LastPrint | null>(null);

  useEffect(() => {
    try {
      setTutorName(localStorage.getItem('st_tutor') || '');
    } catch {
      // ignore
    }
  }, []);

  async function refresh() {
    setStatus('Checking…');
    try {
      const r = await fetch('/api/print-proxy?action=health');
      const j = await r.json();
      if (!r.ok || !j?.ok) throw new Error(j?.error || 'Printer offline');

      const c = await fetch('/api/print-proxy?action=catalog');
      const cj = await c.json();
      if (!c.ok || !Array.isArray(cj?.items)) throw new Error('Catalog failed');
      setCatalog(cj.items);
      setStatus('Ready');
    } catch (e: any) {
      console.error(e);
      setStatus(e?.message || 'Printer unavailable');
    }
  }

  useEffect(() => {
    refresh();
  }, []);

  const groups = useMemo(() => groupCatalog(catalog || []), [catalog]);
  const years = useMemo(
    () => Array.from(new Set(groups.map((g) => g.year))),
    [groups],
  );
  const subjects = useMemo(
    () => Array.from(new Set(groups.filter((g) => g.year === selYear).map((g) => g.subject))),
    [groups, selYear],
  );
  const topics = useMemo(
    () =>
      Array.from(
        new Set(
          groups
            .filter((g) => g.year === selYear && g.subject === selSubject)
            .map((g) => g.topic),
        ),
      ),
    [groups, selYear, selSubject],
  );

  const currentItems = useMemo(() => {
    const g = groups.find(
      (x) => x.year === selYear && x.subject === selSubject && x.topic === selTopic,
    );
    return g?.items || [];
  }, [groups, selYear, selSubject, selTopic]);

  function scrollTop() {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function clearAll() {
    setSelYear('');
    setSelSubject('');
    setSelTopic('');
    setStage('year');
    setQty(1);
    setMsg('');
    setStudent('');
    setPronouns('');
    scrollTop();
  }

  function makePrintKeySingle(id: number): string {
    return ['single', student, id, qty].join('|');
  }

  function makePrintKeyTopic(): string {
    return ['topic', student, selYear, selSubject, selTopic, qty].join('|');
  }

  async function sendSingleToPrinter(id: number) {
    const body = {
      material_id: id,
      qty,
      year: selYear,
      subject: selSubject,
      topic: selTopic,
      meta: { student, tutor: tutorName },
    };

    const r = await fetch('/api/print-proxy?action=print', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j?.ok) {
      throw new Error(j?.error || 'Print failed');
    }
  }

  async function logPrint(body: any) {
    try {
      await fetch('/api/log-print', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
    } catch {
      // logging is best-effort
    }
  }

  async function printItem(id: number) {
    if (!student) {
      setMsg('Enter student first.');
      return;
    }
    const key = makePrintKeySingle(id);
    const now = Date.now();
    if (lastPrint && lastPrint.key === key && now - lastPrint.at < 2 * 60 * 1000) {
      const again = window.confirm(
        'You just printed this material for this student. Print again anyway?',
      );
      if (!again) return;
    }

    setBusy(true);
    setMsg('');
    try {
      await sendSingleToPrinter(id);
      await logPrint({
        kind: 'print',
        student,
        tutor: tutorName,
        year: selYear,
        subject: selSubject,
        topic: selTopic,
        material_id: id,
        qty,
        ok: true,
      });
      setLastPrint({ key, at: now });
      setMsg('Sent to printer.');
    } catch (e: any) {
      setMsg(e?.message || 'Print failed');
    } finally {
      setBusy(false);
    }
  }

  async function printTopic() {
    if (!student) {
      setMsg('Enter student first.');
      return;
    }
    if (!selYear || !selSubject || !selTopic) {
      setMsg('Select year, subject and topic first.');
      return;
    }

    const key = makePrintKeyTopic();
    const now = Date.now();
    if (lastPrint && lastPrint.key === key && now - lastPrint.at < 2 * 60 * 1000) {
      const again = window.confirm(
        'You just printed this topic for this student. Print again anyway?',
      );
      if (!again) return;
    }

    const items = orderTopicItems(currentItems);
    if (!items.length) {
      setMsg('Nothing to print for this topic.');
      return;
    }

    setBusy(true);
    setMsg('');
    try {
      for (const it of items) {
        await sendSingleToPrinter(it.id);
      }

      await logPrint({
        kind: 'print-topic',
        student,
        tutor: tutorName,
        year: selYear,
        subject: selSubject,
        topic: selTopic,
        types: items.map((i) => classifyItem(i)),
        qty,
        ok: true,
      });

      setLastPrint({ key, at: now });
      setMsg('Topic sent to printer.');
    } catch (e: any) {
      setMsg(e?.message || 'Print failed');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <Header />
      <main className="container">
        <div className="card">
          <h2 className="section-title">Print lesson materials</h2>
          <p className="text-muted">
            Printer status: <span className="badge-success">{status}</span>
          </p>

          <div className="grid grid-col mt-4">
            <div>
              <div className="label">Quantity</div>
              <input
                className="input w-28"
                type="number"
                min={1}
                max={50}
                value={qty}
                onChange={(e) => setQty(parseInt(e.target.value || '1', 10))}
              />
            </div>
            <div>
              <div className="label">Student (required)</div>
              <StudentPicker
                value={student}
                onChange={setStudent}
                onPronouns={setPronouns}
                required
              />
            </div>
          </div>

          <div className="mt-3 flex gap-2 items-center">
            <button onClick={refresh} className="btn">
              Refresh
            </button>
            <button onClick={clearAll} className="btn">
              Clear
            </button>
            <button onClick={scrollTop} className="btn">
              Return to top
            </button>
            {msg && (
              <div
                className="text-sm text-muted"
                style={{ marginLeft: 'auto', textAlign: 'right' }}
              >
                {msg}
              </div>
            )}
          </div>
        </div>

        {stage === 'year' && (
          <section className="card mt-6">
            <h2 className="section-title">Select a Year</h2>
            <div className="grid grid-2 grid-col">
              {years.map((y) => (
                <button
                  key={y}
                  className={`tile p-6 ${selYear === y ? 'selected' : ''}`}
                  onClick={() => {
                    setSelYear(y);
                    setSelSubject('');
                    setSelTopic('');
                    setStage('subject');
                  }}
                >
                  <div className="text-xl" style={{ fontWeight: 700 }}>
                    {y}
                  </div>
                </button>
              ))}
            </div>
          </section>
        )}

        {stage === 'subject' && (
          <section className="card mt-6">
            <h2 className="section-title">Select a Subject</h2>
            <div className="grid grid-2 grid-col">
              {subjects.map((s) => (
                <button
                  key={s}
                  className={`tile p-6 ${selSubject === s ? 'selected' : ''}`}
                  onClick={() => {
                    setSelSubject(s);
                    setSelTopic('');
                    setStage('topic');
                  }}
                >
                  <div className="text-xl" style={{ fontWeight: 700 }}>
                    {s}
                  </div>
                </button>
              ))}
            </div>
            <div className="mt-3 flex gap-2">
              <button className="btn" onClick={() => setStage('year')}>
                Back
              </button>
              <button className="btn" onClick={clearAll}>
                Clear
              </button>
            </div>
          </section>
        )}

        {stage === 'topic' && (
          <section className="card mt-6">
            <h2 className="section-title">Select a Topic</h2>
            <div className="grid grid-3 grid-col">
              {topics.map((t) => (
                <button
                  key={t}
                  className={`tile p-6 ${selTopic === t ? 'selected' : ''}`}
                  onClick={() => {
                    setSelTopic(t);
                    setStage('items');
                  }}
                >
                  <div className="text-xl" style={{ fontWeight: 700 }}>
                    {t}
                  </div>
                </button>
              ))}
            </div>
            <div className="mt-3 flex gap-2">
              <button className="btn" onClick={() => setStage('subject')}>
                Back
              </button>
              <button className="btn" onClick={clearAll}>
                Clear
              </button>
            </div>
          </section>
        )}

        {stage === 'items' && (
          <section className="card mt-6">
            <div className="flex items-center justify-between gap-2 mb-2">
              <h2 className="section-title">
                {selSubject} • {selTopic} • {selYear}
              </h2>
              <button
                className="btn-primary"
                type="button"
                disabled={busy}
                onClick={printTopic}
              >
                Print Topic (L+R+H)
              </button>
            </div>
            <div className="head">
              <div>Type</div>
              <div>Name</div>
              <div>Action</div>
            </div>
            {orderTopicItems(currentItems).map((it) => (
              <div key={it.id} className="row items-center">
                <div>{classifyItem(it)}</div>
                <div>{it.name || it.type || it.item_type}</div>
                <div>
                  <button
                    type="button"
                    className="btn-primary"
                    disabled={busy}
                    onClick={() => printItem(it.id)}
                  >
                    Print
                  </button>
                </div>
              </div>
            ))}
            <div className="mt-3 flex gap-2">
              <button className="btn" onClick={() => setStage('topic')}>
                Back
              </button>
              <button className="btn" onClick={clearAll}>
                Clear
              </button>
            </div>
          </section>
        )}
      </main>

      <StickyBar>
        <button onClick={refresh} className="btn flex-1">
          Refresh
        </button>
        <button onClick={clearAll} className="btn flex-1">
          Clear
        </button>
        <button onClick={scrollTop} className="btn flex-1">
          Return to top
        </button>
      </StickyBar>

      <footer className="container footer mt-8" style={{ textAlign: 'center' }}>
        © Success Tutoring Parramatta · Theme: dark/orange
      </footer>
    </div>
  );
}
