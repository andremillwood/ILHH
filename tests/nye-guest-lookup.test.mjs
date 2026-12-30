import test from 'node:test';
import assert from 'node:assert/strict';
import { parseGuestLookup, applyGuestLookup } from '../api/_lib/nye-guest-lookup.ts';

test('name, email and confirmation searches use distinct literals', () => {
  assert.deepEqual(parseGuestLookup('  Jane   Doe  '), {kind:'name',terms:['Jane','Doe']});
  assert.deepEqual(parseGuestLookup('GUEST@EXAMPLE.COM '),{kind:'email',value:'guest@example.com'});
  assert.deepEqual(parseGuestLookup('ABCDEF12-3456-7890-ABCD-123456789012'),{kind:'id',value:'abcdef12-3456-7890-abcd-123456789012'});
});
test('reject invalid lookup inputs and broad wildcard alias', () => {
  for (const input of [null, {}, [], '', 'a', 'bad@', 'a'.repeat(255), '***', 'a\nb', 'a b c d e f g h i']) assert.equal(parseGuestLookup(input),null);
});
test('names are combined with AND and escape literal SQL wildcard characters', () => {
  const filters=[];
  const fake={eq:(c,v)=>{filters.push(['eq',c,v]);return fake},ilike:(c,v)=>{filters.push(['ilike',c,v]);return fake}};
  applyGuestLookup(fake,parseGuestLookup("O'Neil Doe_%"));
  assert.deepEqual(filters,[['ilike','name',"%O'Neil%"],['ilike','name','%Doe\\_\\%%']]);
  filters.length=0;
  applyGuestLookup(fake,parseGuestLookup('guest@example.com'));
  assert.deepEqual(filters,[['eq','email','guest@example.com']]);
  filters.length=0;
  applyGuestLookup(fake,parseGuestLookup('abcdef12-3456-7890-abcd-123456789012'));
  assert.deepEqual(filters,[['eq','id','abcdef12-3456-7890-abcd-123456789012']]);
});
