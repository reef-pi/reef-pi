const fs = require('fs')
const path = require('path')
const { parse } = require('csv-parse/sync')
const redesignKeys = require('./redesign-keys.json')
const { extractInterpolationKeys, auditDialect } = require('./csv-sync')

function readRecords (filename) {
  return parse(fs.readFileSync(path.join(__dirname, '../../front-end/assets/translations', filename), 'utf8'), {
    columns: true,
    skip_empty_lines: true
  })
}

describe('translation audit', () => {
  test('extracts sorted unique interpolation keys', () => {
    expect(extractInterpolationKeys('Actions for {{name}} after {{seconds}} s for {{name}}')).toEqual(['name', 'seconds'])
  })

  test('separates missing keys from empty required translations', () => {
    const reference = [
      { Key: 'present', Translation: 'Present' },
      { Key: 'empty', Translation: 'Empty' },
      { Key: 'missing', Translation: 'Missing' }
    ]
    const dialect = [
      { Key: 'present', Translation: 'Présent' },
      { Key: 'empty', Translation: '' }
    ]

    const result = auditDialect(reference, dialect, ['empty', 'missing'])

    expect(result.missingKeys).toEqual(['missing'])
    expect(result.emptyRequiredKeys).toEqual(['empty'])
  })

  test('reports interpolation identifiers that a translation changes', () => {
    const reference = [
      { Key: 'message', Translation: 'Actions for {{name}} after {{seconds}} s' }
    ]
    const dialect = [
      { Key: 'message', Translation: 'Actions pour {{nom}}' }
    ]

    const result = auditDialect(reference, dialect, ['message'])

    expect(result.placeholderMismatches).toEqual([{
      key: 'message',
      expected: ['name', 'seconds'],
      actual: ['nom']
    }])
  })

  test('counts legacy blanks without treating them as required', () => {
    const reference = [
      { Key: 'legacy', Translation: 'Legacy' },
      { Key: 'redesign', Translation: 'Redesign' }
    ]
    const dialect = [
      { Key: 'legacy', Translation: '' },
      { Key: 'redesign', Translation: 'Redessiné' }
    ]

    const result = auditDialect(reference, dialect, ['redesign'])

    expect(result.emptyCount).toBe(1)
    expect(result.emptyRequiredKeys).toEqual([])
  })

  test('tracks the exact redesign key boundary', () => {
    const englishKeys = new Set(readRecords('en.csv').map(record => record.Key))

    expect(redesignKeys).toHaveLength(301)
    expect(new Set(redesignKeys).size).toBe(301)
    expect(redesignKeys).toEqual([...redesignKeys].sort())
    expect(redesignKeys.every(key => englishKeys.has(key))).toBe(true)
  })
})
