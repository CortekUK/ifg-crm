// Asserts Meta lead translation: platform, programme guessing, field mapping,
// dates, the CSV export quirks (UTF-16, tabs, "l:" / "p:" prefixes) and the
// webhook signature check. Pure functions only: no database, no network.
//
//   node scripts/verify-meta-mapping.mjs
//
// Same approach as verify-import-detect.mjs: compile with the repo's tsc,
// resolve "@/" by hand.

import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { createRequire } from 'node:module'
import { createHmac } from 'node:crypto'
import path from 'node:path'

const ROOT = process.cwd()
const OUT = mkdtempSync(path.join(tmpdir(), 'ifg-verify-meta-'))
let failures = 0
const eq = (label, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want)
  if (!ok) failures++
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}${ok ? '' : `\n     got  ${JSON.stringify(got)}\n     want ${JSON.stringify(want)}`}`)
}

try {
  const tsconfig = path.join(OUT, 'tsconfig.json')
  writeFileSync(tsconfig, JSON.stringify({
    compilerOptions: {
      outDir: path.join(OUT, 'build'), rootDir: ROOT, module: 'commonjs', target: 'es2022',
      moduleResolution: 'node', skipLibCheck: true, esModuleInterop: true, noEmitOnError: false,
      baseUrl: ROOT, paths: { '@/*': ['./*'] }, types: [],
    },
    files: [
      path.join(ROOT, 'lib/meta/mapping.ts'),
      path.join(ROOT, 'lib/meta/csv.ts'),
      path.join(ROOT, 'lib/meta/signature.ts'),
    ],
  }))
  try { execFileSync('npx', ['tsc', '-p', tsconfig], { stdio: 'pipe' }) } catch { /* type noise from transitive imports; JS is still emitted */ }

  const BUILD = path.join(OUT, 'build')
  const require_ = createRequire(import.meta.url)
  const Module = require_('module')
  const orig = Module._resolveFilename
  Module._resolveFilename = function (request, ...rest) {
    if (request.startsWith('@/')) request = path.join(BUILD, request.slice(2))
    return orig.call(this, request, ...rest)
  }
  const m = require_(path.join(BUILD, 'lib/meta/mapping.js'))
  const csv = require_(path.join(BUILD, 'lib/meta/csv.js'))
  const sig = require_(path.join(BUILD, 'lib/meta/signature.js'))

  // Platform
  eq('platform fb', m.normalisePlatform('fb'), 'facebook')
  eq('platform ig', m.normalisePlatform('IG'), 'instagram')
  eq('platform blank', m.normalisePlatform(undefined), 'unknown')

  // Programme guessing, first named text wins
  eq('gap year form', m.guessProgramme('UK Gap Year 2027 – Lead Form'), 'gapyear')
  eq('summer campaign', m.guessProgramme(null, 'Summer Residency | Prospecting'), 'summer')
  eq('university', m.guessProgramme('June University Scholarships'), 'university')
  eq('form beats campaign', m.guessProgramme('Gap Year form', 'University campaign'), 'gapyear')
  eq('nothing', m.guessProgramme('Trial form', 'Awareness'), null)
  eq('"gap" inside a word is not gap year', m.guessProgramme('Singapore'), null)

  // Field guessing
  eq('std phone', m.guessCrmField('phone_number'), 'phone')
  eq('custom position', m.guessCrmField('what_position_do_you_play?'), 'position')
  eq('custom graduation', m.guessCrmField('q3', 'What year do you graduate high school?'), 'graduation_year')
  eq('unknown', m.guessCrmField('how_did_you_hear'), 'ignore')

  // Dates
  eq('iso dob', m.parseMetaDate('2007-05-21'), '2007-05-21')
  eq('us dob', m.parseMetaDate('05/21/2007'), '2007-05-21')
  eq('uk dob (day > 12)', m.parseMetaDate('21/05/2007'), '2007-05-21')
  eq('bad dob', m.parseMetaDate('31/31/2007'), null)

  // Contact from answers
  const fd = [
    { name: 'full_name', values: ['Jamie  Lee Carter'] },
    { name: 'email', values: ['Jamie@Example.com'] },
    { name: 'phone_number', values: ['+447700900123'] },
    { name: 'what_position_do_you_play?', values: ['centre_back'] },
    { name: 'gender', values: ['Male'] },
    { name: 'how_did_you_hear', values: ['friend'] },
  ]
  const map = m.effectiveFieldMap([], {}, fd.map((d) => d.name))
  const c = m.fieldDataToContact(fd, map)
  eq('first name from full', c.first_name, 'Jamie')
  eq('last name from full', c.last_name, 'Lee Carter')
  eq('email lowercased', c.email, 'jamie@example.com')
  eq('position readable', c.position, 'Centre back')
  eq('gender', c.gender, 'male')
  eq('ignored answer not mapped', c.country, null)
  const overridden = m.fieldDataToContact(fd, { ...map, how_did_you_hear: 'country' })
  eq('saved mapping wins', overridden.country, 'friend')

  // CSV: Ads Manager style, UTF-16LE with BOM, tab separated, prefixed ids
  const tsv = [
    'id\tcreated_time\tad_id\tad_name\tadset_id\tadset_name\tcampaign_id\tcampaign_name\tform_id\tform_name\tis_organic\tplatform\tfull_name\temail\tphone_number\twhat_position_do_you_play?',
    'l:111\t2026-09-14T10:22:01+0100\tag:222\tReel 1\tas:333\tUK 17-19\tc:444\tGap Year 2027\tf:555\tGap Year Form\t0\tig\tSam Doe\tsam@example.com\tp:+447700900111\tstriker',
    'l:112\t2026-09-15T08:00:00+0100\tag:222\tReel 1\tas:333\tUK 17-19\tc:444\tGap Year 2027\tf:555\tGap Year Form\t0\tfb\t\t\t\t',
  ].join('\r\n')
  const utf16 = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(tsv, 'utf16le')])
  const decoded = csv.decodeMetaExport(utf16.buffer.slice(utf16.byteOffset, utf16.byteOffset + utf16.byteLength))
  const parsed = csv.parseMetaExport(decoded)
  eq('csv rows (empty answer row skipped)', parsed.leads.length, 1)
  eq('csv skipped', parsed.skipped, 1)
  const L = parsed.leads[0]
  eq('csv lead id prefix stripped', L.leadgen_id, '111')
  eq('csv campaign id', L.campaign_id, '444')
  eq('csv form id', L.form_id, '555')
  eq('csv platform', L.platform, 'instagram')
  eq('csv organic', L.is_organic, false)
  eq('csv created', L.created_time, '2026-09-14T09:22:01.000Z')
  eq('csv phone prefix stripped', L.field_data.find((d) => d.name === 'phone_number').values[0], '+447700900111')
  eq('csv answers only', L.field_data.map((d) => d.name), ['full_name', 'email', 'phone_number', 'what_position_do_you_play?'])

  // UTF-8 comma CSV (Leads Center style)
  const p2 = csv.parseMetaExport('id,created_time,form_name,platform,email,full_name\nl:9,2026-10-01T00:00:00+0000,"University, June",fb,a@b.com,"Ann, Bee"')
  eq('utf8 csv form name with comma', p2.leads[0].form_name, 'University, June')

  // Age answers (free text on IFG's forms) and the deal criteria
  const at = new Date('2026-12-04T12:00:00Z')
  eq('age field guessed', m.guessCrmField('age_of_player_/_athlete', 'Age Of Player / Athlete'), 'age')
  eq('page is not age', m.guessCrmField('facebook_page'), 'ignore')
  eq('age plain', m.parseAgeAnswer('18', at), [18, 18])
  eq('age words', m.parseAgeAnswer('20 years old', at), [20, 20])
  eq('age range', m.parseAgeAnswer('18-20', at), [18, 20])
  eq('age plus', m.parseAgeAnswer('24+', at), [24, 99])
  eq('age dob us', m.parseAgeAnswer('06/20/2007', at), [19, 19])
  eq('age birth year', m.parseAgeAnswer('2011 male', at), [14, 15])
  eq('age with year after', m.parseAgeAnswer('19/2007', at), [19, 19])
  eq('age range with intake year', m.parseAgeAnswer('19-20 in 2027', at), [19, 20])
  eq('age nothing', m.parseAgeAnswer('not sure', at), null)
  eq('age from dob question', m.leadAgeRange([], {}, { date_of_birth: '2008-04-16' }, at), [18, 18])
  eq('age question saved as ignore still read',
    m.leadAgeRange([{ name: 'age_of_player_/_athlete', values: ['17'] }], { 'age_of_player_/_athlete': 'ignore' }, {}, at), [17, 17])
  const ok = { first_name: 'Ann', last_name: 'Bee', email: 'a@b.com', phone: '+1', state: 'Texas', country: 'US' }
  eq('qualifies', m.qualificationProblems(ok, [18, 18], 'university'), [])
  eq('range inside qualifies', m.qualificationProblems(ok, [18, 20], 'gapyear'), [])
  eq('range partly outside', m.qualificationProblems(ok, [21, 23], 'university'), ['age 21-23 (University needs 17 to 21)'])
  eq('summer too young', m.qualificationProblems(ok, [13, 13], 'summer'), ['age 13 (Summer Residency needs 14 to 18)'])
  eq('one-word name and no age', m.qualificationProblems({ ...ok, last_name: null }, null, 'summer'),
    ['no last name', 'no age (Summer Residency needs 14 to 18)'])
  eq('country is enough location', m.qualificationProblems({ ...ok, state: null }, [17, 17], 'gapyear'), [])
  eq('not qualified lead', m.isNotQualified({ status: 'processed', deal_id: null, error: m.NOT_QUALIFIED_PREFIX + 'no phone.' }), true)
  eq('other processed lead', m.isNotQualified({ status: 'processed', deal_id: null, error: null }), false)
  eq('reasons text', m.notQualifiedReasons(m.NOT_QUALIFIED_PREFIX + 'no phone, age 22 (University needs 17 to 21).'), 'no phone, age 22 (University needs 17 to 21)')

  // Which answers to highlight on a not-qualified lead
  const answers = (name, age) => [
    { name: 'full_name', values: [name] },
    { name: 'age_of_player_/_athlete', values: [age] },
    { name: 'email', values: ['a@b.com'] },
  ]
  eq('issues one-word name and age', m.answerIssues(answers('Louis', '25'), {}, 'university', at),
    { full_name: 'No last name', 'age_of_player_/_athlete': 'Outside 17 to 21' })
  eq('issues none', m.answerIssues(answers('Ann Bee', '18'), {}, 'university', at), {})
  eq('issues range', m.answerIssues(answers('Ann Bee', '21-23'), {}, 'university', at), { 'age_of_player_/_athlete': 'Outside 17 to 21' })
  eq('issues unclear age', m.answerIssues(answers('Ann Bee', 'not sure'), {}, 'summer', at), { 'age_of_player_/_athlete': 'Not a clear age' })
  eq('issues dob form', m.answerIssues([{ name: 'full_name', values: ['Ann Bee'] }, { name: 'date_of_birth', values: ['1990-06-04'] }], {}, 'gapyear', at),
    { date_of_birth: 'Outside 17 to 21' })

  // Signature
  const body = '{"object":"page"}'
  const good = 'sha256=' + createHmac('sha256', 'shh').update(body).digest('hex')
  eq('signature ok', sig.verifyMetaSignature(body, good, 'shh'), true)
  eq('signature wrong secret', sig.verifyMetaSignature(body, good, 'nope'), false)
  eq('signature tampered body', sig.verifyMetaSignature(body + ' ', good, 'shh'), false)
  eq('signature missing', sig.verifyMetaSignature(body, null, 'shh'), false)
} finally {
  rmSync(OUT, { recursive: true, force: true })
}

if (failures) {
  console.error(`\n${failures} check(s) failed`)
  process.exit(1)
}
console.log('\nall Meta mapping checks passed')
