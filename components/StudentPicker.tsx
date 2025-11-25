import { useEffect, useMemo, useRef, useState } from 'react';
import { fetchCSV } from '../lib/csv';
import type { PronounSet } from '../lib/tokens';

type RowA = {
  id?: string;
  firstName?: string;
  lastName?: string;
  gender?: string;
  parentName?: string;
  parentEmail?: string;
  years?: string;
};

type RowB = {
  Name?: string;
  Email?: string;
  Year?: string;
  Gender?: string;
  Pronouns?: string;
};

type Student = {
  name: string;
  email: string;
  pronounsRaw: string;
  parentName: string;
  years: string;
};

function normalize(rows: any[]): Student[] {
  const out: Student[] = [];
  for (const r of rows || []) {
    const a = r as any;
    let name = '';
    let email = '';
    let pron = '';
    let parentName = '';
    let years = '';

    if (a.firstName || a.lastName || a.parentEmail) {
      const first = (a.firstName || '').toString().trim();
      const last = (a.lastName || '').toString().trim();
      name = `${first} ${last}`.trim() || first || last;
      email = (a.parentEmail || a.Email || '').toString().trim();
      pron = (a.Pronouns || a.pronouns || a.gender || a.Gender || '').toString().trim();
      parentName = (a.parentName || '').toString().trim();
      years = (a.years || a.Year || '').toString().trim();
    } else if (a.Name || a.Email) {
      name = (a.Name || '').toString().trim();
      email = (a.Email || '').toString().trim();
      pron = (a.Pronouns || a.Gender || '').toString().trim();
      parentName = '';
      years = (a.Year || '').toString().trim();
    }

    if (!name) continue;
    out.push({ name, email, pronounsRaw: pron, parentName, years });
  }

  out.sort((x, y) => x.name.localeCompare(y.name));
  return out;
}

function inferPronouns(p: string): PronounSet {
  const raw = (p || '').toLowerCase().trim();
  if (!raw) return '';
  // Explicit pronoun forms
  if (raw.includes('she')) return 'she/her';
  if (raw.includes('he')) return 'he/him';
  if (raw.includes('they') || raw.includes('them') || raw.includes('nonbinary') || raw === 'nb')
    return 'they/them';
  // Gender shortcuts from CSV (M/F, Male/Female, Boy/Girl)
  if (raw === 'f' || raw === 'female' || raw === 'girl') return 'she/her';
  if (raw === 'm' || raw === 'male' || raw === 'boy') return 'he/him';
  return '';
}

export default function StudentPicker({
  value,
  onChange,
  onPronouns,
  onParentName,
  required,
}: {
  value: string;
  onChange: (v: string) => void;
  onPronouns?: (p: PronounSet) => void;
  onParentName?: (name: string) => void;
  required?: boolean;
}) {
  const [list, setList] = useState<Student[]>([]);
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    (async () => {
      try {
        const url = process.env.NEXT_PUBLIC_CONTACTS_CSV_URL as string | undefined;
        const rows = await fetchCSV<any>(url);
        setList(normalize(rows || []));
      } catch (e) {
        console.error('StudentPicker: failed to load contacts', e);
        setList([]);
      }
    })();
  }, []);

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as any)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  const query = q.trim().toLowerCase();
  const entries = list;

  const filtered = useMemo(() => {
    if (!query) return entries.slice(0, 200);
    return entries
      .filter(
        (s) =>
          s.name.toLowerCase().includes(query) ||
          s.email.toLowerCase().includes(query) ||
          s.years.toLowerCase().includes(query),
      )
      .slice(0, 200);
  }, [entries, query]);

  const pick = (s: Student) => {
    onChange(s.name);
    onPronouns && onPronouns(inferPronouns(s.pronounsRaw));
    onParentName && onParentName(s.parentName || '');
    setQ('');
    setOpen(false);
  };

  const displayValue = open ? q : (q || value);

  return (
    <div className="relative" ref={rootRef}>
      <input
        ref={inputRef}
        className="input"
        placeholder="Type to search students…"
        value={displayValue}
        onChange={(e) => {
          setQ(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        aria-label="Student search"
        required={required}
      />
      {open && (
        <div className="suggest-panel">
          {filtered.map((s) => (
            <div
              key={s.name + '|' + s.email}
              className="suggest-item"
              onMouseDown={(e) => {
                e.preventDefault();
                pick(s);
              }}
            >
              <div>
                <div>{s.name}</div>
                <div className="suggest-hint">
                  {s.email}
                  {s.years ? ` • ${s.years}` : ''}
                </div>
              </div>
              {s.parentName && (
                <div className="suggest-hint">Parent: {s.parentName}</div>
              )}
            </div>
          ))}
          {!filtered.length && (
            <div className="suggest-item suggest-hint">No matches</div>
          )}
        </div>
      )}
    </div>
  );
}
