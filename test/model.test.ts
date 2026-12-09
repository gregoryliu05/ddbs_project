import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalize, periodStart, type User } from '../src/model.js';

const user = { id: 'u1', uid: '1', timestamp: '1506328859000', name: 'Ada', gender: 'female', email: 'email1', phone: 'phone1', dept: 'dept1', grade: 'grade1', language: 'en', region: 'HongKong', role: 'role1', preferTags: 'tags1', obtainedCredits: '10' };
test('normalizes source types and both Hong Kong spellings', () => {
  const result = normalize('users', user) as User;
  assert.equal(result.region, 'Hong Kong'); assert.equal(result.obtainedCredits, 10);
  assert.equal(result.timestamp, 1506328859000); assert.equal(result.uid, '1');
  assert.equal((normalize('users', { ...user, region: 'Hong Kong' }) as User).region, 'Hong Kong');
});
test('rejects invalid numeric values, regions, fields and unsafe IDs', () => {
  for (const patch of [{ region: 'London' }, { timestamp: 'NaN' }, { obtainedCredits: -1 }, { uid: '../1' }, { unexpected: 'x' }, {name:'x'.repeat(256)}]) {
    assert.throws(() => normalize('users', { ...user, ...patch }));
  }
});
test('parses trailing comma media filenames without truncation', () => {
  const a = normalize('articles', { id:'a1', aid:'1', timestamp:'1', title:'Title', category:'science', abstract:'', articleTags:'tags1', authors:'author1', language:'en', text:'text_a1.txt', image:'image_a1_0.jpg,image_a1_1.jpg,', video:'' });
  assert.deepEqual(a.image, ['image_a1_0.jpg','image_a1_1.jpg']);
  assert.throws(() => normalize('articles', { ...a, text:'../secret' }));
});
test('read flags require zero or one, and source typo maps explicitly', () => {
  const r = { id:'r1', timestamp:'1', uid:'1', aid:'1', readTimeLength:'3', aggreeOrNot:'1', commentOrNot:'0', shareOrNot:'1', commentDetail:'' };
  assert.equal(normalize('reads',r).agreeOrNot, 1);
  assert.throws(() => normalize('reads',{...r, shareOrNot:'true'}));
});
test('UTC periods use Monday weeks and calendar months', () => {
  assert.equal(periodStart(Date.parse('2026-12-06T23:59:59Z'),'weekly'), Date.parse('2026-11-30T00:00:00Z'));
  assert.equal(periodStart(Date.parse('2026-12-07T00:00:00Z'),'weekly'), Date.parse('2026-12-07T00:00:00Z'));
  assert.equal(periodStart(Date.parse('2026-12-09T12:00:00Z'),'daily'), Date.parse('2026-12-09T00:00:00Z'));
  assert.equal(periodStart(Date.parse('2027-01-01T00:00:00Z'),'monthly'), Date.parse('2027-01-01T00:00:00Z'));
});
