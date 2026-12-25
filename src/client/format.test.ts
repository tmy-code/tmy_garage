import { describe, expect, it } from 'vitest';
import type { DueInfo } from '../shared/due.ts';
import type { MaintenanceTask } from '../shared/types.ts';
import {
  describeDue,
  describeDueShort,
  describeKmLeft,
  formatDueIn,
  describeInterval,
  formatDate,
  formatQuantity,
  matchesQuery,
  taskName,
} from './format.ts';
import { messagesFor } from './i18n.ts';

const en = messagesFor('en');
const fr = messagesFor('fr');
// Intl separates groups with a narrow no-break space; compare with plain spaces.
const plain = (s: string) => s.replace(/[  ]/g, ' ');

const task = (intervalKm: number | null, intervalMonths: number | null): MaintenanceTask => ({
  id: 't',
  vehicleId: 'v',
  name: 'Oil',
  nameFr: null,
  intervalKm,
  intervalMonths,
  action: 'replace',
  baselineDate: null,
  baselineOdometer: null,
  notes: null,
  category: null,
  switchedOff: false,
});

const due: DueInfo = {
  taskId: 't',
  status: 'ok',
  lastDone: { date: '2026-04-01', odometer: 18_000, source: 'service' },
  timeDueDate: '2027-04-01',
  dueOdometer: 24_000,
  distanceDueDate: '2027-03-14',
  dueDate: '2027-03-14',
  kmRemaining: 1_200,
  daysRemaining: 141,
};

describe('format in both languages', () => {
  it('formats dates in the language', () => {
    expect(formatDate('2027-03-14', en)).toBe('14 Mar 2027');
    expect(formatDate('2027-03-14', fr)).toBe('14 mars 2027');
  });

  it('describes intervals', () => {
    expect(plain(describeInterval(task(6000, 12), en))).toBe('Every 6 000 km or 1 year');
    expect(plain(describeInterval(task(null, 24), fr))).toBe('Tous les 2 ans');
    expect(plain(describeInterval(task(500, 1), fr))).toBe('Tous les 500 km ou 1 mois');
  });

  it('names Tasks in the interface language, falling back to English', () => {
    const oil = { ...task(6000, 12), name: 'Engine oil', nameFr: 'Huile moteur' };
    expect(taskName(oil, fr)).toBe('Huile moteur');
    expect(taskName(oil, en)).toBe('Engine oil');
    expect(taskName({ ...oil, nameFr: null }, fr)).toBe('Engine oil');
  });

  it('describes a projected Due Date', () => {
    expect(plain(describeDue(due, en))).toBe('Due ≈ 14 Mar 2027 (in 141 days) · at 24 000 km (1 200 km left)');
    expect(plain(describeDue(due, fr))).toBe('Échéance ≈ 14 mars 2027 (dans 141 jours) · à 24 000 km (encore 1 200 km)');
  });

  it('describes an overdue task', () => {
    const overdue = { ...due, status: 'overdue' as const, daysRemaining: -1, kmRemaining: -300 };
    expect(plain(describeDue(overdue, en))).toBe('Was due ≈ 14 Mar 2027 (Overdue by 1 day) · at 24 000 km (300 km over)');
    expect(plain(describeDue(overdue, fr))).toBe('Échéance ≈ 14 mars 2027 (En retard de 1 jour) · à 24 000 km (300 km de dépassement)');
  });
});

describe('a Service logged without its odometer', () => {
  it('marks every distance counted from the estimate', () => {
    const estimated: DueInfo = { ...due, lastDone: { date: '2026-04-01', odometer: null, estimatedOdometer: 18_013, source: 'service' }, dueOdometer: 24_013, kmRemaining: 1_187 };
    expect(plain(describeDue(estimated, fr))).toBe('Échéance ≈ 14 mars 2027 (dans 141 jours) · à ≈ 24 000 km (encore ≈ 1 200 km)');
    expect(plain(describeKmLeft({ ...estimated, kmRemaining: -300 }, fr)!)).toBe('≈ 300 km de dépassement');
    expect(plain(describeKmLeft({ ...estimated, kmRemaining: -30 }, fr)!)).toBe('≈ 100 km de dépassement');
  });
});

describe('formatDueIn', () => {
  it('says how late something is, in days up to 90 and in years and months after', () => {
    expect(formatDueIn(-1, en)).toBe('Overdue by 1 day');
    expect(formatDueIn(-45, en)).toBe('Overdue by 45 days');
    expect(formatDueIn(-90, fr)).toBe('En retard de 90 jours');
    expect(formatDueIn(-91, en)).toBe('Overdue by 2 months');
    expect(formatDueIn(-1010, en)).toBe('Overdue by 2 years 9 months');
    expect(formatDueIn(-1010, fr)).toBe('En retard de 2 ans 9 mois');
    expect(formatDueIn(-400, fr)).toBe('En retard de 1 an 1 mois');
  });

  it('groups digits like kilometres and keeps the future as it was', () => {
    expect(plain(formatDueIn(1010, fr))).toBe('dans 1 010 jours');
    expect(formatDueIn(1, en)).toBe('in 1 day');
    expect(formatDueIn(0, fr)).toBe('aujourd’hui');
  });
});

describe('describeDueShort', () => {
  it('splits when and how far', () => {
    expect(describeDueShort(due, en)).toEqual({ when: '≈ 14 Mar 2027 · in 141 days', distance: expect.any(String) });
    expect(plain(describeDueShort(due, fr).distance!)).toBe('encore 1 200 km');
  });
});

describe('matchesQuery', () => {
  it('finds text ignoring case and accents, and matches everything when nothing is typed', () => {
    expect(matchesQuery(['Remplacer le liquide de refroidissement'], 'REFROID')).toBe(true);
    expect(matchesQuery(['Vidange huile', null], 'vidange')).toBe(true);
    expect(matchesQuery(['Bougies'], 'élec')).toBe(false);
    expect(matchesQuery(['Électrolyte'], 'electro')).toBe(true);
    expect(matchesQuery(['Anything'], '  ')).toBe(true);
  });
});

describe('formatQuantity', () => {
  it('uses the singular for one and the plural otherwise', () => {
    expect(formatQuantity(1, 'piece', en)).toBe('1 piece');
    expect(formatQuantity(2, 'piece', en)).toBe('2 pieces');
    expect(formatQuantity(3.2, 'litre', en)).toBe('3.2 litres');
    expect(formatQuantity(1, 'litre', fr)).toBe('1 litre');
  });
});
