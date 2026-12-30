import { describe, it, expect } from 'vitest';
import { parseVoterCsv } from '../src/lib/exportReports';

describe('parseVoterCsv', () => {
  it('returns nothing for an empty file', () => {
    expect(parseVoterCsv('')).toEqual([]);
  });
  it('reads voter names from a CSV', () => {
    const rows = parseVoterCsv('Full Name,Voter Number\nJuan Dela Cruz,V-001\nMaria Santos,V-002');
    expect(rows.map((r) => r.fullName)).toEqual(['Juan Dela Cruz', 'Maria Santos']);
  });
});
