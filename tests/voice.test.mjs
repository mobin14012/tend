import assert from 'node:assert/strict'
import { test } from 'node:test'
import { execFileSync } from 'node:child_process'
import { parseVoiceCommand } from '../src/voice/commandParser.ts'
import { addDaysToKey, fromDateKey, isValidDateKey, toDateKey } from '../src/lib/dates.ts'
import { shouldReadBriefingOnOpen } from '../src/voice/briefingOnOpen.ts'

const now = new Date(2026, 0, 1, 0, 5)
const parse = (text) => parseVoiceCommand(text, now)

test('calendar dates use local calendar arithmetic across month and year', () => {
  assert.equal(toDateKey(now), '2026-01-01')
  assert.equal(addDaysToKey('2026-01-01', -1), '2025-12-31')
  assert.equal(addDaysToKey('2026-01-31', 1), '2026-02-01')
  assert.equal(toDateKey(fromDateKey('2026-03-08')), '2026-03-08')
  assert.equal(isValidDateKey('2026-02-30'), false)
  assert.equal(isValidDateKey('2024-02-29'), true)
})

test('date-only keys survive daylight-saving boundaries in a local timezone', () => {
  const code = `import { addDaysToKey, fromDateKey, toDateKey } from './src/lib/dates.ts';
    console.log([addDaysToKey('2026-03-08', 1), addDaysToKey('2026-11-01', -1),
      toDateKey(fromDateKey('2026-03-08'))].join(','))`
  const result = execFileSync(process.execPath, ['--experimental-strip-types', '--input-type=module', '-e', code], {
    cwd: process.cwd(), env: { ...process.env, TZ: 'America/New_York' }, encoding: 'utf8',
  })
  assert.equal(result.trim(), '2026-03-09,2026-10-31,2026-03-08')
})

test('add commands resolve precise dates, times, and titles', () => {
  assert.deepEqual(
    [parse('Add buy milk to today').intent, parse('Add buy milk to today').taskTitle, parse('Add buy milk to today').targetDate],
    ['add_task', 'buy milk', '2026-01-01'],
  )
  assert.equal(parse("Add call Rahim to yesterday's list").targetDate, '2025-12-31')
  assert.equal(parse('Remind me to submit the assignment tomorrow').targetDate, '2026-01-02')
  assert.equal(parse('Add a meeting today at 4 PM').targetTime, '16:00')
  assert.equal(parse('Add dentist on 2026-02-20').targetDate, '2026-02-20')
  assert.equal(parse('Add dentist on February 20, 2026').targetDate, '2026-02-20')
  assert.equal(parse('আজকে দুধ কিনতে যোগ করো').taskTitle, 'দুধ কিনতে')
  assert.equal(parse('Remind me to call রহিম tomorrow').taskTitle, 'call রহিম')
  assert.equal(parse('Add voice today check to today').taskTitle, 'voice today check')
  assert.deepEqual(
    [parse('I need buy vegetable today.').intent, parse('I need buy vegetable today.').taskTitle, parse('I need buy vegetable today.').targetDate],
    ['add_task', 'buy vegetable', '2026-01-01'],
  )
  assert.equal(parse('I need to buy vegetables tomorrow').targetDate, '2026-01-02')
  assert.equal(parse('I have to call Rahim yesterday').targetDate, '2025-12-31')
  assert.equal(parse('I want to submit the assignment on 2026-02-20').taskTitle, 'submit the assignment')
})

test('read, complete, move, delete, and search intents', () => {
  assert.equal(parse('What do I need to do today?').intent, 'list_tasks')
  assert.equal(parse('What did I have yesterday?').targetDate, '2025-12-31')
  assert.equal(parse('What work do I need to do today?').categoryReference, 'Work')
  assert.equal(parse('What tasks are scheduled for today?').intent, 'list_tasks')
  assert.equal(parse('আজকে কি কি কাজ আছে?').intent, 'list_tasks')
  assert.deepEqual([parse('Mark buy milk as completed').intent, parse('Mark buy milk as completed').taskReference], ['complete_task', 'buy milk'])
  assert.deepEqual([parse('Move the meeting to tomorrow').intent, parse('Move the meeting to tomorrow').targetDate], ['move_task', '2026-01-02'])
  assert.equal(parse('Delete my assignment task').requiresConfirmation, true)
  assert.equal(parse('Find my assignment task').intent, 'search_tasks')
})

test('uncertain inputs never create an invented task', () => {
  for (const phrase of ['Add this to today', 'Add a task to yesterday', 'Add milk next Friday', 'Add milk on 2026-02-30', 'Add a meeting at 4 PM', '', 'I need help today', 'I need to buy this today', 'I need to buy today', 'I need to buy milk next Friday']) {
    assert.notEqual(parse(phrase).intent, 'add_task', phrase)
  }
  assert.equal(parse('Add milk').requiresConfirmation, true)
})

test('opening briefing waits for an active window and speaks at most once per day', () => {
  const ready = {
    enabled: true, visible: true, focused: true, pending: false,
    attempted: false, lastReadDate: null, today: '2026-01-01',
  }
  assert.equal(shouldReadBriefingOnOpen(ready), true)
  for (const change of [
    { enabled: false }, { visible: false }, { focused: false },
    { pending: true }, { attempted: true }, { lastReadDate: '2026-01-01' },
  ]) assert.equal(shouldReadBriefingOnOpen({ ...ready, ...change }), false)
  assert.equal(shouldReadBriefingOnOpen({ ...ready, lastReadDate: '2025-12-31' }), true)
})
