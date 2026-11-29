const fs = require('fs')
const args = process.argv.slice(2)
const PATH_CSV = './front-end/assets/translations/'
const referenceFile = 'en.csv'
const files = fs.readdirSync(PATH_CSV).filter(f => f !== referenceFile)
const redesignKeys = require('./redesign-keys.json')
const { stringify } = require('csv-stringify')
const { parse } = require('csv-parse/sync')

function aggregateRecords (records) {
  const common = records.filter(r => {
    return r.Key.split(',')[0].indexOf(':') === -1
  })
  const others = records.filter(r => {
    return r.Key.split(',')[0].indexOf(':') !== -1
  })
  return common.sort(sortKeys).concat(others.sort(sortKeys))
}

function sortKeys (a, b) {
  if (a.Key < b.Key) return -1
  if (a.Key > b.Key) return 1
  return 0
}

function readReferenceFile () {
  return readTranslation(referenceFile)
}

function readTranslation (filename) {
  const source = fs.readFileSync(`${PATH_CSV}${filename}`, 'utf8')
  const records = parse(source, {
    columns: true,
    skip_empty_lines: true
  })
  records.sort(sortKeys)
  return records
}

function updateMissingTranslation (referenceTranslation, dialectTranslationArray) {
  const sK = dialectTranslationArray.find(s => referenceTranslation.Key === s.Key)
  if (!sK) dialectTranslationArray.push({ Key: referenceTranslation.Key, Translation: '' })
}

function deleteDeprecatedTranslations (dialectArray, referenceArray) {
  const referenceKeys = referenceArray.map(x => x.Key)
  return dialectArray.filter(x => referenceKeys.includes(x.Key))
}

function syncTranslationFiles (referenceTranslations) {
  files.forEach(f => {
    const dialect = fs.readFileSync(`${PATH_CSV}${f}`, 'utf8')
    let records = parse(dialect, {
      columns: true,
      skip_empty_lines: true
    })
    referenceTranslations.forEach(t => updateMissingTranslation(t, records))
    records = deleteDeprecatedTranslations(records, referenceTranslations)
    stringify([{ Key: 'Key', Translation: 'Translation' }].concat(aggregateRecords(records)), (err, csvOutput) => {
      if (err) throw err
      fs.writeFileSync(`${PATH_CSV}${f}`, csvOutput)
    })
  })
  stringify(
    [{ Key: 'Key', Translation: 'Translation' }].concat(aggregateRecords(referenceTranslations)),
    (err, csvOutput) => {
      if (err) throw err
      fs.writeFileSync(`${PATH_CSV}en.csv`, csvOutput)
    }
  )
}

function extractInterpolationKeys (value) {
  const matches = String(value || '').matchAll(/{{\s*([^}\s]+)\s*}}/g)
  return [...new Set([...matches].map(match => match[1]))].sort()
}

function auditDialect (referenceRecords, dialectRecords, requiredKeys) {
  const dialectByKey = new Map(dialectRecords.map(record => [record.Key, record.Translation]))
  const required = new Set(requiredKeys)
  const missingKeys = referenceRecords
    .filter(record => !dialectByKey.has(record.Key))
    .map(record => record.Key)
  const emptyRequiredKeys = referenceRecords
    .filter(record => required.has(record.Key) && dialectByKey.has(record.Key) && !String(dialectByKey.get(record.Key) || '').trim())
    .map(record => record.Key)
  const placeholderMismatches = referenceRecords.filter(record => required.has(record.Key)).flatMap(record => {
    const translation = dialectByKey.get(record.Key)
    if (!String(translation || '').trim()) return []
    const expected = extractInterpolationKeys(record.Translation)
    const actual = extractInterpolationKeys(translation)
    if (expected.join('\0') === actual.join('\0')) return []
    return [{ key: record.Key, expected, actual }]
  })
  const emptyCount = dialectRecords.filter(record => !String(record.Translation || '').trim()).length

  return { missingKeys, emptyRequiredKeys, placeholderMismatches, emptyCount }
}

function reportTranslationFiles (referenceTranslations) {
  const report = {}
  files.sort().forEach(filename => {
    const audit = auditDialect(referenceTranslations, readTranslation(filename), redesignKeys)
    report[filename] = { empty: audit.emptyCount, total: referenceTranslations.length }
    console.log(`${filename}: ${audit.emptyCount}/${referenceTranslations.length} untranslated`)
  })
  return report
}

function checkTranslationFiles (referenceTranslations) {
  let valid = true
  files.sort().forEach(filename => {
    const audit = auditDialect(referenceTranslations, readTranslation(filename), redesignKeys)
    if (audit.missingKeys.length > 0) {
      valid = false
      console.log(`Missing keys in ${filename}:`)
      console.log(audit.missingKeys.join('\n'))
      console.log('')
    }
    if (audit.emptyRequiredKeys.length > 0) {
      valid = false
      console.log(`Empty redesign translations in ${filename}:`)
      console.log(audit.emptyRequiredKeys.join('\n'))
      console.log('')
    }
    if (audit.placeholderMismatches.length > 0) {
      valid = false
      console.log(`Interpolation mismatches in ${filename}:`)
      audit.placeholderMismatches.forEach(mismatch => {
        console.log(`${mismatch.key}: expected [${mismatch.expected.join(', ')}], found [${mismatch.actual.join(', ')}]`)
      })
      console.log('')
    }
  })

  if (valid) console.log('Everything is synchronized')
  return valid
}

function main () {
  const reference = readReferenceFile()
  switch (args[0]) {
    case 'sync':
      syncTranslationFiles(reference)
      break
    case 'chk':
      process.exit(checkTranslationFiles(reference) ? 0 : 1)
      break
    case 'report':
      reportTranslationFiles(reference)
      break
    default:
      console.log('Invalid argument. sync / chk / report are available')
      process.exit(1)
  }
}

if (require.main === module) main()

module.exports = {
  extractInterpolationKeys,
  auditDialect,
  reportTranslationFiles
}
